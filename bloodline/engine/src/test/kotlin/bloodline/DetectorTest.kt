package bloodline

import bloodline.analysis.Bloodline
import bloodline.analysis.Evidence
import bloodline.analysis.RugRadar
import bloodline.analysis.VerifiedIndex
import bloodline.json.asArray
import bloodline.model.Cohort
import bloodline.model.PastCoin
import bloodline.model.RoundTrip
import bloodline.model.Token
import bloodline.model.Verdict
import bloodline.solana.Pda
import bloodline.sources.Jupiter
import bloodline.sources.PumpFun
import bloodline.sources.Rpc
import com.google.common.truth.Truth.assertThat
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Test

/** The fake-token checks against real responses saved from pump.fun, Jupiter and Solana RPC. */
class DetectorTest {
    private val now = 1_796_001_800_000L
    private val jupTokens = Fixtures.json("jup_tokens.json").asArray.mapNotNull(Jupiter::parseToken)
    private val pumpCoins = Fixtures.json("pump_creator_coins.json").asArray.mapNotNull(PumpFun::parseCoin) +
        Fixtures.json("pump_latest.json").asArray.mapNotNull(PumpFun::parseCoin)

    private fun curves() = Fixtures.json("rpc_curves.json").jsonObject["result"]!!.jsonObject["value"]!!.asArray.map { Rpc.parseCurve(it as? JsonObject) }

    @Test
    fun parsesJupiterAuditFields() {
        val mgoat = jupTokens.first { it.symbol == "MGOAT" }
        assertThat(mgoat.dev).isEqualTo("9nX1MFF7kb8N4JCCTodYEnXkXZD9oqu8RkfqsusNcE9T")
        assertThat(mgoat.audit?.devMints).isEqualTo(264)
        assertThat(mgoat.audit?.mintAuthorityDisabled).isTrue()
        assertThat(mgoat.launchpad).isEqualTo("pump.fun")
        assertThat(mgoat.createdAt).isNotNull()
        assertThat(mgoat.s1h?.numTraders).isEqualTo(1)
    }

    @Test
    fun phantomCurveIsCaughtAndHonestCurveIsNot() {
        val (phantom, honest) = curves()
        val bad = RugRadar.backing(phantom!!, null, null)
        assertThat(bad.standardCurve).isFalse()
        assertThat(bad.coverage).isLessThan(0.01)
        val good = RugRadar.backing(honest!!, null, null)
        assertThat(good.standardCurve).isTrue()
        assertThat(good.coverage).isWithin(0.02).of(1.0)
        // On an honest curve, everyone selling gets back exactly the real SOL in it.
        assertThat(good.holdersCanPullSol).isWithin(0.05).of(good.realSol)
    }

    @Test
    fun phantomTokenIsFake() {
        val mgoat = jupTokens.first { it.symbol == "MGOAT" }.mergedWithPump()
        val mint = Rpc.parseMint(mgoat.mint, Fixtures.json("rpc_mint_t22.json").jsonObject["result"]!!.jsonObject["value"] as JsonObject)
        val report = RugRadar().assess(
            Evidence(mgoat, mint = mint, curve = curves()[0], roundTrip = RoundTrip(0.1, "Pump.fun", null, error = "no sell route")),
            now,
        )
        assertThat(report.verdict).isEqualTo(Verdict.FAKE)
        assertThat(report.flags.map { it.id }).contains("phantom_price")
        // The failed sell is explained by the phantom curve, not reported twice as a honeypot.
        assertThat(report.flags.map { it.id }).doesNotContain("honeypot")
        assertThat(report.flags.map { it.id }).contains("few_holders")
    }

    @Test
    fun honeypotWithoutCurveIsFake() {
        val t = Token("So1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", symbol = "HONEY", createdAt = now - 3_600_000)
        val report = RugRadar().assess(Evidence(t, roundTrip = RoundTrip(0.1, "Raydium", null, error = "no sell route")), now)
        assertThat(report.verdict).isEqualTo(Verdict.FAKE)
        assertThat(report.flags.first().id).isEqualTo("honeypot")
    }

    @Test
    fun impersonatorsAreFakeAndTheRealOneIsNot() {
        val index = VerifiedIndex(VerifiedIndex.fromVerified(jupTokens.filter { it.verified }))
        val fakeUsdc = jupTokens.first { it.symbol == "USDC" && !it.verified }
        assertThat(index.check(fakeUsdc)?.id).isEqualTo("impersonation")
        val realUsdc = jupTokens.first { it.mint == "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" }
        assertThat(index.check(realUsdc)).isNull()
        // Cyrillic letters and a $ don't hide it.
        assertThat(index.check(Token("x".repeat(44), symbol = "\$USDС"))?.id).isEqualTo("impersonation")
        // The pump.fun coin that called itself BTC ("THE REAL ONE!!! DONT TRUST OTHERS").
        assertThat(index.check(Token("y".repeat(44), symbol = "BTC", name = "BITPORN"))?.id).isEqualTo("impersonation")
        assertThat(index.check(Token("z".repeat(44), symbol = "GOATED", name = "Goated Cat"))).isNull()
    }

    @Test
    fun freezeAuthorityIsCriticalOnlyForUnverifiedTokens() {
        val usdcMint = Rpc.parseMint("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", Fixtures.json("rpc_mint_usdc.json").jsonObject["result"]!!.jsonObject["value"] as JsonObject)!!
        assertThat(usdcMint.freezeAuthority).isNotNull()
        val usdc = jupTokens.first { it.mint == usdcMint.mint }
        assertThat(RugRadar().assess(Evidence(usdc, mint = usdcMint), now).verdict).isNotEqualTo(Verdict.DANGER)
        val copy = Token("q".repeat(44), symbol = "NEWCOIN", createdAt = now - 600_000)
        assertThat(RugRadar().assess(Evidence(copy, mint = usdcMint.copy(mint = copy.mint)), now).verdict).isEqualTo(Verdict.DANGER)
    }

    @Test
    fun derivesPumpCurveAddresses() {
        val coin = pumpCoins.first { it.bondingCurve != null && it.tokenProgram != null }
        assertThat(Pda.pumpCurve(coin.mint)).isEqualTo(coin.bondingCurve)
        assertThat(Pda.ata(coin.bondingCurve!!, coin.mint, coin.tokenProgram!!)).isEqualTo(coin.bondingCurveAta)
    }

    @Test
    fun bloodlineRules() {
        val serial = Bloodline.classify("dev", 264, 1, null, "m", null, null, now)
        assertThat(serial.cohort).isEqualTo(Cohort.ROTTEN)
        assertThat(serial.reason).contains("264")
        assertThat(Bloodline.classify("dev", 1, 0, emptyList(), "m", null, null, now).cohort).isEqualTo(Cohort.UNKNOWN)
        assertThat(Bloodline.classify("dev", 4, 2, null, "m", null, null, now).cohort).isEqualTo(Cohort.CLEAN)
        val dead = (1..4).map { PastCoin("p$it", "P$it", now - 86_400_000, 900.0, 4_000.0, false) }
        assertThat(Bloodline.classify("dev", null, null, dead, "m", null, null, now).cohort).isEqualTo(Cohort.ROTTEN)
        val family = bloodline.model.FamilyNode("funder", creators = listOf("a", "b", "c"))
        assertThat(Bloodline.classify("dev", 1, 0, emptyList(), "m", family, null, now).cohort).isEqualTo(Cohort.ROTTEN)
        val hub = family.copy(hub = true)
        assertThat(Bloodline.classify("dev", 1, 0, emptyList(), "m", hub, "an exchange (Coinbase)", now).cohort).isEqualTo(Cohort.UNKNOWN)
    }

    @Test
    fun serialLauncherHistoryFromPumpFun() {
        val past = Fixtures.json("pump_creator_coins.json").asArray.mapNotNull { el ->
            PumpFun.parseCoin(el)?.let { PastCoin(it.mint, it.symbol, it.createdAt ?: 0, it.mcapUsd, it.athMcapUsd, it.pumpComplete == true) }
        }
        assertThat(past.size).isAtLeast(20)
        val l = Bloodline.classify("9nX1MFF7kb8N4JCCTodYEnXkXZD9oqu8RkfqsusNcE9T", null, null, past, "self", null, null, now + 6 * 3_600_000L)
        assertThat(l.cohort).isEqualTo(Cohort.ROTTEN)
    }

    private fun Token.mergedWithPump(): Token {
        val p = pumpCoins.firstOrNull { it.mint == mint } ?: return this
        return copy(bondingCurve = p.bondingCurve, bondingCurveAta = p.bondingCurveAta, pumpComplete = p.pumpComplete)
    }
}
