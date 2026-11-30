package bloodline.model

import kotlinx.serialization.Serializable

/** One trading playbook. Each runs its own fake-money account, so the scorecard can compare them. */
@Serializable
data class StrategyConfig(
    val id: String,
    val name: String,
    val enabled: Boolean = true,
    /** "new" buys launches minutes old; "trending" buys older tokens that are already trading. */
    val universe: String,
    val minAgeMin: Double,
    val maxAgeMin: Double,
    val minLiquidityUsd: Double,
    val minHolders: Int,
    val maxTopHoldersPct: Double,
    /** The bloodline idea: skip tokens whose creator's history is rotten. */
    val excludeRotten: Boolean,
    /** Worst verdict it will still buy. */
    val maxVerdict: Verdict,
    val minOrganicScore: Double,
    val minChange1hPct: Double,
    val maxChange1hPct: Double,
    val requireNetBuyers: Boolean,
    /** Skip if buying and selling straight back would lose more than this (fees, tax, thin pool). */
    val maxRoundTripLossPct: Double,
    /** Position size: this percent of the account's equity, capped by [maxPositionUsd]. */
    val positionPct: Double,
    val maxPositionUsd: Double,
    val maxOpen: Int,
    val stopLossPct: Double,
    val takeProfitPct: Double,
    /** Share of the position sold at the take-profit; the rest rides a trailing stop. */
    val takeProfitFraction: Double,
    val trailPct: Double,
    val trailAfterPct: Double,
    val breakevenAfterPct: Double,
    /** Leave a position going nowhere after this long... */
    val timeStopMin: Double,
    /** ...if it's within this band of break-even. */
    val timeStopBandPct: Double,
    val maxHoldMin: Double,
    /** Stop opening trades for the day after losing this share of the day's starting equity. */
    val dailyLossLimitPct: Double,
    val maxTradesPerDay: Int,
    /** After this many losses in a row, pause for [pauseMin]. */
    val pauseAfterLosses: Int,
    val pauseMin: Double,
    /** Use the learned model as an extra filter once it has proven itself on enough tokens. */
    val useLearner: Boolean = true,
)

/** Real-money trading. Off until you set it up, and fenced in by hard limits. */
@Serializable
data class LiveConfig(
    val enabled: Boolean = false,
    /** Which strategy's signals get real trades. Paper trading carries on for every strategy. */
    val strategy: String = "survivor",
    val maxSolPerTrade: Double = 0.05,
    val maxOpen: Int = 2,
    val dailyLossLimitSol: Double = 0.15,
    /** Always keep this much SOL in the wallet for fees. */
    val reserveSol: Double = 0.02,
) {
    companion object {
        /** No setting can raise a single live trade above this. */
        const val HARD_MAX_SOL_PER_TRADE = 2.0
    }
}

@Serializable
data class Settings(
    val scanEveryMin: Int = 60,
    val checkEveryMin: Int = 3,
    /** Local hour (0-23) for the daily scorecard. */
    val scorecardHour: Int = 9,
    /** How many of the newest launches each scan classifies for the experiment. */
    val newPerScan: Int = 100,
    val paperStartUsd: Double = 500.0,
    /** Paper fills are this much worse than Jupiter's quote, for the price moving while a real order lands. */
    val executionHaircutPct: Double = 1.0,
    /** Extra deep checks (on-chain mint, curve, round trip, Shield) per scan, beyond trade candidates. */
    val deepChecksPerScan: Int = 40,
    val funderTracesPerScan: Int = 20,
    val historyLookupsPerScan: Int = 30,
    val strategies: List<StrategyConfig> = Defaults.strategies,
    val live: LiveConfig = LiveConfig(),
)

object Defaults {
    /** Exits for trades you open yourself from a token's page. Never opens anything on its own. */
    val manual = StrategyConfig(
        id = "manual", name = "Manual trades", enabled = false, universe = "manual",
        minAgeMin = 0.0, maxAgeMin = Double.MAX_VALUE, minLiquidityUsd = 0.0, minHolders = 0, maxTopHoldersPct = 100.0,
        excludeRotten = false, maxVerdict = Verdict.FAKE, minOrganicScore = 0.0, minChange1hPct = -100.0, maxChange1hPct = 1e9,
        requireNetBuyers = false, maxRoundTripLossPct = 100.0, positionPct = 100.0, maxPositionUsd = 1e9, maxOpen = 50,
        stopLossPct = 30.0, takeProfitPct = 100.0, takeProfitFraction = 0.5, trailPct = 25.0, trailAfterPct = 40.0,
        breakevenAfterPct = 40.0, timeStopMin = 1e9, timeStopBandPct = 0.0, maxHoldMin = 1e9, dailyLossLimitPct = 100.0,
        maxTradesPerDay = 1_000, pauseAfterLosses = 1_000, pauseMin = 0.0, useLearner = false,
    )

    /**
     * "sniper" replays the original bloodline test: buy brand-new launches whose creator isn't
     * rotten. "survivor" waits for tokens that lived through their first 20 minutes and are drawing
     * real buyers. Neither has proven an edge; that's what the scorecard is for.
     */
    val strategies = listOf(
        StrategyConfig(
            id = "sniper",
            name = "Bloodline sniper",
            universe = "new",
            minAgeMin = 0.0,
            maxAgeMin = 15.0,
            minLiquidityUsd = 0.0,
            minHolders = 0,
            maxTopHoldersPct = 60.0,
            excludeRotten = true,
            maxVerdict = Verdict.CAUTION,
            minOrganicScore = 0.0,
            minChange1hPct = -100.0,
            maxChange1hPct = 100_000.0,
            requireNetBuyers = false,
            maxRoundTripLossPct = 8.0,
            positionPct = 6.0,
            maxPositionUsd = 40.0,
            maxOpen = 5,
            stopLossPct = 35.0,
            takeProfitPct = 100.0,
            takeProfitFraction = 0.5,
            trailPct = 30.0,
            trailAfterPct = 50.0,
            breakevenAfterPct = 60.0,
            timeStopMin = 120.0,
            timeStopBandPct = 15.0,
            maxHoldMin = 24 * 60.0,
            dailyLossLimitPct = 15.0,
            maxTradesPerDay = 12,
            pauseAfterLosses = 4,
            pauseMin = 120.0,
        ),
        StrategyConfig(
            id = "survivor",
            name = "Survivor momentum",
            universe = "trending",
            minAgeMin = 20.0,
            maxAgeMin = 3 * 24 * 60.0,
            minLiquidityUsd = 10_000.0,
            minHolders = 80,
            maxTopHoldersPct = 45.0,
            excludeRotten = false,
            maxVerdict = Verdict.CAUTION,
            minOrganicScore = 25.0,
            minChange1hPct = 5.0,
            maxChange1hPct = 300.0,
            requireNetBuyers = true,
            maxRoundTripLossPct = 6.0,
            positionPct = 5.0,
            maxPositionUsd = 40.0,
            maxOpen = 4,
            stopLossPct = 20.0,
            takeProfitPct = 40.0,
            takeProfitFraction = 0.5,
            trailPct = 20.0,
            trailAfterPct = 25.0,
            breakevenAfterPct = 20.0,
            timeStopMin = 240.0,
            timeStopBandPct = 8.0,
            maxHoldMin = 48 * 60.0,
            dailyLossLimitPct = 10.0,
            maxTradesPerDay = 8,
            pauseAfterLosses = 3,
            pauseMin = 180.0,
        ),
    )
}
