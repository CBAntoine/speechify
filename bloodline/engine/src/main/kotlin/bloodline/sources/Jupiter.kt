package bloodline.sources

import bloodline.json.a
import bloodline.json.asArray
import bloodline.json.bool
import bloodline.json.dbl
import bloodline.json.int
import bloodline.json.lng
import bloodline.json.o
import bloodline.json.str
import bloodline.model.Audit
import bloodline.model.Token
import bloodline.model.Window
import bloodline.net.Net
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.math.BigInteger
import java.time.Instant

const val SOL_MINT = "So11111111111111111111111111111111111111112"
const val USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"

data class Quote(
    val inAmount: BigInteger,
    val outAmount: BigInteger,
    val priceImpactPct: Double?,
    val route: String?,
    val requestId: String? = null,
    /** Base64 transaction to sign: only on an Ultra order that named a taker. */
    val transaction: String? = null,
    val feeBps: Int? = null,
    val rentLamports: Long = 0,
    val networkLamports: Long = 0,
    val inputMint: String? = null,
    val outputMint: String? = null,
)

data class Executed(
    val ok: Boolean,
    val signature: String?,
    val inAmount: BigInteger?,
    val outAmount: BigInteger?,
    val error: String?,
)

data class ShieldWarning(val type: String, val message: String, val severity: String)

data class Holding(val mint: String, val amountRaw: BigInteger, val decimals: Int, val frozen: Boolean)

/**
 * Jupiter: token data with audit fields (the creator's launch count, authorities, top holders,
 * organic-activity score), quotes, Ultra orders for real swaps, and Shield warnings. The free
 * lite-api needs no key.
 */
class Jupiter(private val net: Net, private val base: String = "https://lite-api.jup.ag") {

    /** Up to 100 mints per request. */
    suspend fun tokens(mints: Collection<String>): Map<String, Token> {
        val out = HashMap<String, Token>()
        for (chunk in mints.distinct().chunked(100)) {
            net.get("$base/tokens/v2/search?query=${chunk.joinToString(",")}").asArray
                .mapNotNull(::parseToken).forEach { out[it.mint] = it }
        }
        return out
    }

    suspend fun search(query: String): List<Token> =
        net.get("$base/tokens/v2/search?query=${java.net.URLEncoder.encode(query, "UTF-8")}").asArray.mapNotNull(::parseToken)

    /** Tokens whose first pool opened most recently, across launchpads. */
    suspend fun recent(): List<Token> = net.get("$base/tokens/v2/recent").asArray.mapNotNull(::parseToken)

    /** [kind]: toptrending, toporganicscore or toptraded. */
    suspend fun top(kind: String, interval: String = "1h", limit: Int = 50): List<Token> =
        net.get("$base/tokens/v2/$kind/$interval?limit=$limit").asArray.mapNotNull(::parseToken)

    /** Every token Jupiter has verified (a few thousand; about 5 MB). */
    suspend fun verified(): List<Token> = net.get("$base/tokens/v2/tag?query=verified").asArray.mapNotNull(::parseToken)

    suspend fun prices(mints: Collection<String>): Map<String, Double> {
        val out = HashMap<String, Double>()
        for (chunk in mints.distinct().chunked(50)) {
            val res = net.get("$base/price/v3?ids=${chunk.joinToString(",")}") as? JsonObject ?: continue
            for ((mint, v) in res) v.dbl("usdPrice")?.let { out[mint] = it }
        }
        return out
    }

    suspend fun solPrice(): Double? = prices(listOf(SOL_MINT))[SOL_MINT]

    /** A plain quote (Jupiter's Metis router). Null when there's no route. */
    suspend fun quote(input: String, output: String, amount: BigInteger, slippageBps: Int = 1000): Quote? {
        if (amount.signum() <= 0) return null
        val res = net.get(
            "$base/swap/v1/quote?inputMint=$input&outputMint=$output&amount=$amount&slippageBps=$slippageBps",
            errorBody = true,
        )
        if (res.str("error") != null || res.str("errorCode") != null) return null
        return parseQuote(res)
    }

    /**
     * An Ultra order: Jupiter's best price across all its routers. With a [taker] it carries the
     * transaction to sign; without one it's a quote. Null when no router can fill it.
     */
    suspend fun order(input: String, output: String, amount: BigInteger, taker: String? = null): Quote? {
        if (amount.signum() <= 0) return null
        val t = if (taker != null) "&taker=$taker" else ""
        val res = net.get("$base/ultra/v1/order?inputMint=$input&outputMint=$output&amount=$amount$t", errorBody = true)
        if (res.str("error") != null || res.str("outAmount") == null) return null
        return parseQuote(res)
    }

    suspend fun execute(signedTransaction: String, requestId: String): Executed {
        val body = buildJsonObject {
            put("signedTransaction", signedTransaction)
            put("requestId", requestId)
        }
        val res = net.post("$base/ultra/v1/execute", body.toString(), errorBody = true)
        val ok = res.str("status") == "Success"
        return Executed(
            ok = ok,
            signature = res.str("signature"),
            inAmount = res.str("inputAmountResult")?.toBigIntegerOrNull(),
            outAmount = res.str("outputAmountResult")?.toBigIntegerOrNull(),
            error = if (ok) null else (res.str("error") ?: res.str("status") ?: "unknown error"),
        )
    }

    /** Jupiter Shield: its own warnings per mint (not verified, can't sell, freezable and so on). */
    suspend fun shield(mints: Collection<String>): Map<String, List<ShieldWarning>> {
        val out = HashMap<String, List<ShieldWarning>>()
        for (chunk in mints.distinct().chunked(50)) {
            val w = net.get("$base/ultra/v1/shield?mints=${chunk.joinToString(",")}").o("warnings") ?: continue
            for ((mint, list) in w) {
                out[mint] = list.asArray.map {
                    ShieldWarning(it.str("type") ?: "?", it.str("message") ?: "", it.str("severity") ?: "info")
                }
            }
        }
        return out
    }

    /** SOL (as [SOL_MINT]) and token balances of a wallet. */
    suspend fun holdings(address: String): List<Holding> {
        val res = net.get("$base/ultra/v1/holdings/$address")
        val out = ArrayList<Holding>()
        res.str("amount")?.toBigIntegerOrNull()?.let { out += Holding(SOL_MINT, it, 9, false) }
        res.o("tokens")?.forEach { (mint, accounts) ->
            var total = BigInteger.ZERO
            var decimals = 0
            var frozen = false
            for (acc in accounts.asArray) {
                total += acc.str("amount")?.toBigIntegerOrNull() ?: BigInteger.ZERO
                decimals = acc.int("decimals") ?: decimals
                frozen = frozen || acc.bool("isFrozen") == true
            }
            if (total.signum() > 0) out += Holding(mint, total, decimals, frozen)
        }
        return out
    }

    companion object {
        fun parseQuote(res: JsonElement): Quote? {
            val outAmount = res.str("outAmount")?.toBigIntegerOrNull() ?: return null
            val inAmount = res.str("inAmount")?.toBigIntegerOrNull() ?: BigInteger.ZERO
            val labels = res.a("routePlan")?.mapNotNull { it.o("swapInfo")?.str("label") }?.distinct().orEmpty()
            val impact = res.dbl("priceImpactPct")?.let { it * 100 } ?: res.dbl("priceImpact")
            val network = (res.lng("signatureFeeLamports") ?: 0) + (res.lng("prioritizationFeeLamports") ?: 0)
            return Quote(
                inAmount = inAmount,
                outAmount = outAmount,
                priceImpactPct = impact,
                route = labels.joinToString(" + ").ifBlank { res.str("router") },
                requestId = res.str("requestId"),
                transaction = res.str("transaction"),
                feeBps = res.int("feeBps"),
                rentLamports = res.lng("rentFeeLamports") ?: 0,
                networkLamports = network,
                inputMint = res.str("inputMint"),
                outputMint = res.str("outputMint"),
            )
        }

        private fun window(el: JsonElement?): Window? = el?.let {
            Window(
                priceChange = it.dbl("priceChange"),
                buyVolume = it.dbl("buyVolume"),
                sellVolume = it.dbl("sellVolume"),
                numBuys = it.int("numBuys"),
                numSells = it.int("numSells"),
                numTraders = it.int("numTraders"),
                numNetBuyers = it.int("numNetBuyers"),
                holderChange = it.dbl("holderChange"),
                liquidityChange = it.dbl("liquidityChange"),
            )
        }

        private fun time(s: String?): Long? = s?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }

        fun parseToken(el: JsonElement): Token? {
            val mint = el.str("id") ?: return null
            val audit = el.o("audit")?.let {
                Audit(
                    mintAuthorityDisabled = it.bool("mintAuthorityDisabled"),
                    freezeAuthorityDisabled = it.bool("freezeAuthorityDisabled"),
                    topHoldersPct = it.dbl("topHoldersPercentage"),
                    devBalancePct = it.dbl("devBalancePercentage"),
                    devMints = it.int("devMints"),
                    devMigrations = it.int("devMigrations"),
                )
            }
            val tags = el.a("tags")?.mapNotNull { runCatching { it.jsonPrimitive.contentOrNull }.getOrNull() }.orEmpty()
            return Token(
                mint = mint,
                symbol = el.str("symbol") ?: "?",
                name = el.str("name") ?: "",
                createdAt = time(el.o("firstPool")?.str("createdAt")) ?: time(el.str("createdAt")),
                dev = el.str("dev"),
                launchpad = el.str("launchpad"),
                tokenProgram = el.str("tokenProgram"),
                decimals = el.int("decimals"),
                priceUsd = el.dbl("usdPrice"),
                mcapUsd = el.dbl("mcap") ?: el.dbl("fdv"),
                liquidityUsd = el.dbl("liquidity"),
                holders = el.int("holderCount"),
                verified = el.bool("isVerified") == true || "verified" in tags,
                tags = tags,
                organicScore = el.dbl("organicScore"),
                organicLabel = el.str("organicScoreLabel"),
                audit = audit,
                s5m = window(el.o("stats5m")),
                s1h = window(el.o("stats1h")),
                s6h = window(el.o("stats6h")),
                s24h = window(el.o("stats24h")),
                icon = el.str("icon"),
                totalSupply = el.dbl("totalSupply"),
                circSupply = el.dbl("circSupply"),
            )
        }
    }
}

/** Fill in what [extra] knows and [base] doesn't. */
fun Token.mergedWith(extra: Token?): Token {
    if (extra == null) return this
    return copy(
        symbol = if (symbol == "?") extra.symbol else symbol,
        name = name.ifBlank { extra.name },
        createdAt = createdAt ?: extra.createdAt,
        dev = dev ?: extra.dev,
        launchpad = launchpad ?: extra.launchpad,
        tokenProgram = tokenProgram ?: extra.tokenProgram,
        decimals = decimals ?: extra.decimals,
        priceUsd = priceUsd ?: extra.priceUsd,
        mcapUsd = mcapUsd ?: extra.mcapUsd,
        liquidityUsd = liquidityUsd ?: extra.liquidityUsd,
        holders = holders ?: extra.holders,
        verified = verified || extra.verified,
        tags = (tags + extra.tags).distinct(),
        organicScore = organicScore ?: extra.organicScore,
        organicLabel = organicLabel ?: extra.organicLabel,
        audit = audit ?: extra.audit,
        s5m = s5m ?: extra.s5m,
        s1h = s1h ?: extra.s1h,
        s6h = s6h ?: extra.s6h,
        s24h = s24h ?: extra.s24h,
        icon = icon ?: extra.icon,
        totalSupply = totalSupply ?: extra.totalSupply,
        circSupply = circSupply ?: extra.circSupply,
        bondingCurve = bondingCurve ?: extra.bondingCurve,
        bondingCurveAta = bondingCurveAta ?: extra.bondingCurveAta,
        pumpComplete = pumpComplete ?: extra.pumpComplete,
        quoteMint = quoteMint ?: extra.quoteMint,
        athMcapUsd = athMcapUsd ?: extra.athMcapUsd,
        hasSocials = hasSocials ?: extra.hasSocials,
        description = description ?: extra.description,
    )
}
