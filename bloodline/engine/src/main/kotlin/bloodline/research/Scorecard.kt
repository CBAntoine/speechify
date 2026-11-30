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
        fun rateTest(id: String, name: String, r: List<Tracked>, u: List<Tracked>, hit: (Tracked) -> Boolean): Test {
            val a = r.count(hit)
            val c = u.count(hit)
            return Test(name, a.toDouble() / r.size, c.toDouble() / u.size, Stats.fisher(a, r.size - a, c, u.size - c), r.size, u.size, id)
        }
        val fell50 = { t: Tracked -> (Horizons.minUpTo(t, horizon) ?: 0.0) <= -0.5 }
        if (rotten.size >= 10 && unknown.size >= 10) {
            tests += rateTest(CRASH50, "Fell 50%+ within $horizon", rotten, unknown, fell50)
            tests += rateTest("crash90", "Fell 90%+ within $horizon", rotten, unknown) { (Horizons.minUpTo(it, horizon) ?: 0.0) <= -0.9 }
            tests += rateTest("doubled", "Doubled within $horizon", rotten, unknown) { (Horizons.maxUpTo(it, horizon) ?: 0.0) >= 1.0 }
            val rr = rotten.mapNotNull { it.ret(horizon) }
            val ur = unknown.mapNotNull { it.ret(horizon) }
            tests += Test("Median return at $horizon", Stats.median(rr) ?: 0.0, Stats.median(ur) ?: 0.0, Stats.mannWhitney(rr, ur), rr.size, ur.size, "median")
            // The strategies only buy what the fake-token check lets through, so what matters for
            // trading is whether bloodline still tells those apart.
            val rp = rotten.filter { it.verdict <= Verdict.CAUTION }
            val up = unknown.filter { it.verdict <= Verdict.CAUTION }
            if (rp.size >= 10 && up.size >= 10) tests += rateTest(CRASH50_PASSED, "Fell 50%+ within $horizon, among tokens that passed the fake check", rp, up, fell50)
        }
        // Most dead launches never trade, so their price never "falls": count the ones nobody bought.
        val rh = launches.filter { it.cohort == Cohort.ROTTEN && it.start.holders != null && it.checks["1h"]?.holders != null }
        val uh = launches.filter { it.cohort == Cohort.UNKNOWN && it.start.holders != null && it.checks["1h"]?.holders != null }
        if (rh.size >= 10 && uh.size >= 10) {
            tests += rateTest("nobuyers", "Drew no new buyers in its first hour", rh, uh) { (it.checks["1h"]!!.holders!!) <= it.start.holders!! + 2 }
        }
        // How much bloodline and the fake-token check flag the same tokens.
        val ra = launches.filter { it.cohort == Cohort.ROTTEN }
        val ua = launches.filter { it.cohort == Cohort.UNKNOWN }
        if (ra.size >= 10 && ua.size >= 10) tests += rateTest(FAKE_RATE, "Rated fake by the fake-token check", ra, ua) { it.verdict == Verdict.FAKE }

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

    const val CRASH50 = "crash50"
    const val CRASH50_PASSED = "crash50_passed"
    const val FAKE_RATE = "fake_rate"

    /**
     * Which gaps count as real. "Fell 50%+" is the question the experiment was set up to answer, so
     * it stands on its own at p < 0.05. The other tests are extra looks at the same tokens, and with
     * several of them one lucky p < 0.05 is likely, so they're held to Holm's correction.
     */
    fun realGaps(tests: List<Test>): Set<String> {
        val out = HashSet<String>()
        val main = tests.firstOrNull { it.id == CRASH50 }
        if (main != null && main.pValue < 0.05) out += main.name
        val rest = tests.filter { it !== main }.sortedBy { it.pValue }
        for ((i, t) in rest.withIndex()) {
            if (t.pValue < 0.05 / (rest.size - i)) out += t.name else break
        }
        return out
    }

    fun label(t: Test, real: Set<String>): String = when {
        t.name in real -> "real difference"
        t.pValue < 0.05 -> "suggestive, but with this many tests it could be luck"
        else -> "could be luck"
    }

    private fun describe(t: Test): String {
        val med = t.name.startsWith("Median")
        val a = if (med) signedPct(t.rottenRate * 100) else pct(t.rottenRate)
        val b = if (med) signedPct(t.unknownRate * 100) else pct(t.unknownRate)
        return "${t.name.replaceFirstChar { it.lowercase() }} (rotten $a vs unknown $b, ${pv(t.pValue)})"
    }

    private fun verdict(tests: List<Test>, cohorts: List<CohortStats>, strategies: List<StrategyStats>, horizon: String): Pair<String, String> {
        val crash = tests.firstOrNull { it.id == CRASH50 }
        val money = strategies.joinToString(" · ") { "${it.name.substringBefore(' ')} ${signedPct(it.pnlUsd / it.startUsd * 100)}" }
        if (crash == null) {
            val r = cohorts.first { it.cohort == Cohort.ROTTEN }.withOutcome
            val u = cohorts.first { it.cohort == Cohort.UNKNOWN }.withOutcome
            return "Gathering data: $r rotten, $u unknown with outcomes · $money" to
                "Not enough history to judge yet ($r rotten and $u unknown tokens have reached the $horizon check). Give it another day."
        }
        val real = realGaps(tests)
        val diff = (crash.rottenRate - crash.unknownRate) * 100
        val head = "Crashed: rotten ${pct(crash.rottenRate)} vs unknown ${pct(crash.unknownRate)} (${pv(crash.pValue)}) · $money"
        val passed = tests.firstOrNull { it.id == CRASH50_PASSED }
        val holdsAmongPassed = passed == null || (passed.name in real && passed.rottenRate > passed.unknownRate)
        val edge = when {
            crash.pValue < 0.05 && diff > 0 && holdsAmongPassed -> "Bloodline sorting is working as a filter: rotten tokens crashed ${diff.roundToInt()} points more often than unknown ones, and a gap that size is unlikely to be luck (${pv(crash.pValue)})."
            crash.pValue < 0.05 && diff > 0 -> "Rotten tokens crashed ${diff.roundToInt()} points more often than unknown ones (${pv(crash.pValue)}), but mostly ones the fake-token check already rejects."
            crash.pValue < 0.05 -> "Surprise: rotten tokens crashed ${(-diff).roundToInt()} points less often than unknown ones (${pv(crash.pValue)}). Skipping them isn't helping."
            else -> "No edge yet: rotten and unknown tokens crash at similar rates (${pct(crash.rottenRate)} vs ${pct(crash.unknownRate)}, ${pv(crash.pValue)}, so the gap could easily be luck)."
        }
        val amongPassed = passed?.let {
            " Among tokens that passed the fake check, the only ones the strategies buy, ${pct(it.rottenRate)} of rotten vs ${pct(it.unknownRate)} of unknown fell 50%+ (${pv(it.pValue)}, ${label(it, real)})."
        } ?: ""
        val extra = tests.filter { it.id != CRASH50 && it.id != CRASH50_PASSED && it.name in real }
        val also = if (extra.isEmpty()) "" else " Also a real gap, allowing for the ${tests.size} tests: " + extra.joinToString("; ") { describe(it) } + "."
        val best = strategies.filter { it.trades >= 20 }.maxByOrNull { it.pnlUsd }
        val trading = when {
            best == null -> " No strategy has 20 closed trades yet, so its P&L is mostly noise."
            best.pnlUsd > 0 -> " ${best.name} is up ${signedPct(best.pnlUsd / best.startUsd * 100)} over ${best.trades} trades."
            else -> " Every strategy with 20+ trades is losing money; keep live trading off."
        }
        return head to edge + amongPassed + also + trading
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
            val real = realGaps(tests)
            for (t in tests) {
                val val1 = if (t.name.startsWith("Median")) signedPct(t.rottenRate * 100) else pct(t.rottenRate)
                val val2 = if (t.name.startsWith("Median")) signedPct(t.unknownRate * 100) else pct(t.unknownRate)
                appendLine("  ${t.name}: rotten $val1 (n=${t.rottenN}) vs unknown $val2 (n=${t.unknownN}) · ${pv(t.pValue)}, ${label(t, real)}")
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

    /** "p=0.25", or "p<0.001" for tiny ones. */
    fun pv(x: Double) = if (x < 0.001) "p<0.001" else "p=${p(x)}"
}
