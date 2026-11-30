package bloodline

import bloodline.engine.Engine
import bloodline.engine.MemoryStore
import bloodline.net.HttpResponse
import bloodline.net.Net
import bloodline.net.Transport
import bloodline.solana.Base58
import bloodline.sources.SOL_MINT
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import org.junit.Test
import java.math.BigInteger
import java.net.URI
import java.time.Instant
import java.time.ZoneOffset

/** A whole scan against a made-up market: how the two strategies share the deep checks and the buying. */
class ScanTest {
    private val now = 1_796_000_000_000L

    private data class Fake(
        val symbol: String,
        val mint: String,
        val dev: String,
        val ageMin: Double,
        val liquidity: Double,
        val holders: Int,
        val organic: Double,
    )

    private fun address(seed: Int) = Base58.encode(ByteArray(32) { i -> (seed * 31 + i * 7 + 1).toByte() })

    // 20 launches minutes old from first-time creators, and 12 day-old tokens rising on real buying.
    // Each set passes its own strategy's screen, and 20 is more than the old shared limit of 15.
    private val launches = (1..20).map { Fake("NEW$it", address(it), address(1_000 + it), 3.0, 6_000.0, 25, 10.0) }
    private val trending = (1..12).map { Fake("OLD$it", address(100 + it), address(2_000 + it), 1_440.0, 60_000.0, 600, 60.0) }

    private fun jupToken(f: Fake) = buildJsonObject {
        put("id", f.mint)
        put("symbol", f.symbol)
        put("name", "Token ${f.symbol}")
        put("dev", f.dev)
        put("launchpad", "pump.fun")
        put("decimals", 6)
        put("usdPrice", f.liquidity / 6e8)
        put("mcap", f.liquidity * 1.7)
        put("liquidity", f.liquidity)
        put("holderCount", f.holders)
        put("organicScore", f.organic)
        putJsonObject("firstPool") { put("createdAt", Instant.ofEpochMilli(now - (f.ageMin * 60_000).toLong()).toString()) }
        putJsonObject("audit") {
            put("mintAuthorityDisabled", true)
            put("freezeAuthorityDisabled", true)
            put("topHoldersPercentage", 18.0)
            put("devBalancePercentage", 0.0)
            put("devMints", 1)
            put("devMigrations", 0)
        }
        putJsonObject("stats1h") {
            put("priceChange", 20.0)
            put("buyVolume", 6_000.0)
            put("sellVolume", 4_000.0)
            put("numBuys", 120)
            put("numSells", 80)
            put("numTraders", 150)
            put("numNetBuyers", 30)
        }
    }

    private fun pumpCoin(f: Fake) = buildJsonObject {
        put("mint", f.mint)
        put("symbol", f.symbol)
        put("name", "Token ${f.symbol}")
        put("creator", f.dev)
        put("created_timestamp", now - (f.ageMin * 60_000).toLong())
        put("usd_market_cap", f.liquidity * 1.7)
    }

    private val unexpected = ArrayList<String>()

    private fun query(url: String): Map<String, String> =
        URI(url).rawQuery.orEmpty().split("&").filter { "=" in it }.associate { it.substringBefore("=") to it.substringAfter("=") }

    /** Answers every API a scan calls. Swaps cost 2% for the round trip; nothing is unsellable. */
    private val market = Transport { _, url, body, _ ->
        val q = query(url)
        val json: Any = when {
            url.startsWith("https://frontend-api-v3.pump.fun/coins?creator=") -> JsonArray(emptyList())
            url.startsWith("https://frontend-api-v3.pump.fun/coins?offset=0&") -> JsonArray(launches.map(::pumpCoin))
            url.startsWith("https://frontend-api-v3.pump.fun/coins?") -> JsonArray(emptyList())
            "/tokens/v2/recent" in url -> JsonArray(emptyList())
            "/tokens/v2/tag?query=verified" in url -> JsonArray(emptyList())
            Regex("/tokens/v2/(toptrending|toporganicscore|toptraded)/").containsMatchIn(url) -> JsonArray(trending.map(::jupToken))
            "/tokens/v2/search?query=" in url -> {
                val wanted = q["query"].orEmpty().split(",").toSet()
                JsonArray((launches + trending).filter { it.mint in wanted }.map(::jupToken))
            }
            "/price/v3?ids=" in url -> buildJsonObject { putJsonObject(SOL_MINT) { put("usdPrice", 150.0) } }
            "/ultra/v1/shield?" in url -> buildJsonObject { putJsonObject("warnings") {} }
            "/ultra/v1/order?" in url -> {
                val amount = BigInteger(q.getValue("amount"))
                val out = if (q["inputMint"] == SOL_MINT) amount * BigInteger.valueOf(1_000) else amount * BigInteger.valueOf(98) / BigInteger.valueOf(100_000)
                buildJsonObject {
                    put("inputMint", q["inputMint"])
                    put("outputMint", q["outputMint"])
                    put("inAmount", amount.toString())
                    put("outAmount", out.toString())
                    put("router", "test")
                    putJsonArray("routePlan") { addJsonObject { putJsonObject("swapInfo") { put("label", "TestAMM") } } }
                }
            }
            url == RPC -> {
                val method = Json.parseToJsonElement(body!!).jsonObject["method"]!!.jsonPrimitive.content
                buildJsonObject {
                    put("jsonrpc", "2.0")
                    put("id", 1)
                    when (method) {
                        "getMultipleAccounts" -> putJsonObject("result") { putJsonArray("value") {} }
                        "getSignaturesForAddress" -> put("result", buildJsonArray {})
                        else -> put("result", null as String?)
                    }
                }
            }
            "api.dexscreener.com" in url -> JsonArray(emptyList())
            else -> {
                synchronized(unexpected) { unexpected += url }
                return@Transport HttpResponse(404, "{}")
            }
        }
        HttpResponse(200, json.toString())
    }

    private fun engine() = Engine(MemoryStore(), Net(market, paced = false), rpcUrl = RPC, clock = { now }, zone = ZoneOffset.UTC)

    @Test
    fun eachStrategyGetsItsOwnFullChecksAndBuys() = runBlocking {
        val engine = engine()
        val scan = engine.scan()
        assertThat(unexpected).isEmpty()
        assertThat(scan.errors).isEmpty()
        assertThat(scan.trendingSeen).isEqualTo(12)

        val sniper = scan.screens.single { it.strategy == "sniper" }
        val survivor = scan.screens.single { it.strategy == "survivor" }
        assertThat(sniper.passedScreen).isEqualTo(20)
        assertThat(survivor.passedScreen).isEqualTo(12)
        // Twenty launches pass the sniper's screen, yet the survivor still gets its own full checks.
        assertThat(sniper.fullyChecked).isEqualTo(Engine.DEEP_SLOTS_PER_STRATEGY)
        assertThat(survivor.fullyChecked).isEqualTo(Engine.DEEP_SLOTS_PER_STRATEGY)
        assertThat(sniper.bought).isEqualTo(5)
        assertThat(survivor.bought).isEqualTo(4)

        val positions = engine.state.value.positions
        assertThat(positions.count { it.strategy == "sniper" }).isEqualTo(5)
        assertThat(positions.count { it.strategy == "survivor" }).isEqualTo(4)
        assertThat(positions.filter { it.strategy == "survivor" }.map { it.symbol }.all { it.startsWith("OLD") }).isTrue()
        assertThat(positions.filter { it.strategy == "sniper" }.map { it.symbol }.all { it.startsWith("NEW") }).isTrue()
    }

    @Test
    fun aFullStrategySpendsNoChecksAndSaysWhy() = runBlocking {
        val engine = engine()
        engine.scan()
        val again = engine.scan()
        assertThat(again.opened).isEqualTo(0)
        for (t in again.screens) {
            assertThat(t.blocked).contains("open")
            assertThat(t.fullyChecked).isEqualTo(0)
            assertThat(t.summary()).startsWith("not buying")
        }
        assertThat(again.screens.single { it.strategy == "sniper" }.reasons["already holding it"]).isEqualTo(5)
    }

    private companion object {
        const val RPC = "https://rpc.test"
    }
}
