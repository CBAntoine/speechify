package bloodline.model

import kotlinx.serialization.Serializable

/** A token's bloodline: what its creator's past launches say about it. */
@Serializable
enum class Cohort { ROTTEN, UNKNOWN, CLEAN }

@Serializable
enum class Severity { INFO, WARN, HIGH, CRITICAL }

/** FAKE: built so you can't get your money out (impersonator, honeypot, phantom price). */
@Serializable
enum class Verdict { SAFE, CAUTION, DANGER, FAKE }

@Serializable
enum class Mode { PAPER, LIVE }

@Serializable
data class Window(
    val priceChange: Double? = null,
    val buyVolume: Double? = null,
    val sellVolume: Double? = null,
    val numBuys: Int? = null,
    val numSells: Int? = null,
    val numTraders: Int? = null,
    val numNetBuyers: Int? = null,
    val holderChange: Double? = null,
    val liquidityChange: Double? = null,
) {
    val volume: Double get() = (buyVolume ?: 0.0) + (sellVolume ?: 0.0)
    val trades: Int get() = (numBuys ?: 0) + (numSells ?: 0)
}

@Serializable
data class Audit(
    val mintAuthorityDisabled: Boolean? = null,
    val freezeAuthorityDisabled: Boolean? = null,
    val topHoldersPct: Double? = null,
    val devBalancePct: Double? = null,
    val devMints: Int? = null,
    val devMigrations: Int? = null,
)

/** What's known about a token at one moment, merged from Jupiter, pump.fun and DexScreener. */
@Serializable
data class Token(
    val mint: String,
    val symbol: String = "?",
    val name: String = "",
    val createdAt: Long? = null,
    val dev: String? = null,
    val launchpad: String? = null,
    val tokenProgram: String? = null,
    val decimals: Int? = null,
    val priceUsd: Double? = null,
    val mcapUsd: Double? = null,
    val liquidityUsd: Double? = null,
    val holders: Int? = null,
    val verified: Boolean = false,
    val tags: List<String> = emptyList(),
    val organicScore: Double? = null,
    val organicLabel: String? = null,
    val audit: Audit? = null,
    val s5m: Window? = null,
    val s1h: Window? = null,
    val s6h: Window? = null,
    val s24h: Window? = null,
    val icon: String? = null,
    val totalSupply: Double? = null,
    val circSupply: Double? = null,
    // pump.fun's own view, when the token launched there
    val bondingCurve: String? = null,
    val bondingCurveAta: String? = null,
    val pumpComplete: Boolean? = null,
    val quoteMint: String? = null,
    val athMcapUsd: Double? = null,
    val hasSocials: Boolean? = null,
    val description: String? = null,
) {
    fun ageMin(now: Long): Double? = createdAt?.let { (now - it) / 60_000.0 }
    val onCurve: Boolean get() = bondingCurve != null && pumpComplete != true
}

/** A token the creator launched before, from pump.fun. */
@Serializable
data class PastCoin(
    val mint: String,
    val symbol: String,
    val createdAt: Long,
    val mcapUsd: Double?,
    val athMcapUsd: Double?,
    val complete: Boolean,
)

@Serializable
data class Lineage(
    val cohort: Cohort,
    val reason: String,
    val dev: String? = null,
    val devMints: Int? = null,
    val devMigrations: Int? = null,
    val priorCoins: Int = 0,
    val priorDead: Int = 0,
    val priorAlive: Int = 0,
    val funder: String? = null,
    val funderLabel: String? = null,
    val familyCreators: Int = 0,
    val familyRotten: Int = 0,
    val version: Int = 1,
)

@Serializable
data class Flag(val id: String, val severity: Severity, val title: String, val detail: String = "")

/** How much real SOL stands behind a pump.fun bonding-curve price. */
@Serializable
data class Backing(
    val realSol: Double,
    val virtualSol: Double,
    /** SOL that everyone holding the coin could pull out by selling, at the curve's own maths. */
    val holdersCanPullSol: Double,
    /** realSol / holdersCanPullSol: 1.0 on an honest curve, near 0 when the price is phantom. */
    val coverage: Double,
    val standardCurve: Boolean,
    val mayhem: Boolean = false,
)

/** Buying a small amount and selling it straight back, priced by Jupiter. */
@Serializable
data class RoundTrip(
    val sizeSol: Double,
    val buyRoute: String? = null,
    val sellRoute: String? = null,
    val returnPct: Double? = null,
    val error: String? = null,
    /** No route for the whole amount, but a tenth of it does sell. */
    val partialSell: Boolean = false,
) {
    val sellable: Boolean get() = sellRoute != null
}

@Serializable
data class Report(
    val mint: String,
    val verdict: Verdict,
    val score: Int,
    val flags: List<Flag>,
    val checkedAt: Long,
    val deep: Boolean = false,
    val backing: Backing? = null,
    val roundTrip: RoundTrip? = null,
) {
    fun has(id: String) = flags.any { it.id == id }
}

@Serializable
data class Position(
    val id: String,
    val strategy: String,
    val mode: Mode,
    val mint: String,
    val symbol: String,
    val decimals: Int,
    val openedAt: Long,
    /** What went in, fees included. */
    val costUsd: Double,
    val costSol: Double,
    /** Token amount still held, in base units (text, so a u64 survives JSON). */
    val tokensRaw: String,
    val cohort: Cohort,
    val verdict: Verdict,
    val reason: String = "",
    val stopPct: Double,
    val peakPct: Double = 0.0,
    val lastPct: Double = 0.0,
    val lastValueUsd: Double = 0.0,
    val lastCheckedAt: Long = 0,
    val tookProfit: Boolean = false,
    /** Proceeds already banked from partial sells. */
    val realizedUsd: Double = 0.0,
    val realizedSol: Double = 0.0,
    val noRouteStrikes: Int = 0,
    val buyTx: String? = null,
    val entryLiquidityUsd: Double? = null,
    val sellFailures: Int = 0,
)

@Serializable
data class Trade(
    val id: String,
    val strategy: String,
    val mode: Mode,
    val mint: String,
    val symbol: String,
    val openedAt: Long,
    val closedAt: Long,
    val costUsd: Double,
    val proceedsUsd: Double,
    val pnlUsd: Double,
    val pnlPct: Double,
    val exitReason: String,
    val cohort: Cohort,
    val verdict: Verdict,
    val peakPct: Double = 0.0,
    val costSol: Double = 0.0,
    val proceedsSol: Double = 0.0,
    val sellTx: String? = null,
)

/** One strategy's fake-money account. */
@Serializable
data class Account(
    val strategy: String,
    val startUsd: Double,
    val cashUsd: Double,
    val dayKey: String = "",
    val dayStartEquity: Double = 0.0,
    val haltedUntil: Long = 0,
    val consecutiveLosses: Int = 0,
    val tradesToday: Int = 0,
)

@Serializable
data class Snap(val t: Long, val price: Double? = null, val mcap: Double? = null, val liq: Double? = null, val holders: Int? = null)

/**
 * One token in the experiment. Every token a scan classifies is followed for 24 hours, whether or not
 * the bot buys it, so the scorecard can compare rotten and unknown tokens on everything they did.
 */
@Serializable
data class Tracked(
    val mint: String,
    val symbol: String,
    /** "new": a launch classified within minutes of birth. "trending": an older token with activity. */
    val population: String,
    val t0: Long,
    val ageMin: Double? = null,
    val start: Snap,
    val cohort: Cohort,
    val cohortReason: String,
    val verdict: Verdict,
    val flags: List<String> = emptyList(),
    val score: Int = 0,
    val features: List<Double> = emptyList(),
    val predicted: Double? = null,
    val checks: Map<String, Snap> = emptyMap(),
    val bought: Boolean = false,
    val labeled: Boolean = false,
    val done: Boolean = false,
) {
    private fun ret(s: Snap?): Double? {
        val p0 = start.price ?: return null
        val p = s?.price ?: return null
        if (p0 <= 0) return null
        return p / p0 - 1
    }

    fun ret(key: String): Double? = ret(checks[key])
    val rets: List<Double> get() = checks.values.mapNotNull { ret(it) }
    val minRet: Double? get() = rets.minOrNull()
    val maxRet: Double? get() = rets.maxOrNull()
    val latestRet: Double? get() = checks.values.maxByOrNull { it.t }?.let { ret(it) }
    val crashed: Boolean get() = (minRet ?: 0.0) <= -0.5
    val rugged: Boolean get() = (minRet ?: 0.0) <= -0.9
    val doubled: Boolean get() = (maxRet ?: 0.0) >= 1.0
    val hasOutcome: Boolean get() = rets.isNotEmpty()
}

@Serializable
data class LogLine(val t: Long, val level: String, val msg: String)

@Serializable
data class EquityPoint(val t: Long, val usd: Double)

@Serializable
data class FamilyNode(
    val funder: String,
    val label: String? = null,
    val hub: Boolean = false,
    val creators: List<String> = emptyList(),
    val rottenCreators: List<String> = emptyList(),
)

@Serializable
data class LearnerState(
    val weights: List<Double> = emptyList(),
    val n: Int = 0,
    val positives: Int = 0,
    val evalP: List<Double> = emptyList(),
    val evalY: List<Int> = emptyList(),
    val featureVersion: Int = 1,
)

@Serializable
data class CohortStats(
    val cohort: Cohort,
    val n: Int,
    val withOutcome: Int,
    val crashed: Int,
    val rugged: Int,
    val doubled: Int,
    val medianRet: Double? = null,
)

@Serializable
data class Test(
    val name: String,
    val rottenRate: Double,
    val unknownRate: Double,
    val pValue: Double,
    val rottenN: Int,
    val unknownN: Int,
    /** Stable name for code: "crash50" is the main test; see [bloodline.research.Scorecards.realGaps]. */
    val id: String = "",
)

@Serializable
data class StrategyStats(
    val strategy: String,
    val name: String,
    val startUsd: Double,
    val equityUsd: Double,
    val trades: Int,
    val wins: Int,
    val pnlUsd: Double,
    val openPositions: Int,
    val maxDrawdownPct: Double,
    val tradesByCohort: Map<String, Int> = emptyMap(),
    val pnlByCohort: Map<String, Double> = emptyMap(),
)

@Serializable
data class ModelStats(val labeled: Int, val auc: Double? = null, val baseRate: Double? = null, val evaluated: Int = 0)

@Serializable
data class Scorecard(
    val day: String,
    val createdAt: Long,
    val since: Long,
    val classified: Int,
    val classifiedToday: Int,
    val cohorts: List<CohortStats>,
    val tests: List<Test>,
    val strategies: List<StrategyStats>,
    val fakesCaught: Map<String, Int>,
    val model: ModelStats? = null,
    val headline: String,
    val text: String,
)
