package bloodline.research

import bloodline.model.Account
import bloodline.model.Cohort
import bloodline.model.CohortStats
import bloodline.model.EquityPoint
import bloodline.model.ModelStats
import bloodline.model.Position
import bloodline.model.Scorecard
import bloodline.model.Settings
import bloodline.model.StrategyStats
import bloodline.model.Test
import bloodline.model.Trade
import bloodline.model.Tracked
import bloodline.model.Verdict
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

/** Checkpoints every tracked token gets, and when. */
object Horizons {
    val ALL = listOf("15m" to 15L, "1h" to 60L, "4h" to 240L, "24h" to 1_440L)
    val KEYS = ALL.map { it.first }

    fun upTo(key: String): List<String> = KEYS.take(KEYS.indexOf(key) + 1)

    /** Worst return seen at the checkpoints up to [key]; null unless [key] itself was reached. */
    fun minUpTo(t: Tracked, key: String): Double? {
        if (t.checks[key]?.price == null) return null
        return upTo(key).mapNotNull { t.ret(it) }.minOrNull()
    }

    fun maxUpTo(t: Tracked, key: String): Double? {
        if (t.checks[key]?.price == null) return null
        return upTo(key).mapNotNull { t.ret(it) }.maxOrNull()
    }
}

object Scorecards {
    private val DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.US)
    private val WHEN = DateTimeFormatter.ofPattern("MMM d HH:mm", Locale.US)

    fun build(
        rows: List<Tracked>,
        trades: List<Trade>,
        positions: List<Position>,
        accounts: List<Account>,
        equity: Map<String, List<EquityPoint>>,
        settings: Settings,
        model: ModelStats?,
        since: Long,
        now: Long,
        zone: ZoneId,
    ): Scorecard {
        val launches = rows.filter { it.population == "new" }
        val today = launches.count { it.t0 >= now - 86_400_000L }

        // Compare at the deepest checkpoint both groups have reached in decent numbers.
        val horizon = listOf("24h", "4h", "1h", "15m").firstOrNull { h ->
            Cohort.entries.filter { it != Cohort.CLEAN }.all { c -> launches.count { it.cohort == c && it.checks[h]?.price != null } >= 30 }
        } ?: "1h"

        val cohorts = Cohort.entries.map { c ->
            val g = launches.filter { it.cohort == c }
            val withH = g.filter { it.checks[horizon]?.price != null }
            CohortStats(
                cohort = c,
                n = g.size,
                withOutcome = withH.size,
                crashed = withH.count { (Horizons.minUpTo(it, horizon) ?: 0.0) <= -0.5 },
                rugged = withH.count { (Horizons.minUpTo(it, horizon) ?: 0.0) <= -0.9 },
                doubled = withH.count { (Horizons.maxUpTo(it, horizon) ?: 0.0) >= 1.0 },
                medianRet = Stats.median(withH.mapNotNull { it.ret(horizon) }),
            )
        }
        val rotten = launches.filter { it.cohort == Cohort.ROTTEN && it.checks[horizon]?.price != null }
        val unknown = launches.filter { it.cohort == Cohort.UNKNOWN && it.checks[horizon]?.price != null }
        val tests = ArrayList<Test>()
        if (rotten.size >= 10 && unknown.size >= 10) {
            fun rateTest(name: String, hit: (Tracked) -> Boolean): Test {
                val a = rotten.count(hit)
                val c = unknown.count(hit)
                return Test(name, a.toDouble() / rotten.size, c.toDouble() / unknown.size, Stats.fisher(a, rotten.size - a, c, unknown.size - c), rotten.size, unknown.size)
            }
            tests += rateTest("Fell 50%+ within $horizon") { (Horizons.minUpTo(it, horizon) ?: 0.0) <= -0.5 }
            tests += rateTest("Fell 90%+ within $horizon") { (Horizons.minUpTo(it, horizon) ?: 0.0) <= -0.9 }
            tests += rateTest("Doubled within $horizon") { (Horizons.maxUpTo(it, horizon) ?: 0.0) >= 1.0 }
            val rr = rotten.mapNotNull { it.ret(horizon) }
            val ur = unknown.mapNotNull { it.ret(horizon) }
            tests += Test("Median return at $horizon", Stats.median(rr) ?: 0.0, Stats.median(ur) ?: 0.0, Stats.mannWhitney(rr, ur), rr.size, ur.size)
        }
        // Most dead launches never trade, so their price never "falls": count the ones nobody bought.
        val rh = launches.filter { it.cohort == Cohort.ROTTEN && it.start.holders != null && it.checks["1h"]?.holders != null }
        val uh = launches.filter { it.cohort == Cohort.UNKNOWN && it.start.holders != null && it.checks["1h"]?.holders != null }
        if (rh.size >= 10 && uh.size >= 10) {
            fun noBuyers(t: Tracked) = (t.checks["1h"]!!.holders!!) <= t.start.holders!! + 2
            val a = rh.count(::noBuyers)
            val c = uh.count(::noBuyers)
            tests += Test("Drew no new buyers in its first hour", a.toDouble() / rh.size, c.toDouble() / uh.size, Stats.fisher(a, rh.size - a, c, uh.size - c), rh.size, uh.size)
        }

        val strategies = settings.strategies.mapNotNull { cfg ->
            val acc = accounts.firstOrNull { it.strategy == cfg.id } ?: return@mapNotNull null
            val closed = trades.filter { it.strategy == cfg.id && it.mode == bloodline.model.Mode.PAPER }
            val open = positions.filter { it.strategy == cfg.id && it.mode == bloodline.model.Mode.PAPER }
            val eq = acc.cashUsd + open.sumOf { it.lastValueUsd }
            StrategyStats(
                strategy = cfg.id,
                name = cfg.name,
                startUsd = acc.startUsd,
                equityUsd = eq,
                trades = closed.size,
                wins = closed.count { it.pnlUsd > 0 },
                pnlUsd = eq - acc.startUsd,
                openPositions = open.size,
                maxDrawdownPct = Stats.maxDrawdownPct(equity[cfg.id].orEmpty().map { it.usd } + eq),
                tradesByCohort = closed.groupingBy { it.cohort.name }.eachCount(),
                pnlByCohort = closed.groupBy { it.cohort.name }.mapValues { (_, v) -> v.sumOf { it.pnlUsd } },
            )
        }

        val recent = rows.filter { it.t0 >= now - 86_400_000L }
        val fakes = LinkedHashMap<String, Int>()
        fakes["total"] = recent.count { it.verdict == Verdict.FAKE }
        for (id in listOf("honeypot", "phantom_price", "impersonation", "permanent_delegate", "non_transferable", "default_frozen")) {
            val n = recent.count { it.verdict == Verdict.FAKE && id in it.flags }
            if (n > 0) fakes[id] = n
        }
        fakes["danger"] = recent.count { it.verdict == Verdict.DANGER }
        fakes["checked"] = recent.size

        val local = Instant.ofEpochMilli(now).atZone(zone)
        val day = local.toLocalDate().toString()
        val (headline, verdict) = verdict(tests, cohorts, strategies, horizon)
        val text = render(local.format(DAY), Instant.ofEpochMilli(since).atZone(zone).format(WHEN), launches.size, today, cohorts, tests, strategies, fakes, model, verdict, horizon)
        return Scorecard(day, now, since, launches.size, today, cohorts, tests, strategies, fakes, model, headline, text)
    }

    private fun verdict(tests: List<Test>, cohorts: List<CohortStats>, strategies: List<StrategyStats>, horizon: String): Pair<String, String> {
        val crash = tests.firstOrNull { it.name.startsWith("Fell 50%") }
        val money = strategies.joinToString(" · ") { "${it.name.substringBefore(' ')} ${signedPct(it.pnlUsd / it.startUsd * 100)}" }
        if (crash == null) {
            val r = cohorts.first { it.cohort == Cohort.ROTTEN }.withOutcome
            val u = cohorts.first { it.cohort == Cohort.UNKNOWN }.withOutcome
            return "Gathering data: $r rotten, $u unknown with outcomes · $money" to
                "Not enough history to judge yet ($r rotten and $u unknown tokens have reached the $horizon check). Give it another day."
        }
        val diff = (crash.rottenRate - crash.unknownRate) * 100
        val head = "Crashed: rotten ${pct(crash.rottenRate)} vs unknown ${pct(crash.unknownRate)} (p=${p(crash.pValue)}) · $money"
        val edge = when {
            crash.pValue < 0.05 && diff > 0 -> "Bloodline sorting is working as a filter: rotten tokens crashed ${diff.roundToInt()} points more often than unknown ones, and a gap that size is unlikely to be luck (p=${p(crash.pValue)})."
            crash.pValue < 0.05 -> "Surprise: rotten tokens crashed ${(-diff).roundToInt()} points less often than unknown ones (p=${p(crash.pValue)}). Skipping them isn't helping."
            else -> "No edge yet: rotten and unknown tokens crash at similar rates (${pct(crash.rottenRate)} vs ${pct(crash.unknownRate)}, p=${p(crash.pValue)}, so the gap could easily be luck)."
        }
        val best = strategies.filter { it.trades >= 20 }.maxByOrNull { it.pnlUsd }
        val trading = when {
            best == null -> " No strategy has 20 closed trades yet, so its P&L is mostly noise."
            best.pnlUsd > 0 -> " ${best.name} is up ${signedPct(best.pnlUsd / best.startUsd * 100)} over ${best.trades} trades."
            else -> " Every strategy with 20+ trades is losing money; keep live trading off."
        }
        return head to edge + trading
    }

    private fun render(
        day: String, since: String, n: Int, today: Int, cohorts: List<CohortStats>, tests: List<Test>,
        strategies: List<StrategyStats>, fakes: Map<String, Int>, model: ModelStats?, verdict: String, horizon: String,
    ): String = buildString {
        appendLine("Bloodline scorecard · $day")
        val by = cohorts.joinToString(" · ") { "${it.cohort.name.lowercase()} ${it.n}" }
        appendLine("Since $since: $n new launches classified ($by), $today in the last 24h.")
        appendLine()
        appendLine("Rotten vs unknown, at the $horizon check:")
        if (tests.isEmpty()) {
            appendLine("  Not enough tokens have reached it yet.")
        } else {
            for (t in tests) {
                val val1 = if (t.name.startsWith("Median")) signedPct(t.rottenRate * 100) else pct(t.rottenRate)
                val val2 = if (t.name.startsWith("Median")) signedPct(t.unknownRate * 100) else pct(t.unknownRate)
                val sig = if (t.pValue < 0.05) "real difference" else "could be luck"
                appendLine("  ${t.name}: rotten $val1 (n=${t.rottenN}) vs unknown $val2 (n=${t.unknownN}) · p=${p(t.pValue)}, $sig")
            }
            cohorts.firstOrNull { it.cohort == Cohort.CLEAN && it.withOutcome > 0 }?.let { c ->
                appendLine("  Clean (only ${c.withOutcome}): ${pct(c.crashed.toDouble() / c.withOutcome)} fell 50%+")
            }
        }
        appendLine()
        appendLine("Paper trading (fake money, real Jupiter prices):")
        for (s in strategies) {
            val wr = if (s.trades > 0) ", ${s.wins} won" else ""
            appendLine("  ${s.name}: \$${money(s.startUsd)} → \$${money(s.equityUsd)} (${signedPct(s.pnlUsd / s.startUsd * 100)}) · ${s.trades} closed$wr · ${s.openPositions} open · worst drawdown ${s.maxDrawdownPct.roundToInt()}%")
            if (s.tradesByCohort.isNotEmpty()) {
                appendLine("    by bloodline: " + s.tradesByCohort.entries.joinToString(" · ") { (c, k) -> "${c.lowercase()} $k trades, ${signedMoney(s.pnlByCohort[c] ?: 0.0)}" })
            }
        }
        appendLine()
        val total = fakes["total"] ?: 0
        val parts = listOfNotNull(
            fakes["honeypot"]?.let { "$it can't be sold" },
            fakes["phantom_price"]?.let { "$it phantom prices" },
            fakes["impersonation"]?.let { "$it impersonators" },
        )
        appendLine("Fake tokens caught in 24h: $total of ${fakes["checked"] ?: 0} checked${if (parts.isNotEmpty()) " (" + parts.joinToString(", ") + ")" else ""}; ${fakes["danger"] ?: 0} more rated dangerous.")
        model?.let { m ->
            val auc = m.auc?.let { "AUC ${String.format(Locale.US, "%.2f", it)} on ${m.evaluated} unseen tokens (0.50 = coin flip)" } ?: "not enough outcomes to score yet"
            appendLine("Learner: ${m.labeled} tokens learned from; $auc.")
        }
        appendLine()
        append("Verdict: ").append(verdict)
    }

    fun pct(x: Double) = "${(x * 100).roundToInt()}%"
    fun signedPct(x: Double) = (if (x >= 0) "+" else "−") + String.format(Locale.US, "%.1f", kotlin.math.abs(x)) + "%"
    fun money(x: Double) = String.format(Locale.US, "%.2f", x)
    fun signedMoney(x: Double) = (if (x >= 0) "+$" else "−$") + String.format(Locale.US, "%.2f", kotlin.math.abs(x))
    fun p(x: Double) = when {
        x < 0.001 -> "<0.001"
        x < 0.01 -> String.format(Locale.US, "%.3f", x)
        else -> String.format(Locale.US, "%.2f", x)
    }
}
