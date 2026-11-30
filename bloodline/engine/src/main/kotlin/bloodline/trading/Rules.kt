package bloodline.trading

import bloodline.model.Account
import bloodline.model.Cohort
import bloodline.model.Lineage
import bloodline.model.Position
import bloodline.model.Report
import bloodline.model.StrategyConfig
import bloodline.model.Token

/** [key] is a short label without numbers, so a scan can count how often each reason came up. */
data class Decision(val ok: Boolean, val why: String, val key: String = why) {
    companion object {
        val YES = Decision(true, "")
        fun no(why: String, key: String = why) = Decision(false, why, key)
    }
}

/** Whether a token fits a strategy. Cheap checks first; the deep check comes after. */
object Entry {
    fun screen(cfg: StrategyConfig, t: Token, lineage: Lineage?, light: Report?, now: Long): Decision {
        val age = t.ageMin(now) ?: return Decision.no("unknown age")
        if (age < cfg.minAgeMin) return Decision.no("too new (${age.toInt()} min)", "too new")
        if (age > cfg.maxAgeMin) return Decision.no("too old")
        if (t.verified && cfg.universe == "trending" && (t.mcapUsd ?: 0.0) > 50_000_000) return Decision.no("established token")
        if ((t.liquidityUsd ?: 0.0) < cfg.minLiquidityUsd) return Decision.no("liquidity under \$${cfg.minLiquidityUsd.toInt()}", "thin liquidity")
        if ((t.holders ?: 0) < cfg.minHolders) return Decision.no("fewer than ${cfg.minHolders} holders", "too few holders")
        val top = t.audit?.topHoldersPct
        if (top != null && age > 5 && top > cfg.maxTopHoldersPct) return Decision.no("top holders own ${top.toInt()}%", "top holders own too much")
        if (cfg.excludeRotten && lineage?.cohort == Cohort.ROTTEN) return Decision.no("rotten bloodline")
        if (cfg.minOrganicScore > 0 && (t.organicScore ?: 0.0) < cfg.minOrganicScore) return Decision.no("low organic activity")
        if (cfg.universe == "trending") {
            val ch = t.s1h?.priceChange ?: return Decision.no("no 1h data")
            if (ch < cfg.minChange1hPct) return Decision.no("not rising (${ch.toInt()}% 1h)", "not rising")
            if (ch > cfg.maxChange1hPct) return Decision.no("already up ${ch.toInt()}% in 1h", "already ran up")
            if (cfg.requireNetBuyers && (t.s1h.numNetBuyers ?: 0) <= 0) return Decision.no("more sellers than buyers")
        }
        if (light != null && light.verdict > cfg.maxVerdict) return Decision.no("verdict ${light.verdict}", "rated ${light.verdict.name.lowercase()}")
        return Decision.YES
    }

    /** After the on-chain and round-trip checks. */
    fun confirm(cfg: StrategyConfig, deep: Report): Decision {
        if (deep.verdict > cfg.maxVerdict) {
            return Decision.no("verdict ${deep.verdict}: ${deep.flags.firstOrNull()?.title ?: ""}", "rated ${deep.verdict.name.lowercase()} on the full check")
        }
        val rt = deep.roundTrip ?: return Decision.no("no round-trip test")
        if (!rt.sellable) return Decision.no("can't sell back")
        val r = rt.returnPct ?: return Decision.no("round trip unpriced")
        if (r < -cfg.maxRoundTripLossPct) return Decision.no("round trip loses ${-r.toInt()}%", "round trip too costly")
        return Decision.YES
    }

    /** A composite used to rank candidates when the learner isn't trusted yet. */
    fun momentum(t: Token): Double {
        val h1 = t.s1h ?: return 0.0
        val net = (h1.numNetBuyers ?: 0).toDouble()
        val organic = (t.organicScore ?: 0.0) / 100
        val share = if (h1.volume > 0) (h1.buyVolume ?: 0.0) / h1.volume else 0.5
        return organic * 2 + (share - 0.5) * 4 + kotlin.math.tanh(net / 25) + kotlin.math.tanh((h1.priceChange ?: 0.0) / 80)
    }
}

/** Account-level brakes: daily loss limit, trade count, losing streaks, open positions. */
object Risk {
    fun canOpen(cfg: StrategyConfig, acc: Account, equity: Double, open: Int, now: Long): Decision {
        if (!cfg.enabled) return Decision.no("strategy off")
        if (acc.haltedUntil > now) return Decision.no("paused after losses")
        if (open >= cfg.maxOpen) return Decision.no("already ${cfg.maxOpen} open")
        if (acc.tradesToday >= cfg.maxTradesPerDay) return Decision.no("hit ${cfg.maxTradesPerDay} trades today")
        val dayLoss = if (acc.dayStartEquity > 0) (acc.dayStartEquity - equity) / acc.dayStartEquity * 100 else 0.0
        if (dayLoss >= cfg.dailyLossLimitPct) return Decision.no("daily loss limit (${dayLoss.toInt()}%)")
        return Decision.YES
    }

    fun sizeUsd(cfg: StrategyConfig, equity: Double, cash: Double): Double =
        minOf(cfg.maxPositionUsd, equity * cfg.positionPct / 100, cash * 0.98).let { if (it < 5.0) 0.0 else it }
}

data class ExitCall(val fraction: Double, val reason: String)

/**
 * Exits, checked every few minutes against what Jupiter would actually pay. pnl and peak are for
 * the whole position in percent, partial sales included.
 */
object Exits {
    fun decide(cfg: StrategyConfig, p: Position, pnlPct: Double, peakPct: Double, now: Long, rugAlarm: String?): ExitCall? {
        val ageMin = (now - p.openedAt) / 60_000.0
        if (rugAlarm != null) return ExitCall(1.0, "Rug alarm: $rugAlarm")
        if (pnlPct <= -p.stopPct) {
            return ExitCall(1.0, if (p.stopPct <= 3.0) "Back to break-even after a run" else "Stop-loss at ${pnlPct.toInt()}%")
        }
        if (!p.tookProfit && pnlPct >= cfg.takeProfitPct) {
            return ExitCall(cfg.takeProfitFraction, "Took ${(cfg.takeProfitFraction * 100).toInt()}% off at +${pnlPct.toInt()}%")
        }
        if (peakPct >= cfg.trailAfterPct) {
            val floor = (1 + peakPct / 100) * (1 - cfg.trailPct / 100) - 1
            if (pnlPct / 100 <= floor) return ExitCall(1.0, "Trailing stop: +${peakPct.toInt()}% peak, now ${signed(pnlPct)}%")
        }
        if (ageMin >= cfg.maxHoldMin) return ExitCall(1.0, "Held the maximum ${(cfg.maxHoldMin / 60).toInt()}h")
        if (ageMin >= cfg.timeStopMin && kotlin.math.abs(pnlPct) <= cfg.timeStopBandPct) {
            return ExitCall(1.0, "Going nowhere after ${(ageMin / 60).toInt()}h (${signed(pnlPct)}%)")
        }
        return null
    }

    /** Where the stop sits once a position has run: break-even (minus fees) after [StrategyConfig.breakevenAfterPct]. */
    fun stopFor(cfg: StrategyConfig, p: Position, peakPct: Double): Double =
        if (peakPct >= cfg.breakevenAfterPct || p.tookProfit) minOf(p.stopPct, 2.0) else p.stopPct

    private fun signed(x: Double) = if (x >= 0) "+${x.toInt()}" else "${x.toInt()}"
}
