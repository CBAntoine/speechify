package bloodline.engine

import bloodline.analysis.Bloodline
import bloodline.analysis.Evidence
import bloodline.analysis.Features
import bloodline.analysis.FunderTracer
import bloodline.analysis.Learner
import bloodline.analysis.RugRadar
import bloodline.analysis.VerifiedIndex
import bloodline.analysis.othersThan
import bloodline.analysis.withCreator
import bloodline.model.Account
import bloodline.model.Cohort
import bloodline.model.Defaults
import bloodline.model.EquityPoint
import bloodline.model.FamilyNode
import bloodline.model.Lineage
import bloodline.model.LogLine
import bloodline.model.Mode
import bloodline.model.ModelStats
import bloodline.model.PastCoin
import bloodline.model.Position
import bloodline.model.Report
import bloodline.model.RoundTrip
import bloodline.model.Scorecard
import bloodline.model.Settings
import bloodline.model.Snap
import bloodline.model.StrategyConfig
import bloodline.model.Token
import bloodline.model.Tracked
import bloodline.model.Trade
import bloodline.model.Verdict
import bloodline.net.Net
import bloodline.research.Horizons
import bloodline.research.Scorecards
import bloodline.solana.Base58
import bloodline.solana.Pda
import bloodline.solana.Signer
import bloodline.solana.Tx
import bloodline.sources.DexScreener
import bloodline.sources.Jupiter
import bloodline.sources.PumpFun
import bloodline.sources.Quote
import bloodline.sources.Rpc
import bloodline.sources.SOL_MINT
import bloodline.sources.TOKEN_2022_PROGRAM
import bloodline.sources.mergedWith
import bloodline.trading.Entry
import bloodline.trading.ExitCall
import bloodline.trading.Exits
import bloodline.trading.Risk
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.math.BigDecimal
import java.math.BigInteger
import java.time.Instant
import java.time.ZoneId
import java.util.Base64
import java.util.UUID

sealed interface Event {
    data class Opened(val position: Position) : Event
    data class Closed(val trade: Trade) : Event
    data class ScorecardReady(val card: Scorecard) : Event
    data class Alert(val title: String, val text: String) : Event
}

data class Inspection(val token: Token, val lineage: Lineage, val report: Report, val past: List<PastCoin>?)

/**
 * The bot. [tick] does whatever is due: a scan every hour (new launches classified by bloodline,
 * checked for fakes, followed for 24 hours, and bought when a strategy likes them) and, every few
 * minutes, a check of open positions against real Jupiter quotes plus the experiment's checkpoints.
 * Once a day it writes the scorecard. Paper trading always runs; live trading only when set up.
 */
class Engine(
    private val store: Store,
    val net: Net = Net(),
    rpcUrl: String = Rpc.DEFAULT_URL,
    private val clock: () -> Long = System::currentTimeMillis,
    private val zone: ZoneId = ZoneId.systemDefault(),
) {
    val pump = PumpFun(net)
    val jup = Jupiter(net)
    val rpc = Rpc(net, rpcUrl)
    private val dex = DexScreener(net)
    private val radar = RugRadar(VerifiedIndex(store.loadVerified()))
    private val tracer = FunderTracer(rpc)
    private val lock = Mutex()

    private val _state = MutableStateFlow(prepare(store.load() ?: EngineState(startedAt = clock())))
    val state: StateFlow<EngineState> = _state
    /**
     * Finished experiment rows: the last [KEEP_DONE] (about a week) stay in memory for the scorecard,
     * read on first use off the main thread. Every row stays on disk for the CSV export.
     */
    private val done: ArrayDeque<Tracked> by lazy { ArrayDeque(store.loadDone(KEEP_DONE)) }
    private var learner = Learner(_state.value.learner)

    /** The live wallet, when one is set up. */
    @Volatile var signer: Signer? = null
    @Volatile var listener: (Event) -> Unit = {}
    @Volatile var solUsd: Double? = null
        private set
    private val _activity = MutableStateFlow<String?>(null)
    /** What the bot is doing right now, for the app. */
    val activity: StateFlow<String?> = _activity

    private val s: EngineState get() = _state.value
    private val settings: Settings get() = s.settings

    private fun prepare(st: EngineState): EngineState {
        val ids = st.settings.strategies.map { it.id } + Defaults.manual.id
        val missing = ids.filter { id -> st.accounts.none { it.strategy == id } }
        val start = st.settings.paperStartUsd
        return st.copy(accounts = st.accounts + missing.map { Account(it, start, start) })
    }

    fun strategy(id: String): StrategyConfig = settings.strategies.firstOrNull { it.id == id } ?: Defaults.manual

    // ── Housekeeping ─────────────────────────────────────────────────────────────────────────────

    fun log(msg: String, level: String = "info") {
        _state.update { it.copy(log = (it.log + LogLine(clock(), level, msg)).takeLast(400)) }
    }

    private fun alert(title: String, text: String) {
        log("$title: $text", "alert")
        listener(Event.Alert(title, text))
    }

    fun save() = store.save(s.copy(learner = learner.state()))

    fun setRpcUrl(url: String) {
        rpc.url = url
    }

    fun updateSettings(f: (Settings) -> Settings) {
        _state.update { prepare(it.copy(settings = f(it.settings))) }
        save()
    }

    private suspend fun <T> attempt(errors: MutableList<String>, what: String, block: suspend () -> T): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        errors += "$what: ${e.message?.take(140) ?: e.javaClass.simpleName}"
        null
    }

    private suspend fun refreshSol() {
        runCatching { jup.solPrice() }.getOrNull()?.let { solUsd = it }
        if (solUsd == null) runCatching { dex.tokens(listOf(SOL_MINT))[SOL_MINT]?.priceUsd }.getOrNull()?.let { solUsd = it }
    }

    private suspend fun refreshVerified(errors: MutableList<String>) {
        val list = attempt(errors, "Jupiter verified list") { jup.verified() } ?: return
        val known = VerifiedIndex.fromVerified(list)
        if (known.size < 100) return
        store.saveVerified(known)
        radar.index = VerifiedIndex(known)
        _state.update { it.copy(verifiedAt = clock()) }
        log("Loaded ${known.size} verified tokens for impersonation checks")
    }

    private fun dayKey(now: Long) = Instant.ofEpochMilli(now).atZone(zone).toLocalDate().toString()

    fun equity(strategyId: String, st: EngineState = s): Double {
        val acc = st.accounts.firstOrNull { it.strategy == strategyId } ?: return 0.0
        return acc.cashUsd + st.positions.filter { it.strategy == strategyId && it.mode == Mode.PAPER }.sumOf { it.lastValueUsd }
    }

    /** A new local day resets each account's daily loss limit and trade count. */
    private fun rollDay(now: Long) {
        val key = dayKey(now)
        _state.update { st ->
            st.copy(
                accounts = st.accounts.map { a -> if (a.dayKey == key) a else a.copy(dayKey = key, dayStartEquity = equity(a.strategy, st), tradesToday = 0) },
                liveDay = key,
                liveDayPnlSol = if (st.liveDay == key) st.liveDayPnlSol else 0.0,
                liveHalted = if (st.liveDay == key) st.liveHalted else null,
            )
        }
    }

    private fun setActivity(what: String?) {
        _activity.value = what
    }

    // ── The schedule ─────────────────────────────────────────────────────────────────────────────

    /** Runs whatever is due. Call it every few minutes. */
    suspend fun tick() {
        val now = clock()
        if (now - s.lastCheckAt >= settings.checkEveryMin * 60_000L - 30_000) check()
        if (now - s.lastScanAt >= settings.scanEveryMin * 60_000L - 60_000) scan()
        maybeScorecard()
    }

    /** When the next tick has work to do. */
    fun nextDueAt(): Long = minOf(s.lastCheckAt + settings.checkEveryMin * 60_000L, s.lastScanAt + settings.scanEveryMin * 60_000L)

    // ── Scan ─────────────────────────────────────────────────────────────────────────────────────

    suspend fun scan(): ScanSummary = lock.withLock {
        setActivity("Scanning new launches")
        try {
            doScan()
        } finally {
            setActivity(null)
            save()
        }
    }

    private fun isMajor(t: Token): Boolean =
        t.tags.any { it == "stable" || it == "lst" || it.contains("xstock") || it.contains("tokenized") } ||
            (t.verified && (t.mcapUsd ?: 0.0) > 50_000_000) || t.mint == SOL_MINT

    private suspend fun doScan(): ScanSummary {
        val started = clock()
        val errors = ArrayList<String>()
        val cfg = settings
        refreshSol()
        if (started - s.verifiedAt > 3 * 86_400_000L || radar.index.size < 100) refreshVerified(errors)
        rollDay(started)

        // 1. New launches: pump.fun's newest coins plus Jupiter's newest pools on any launchpad.
        val launches = LinkedHashMap<String, Token>()
        for (page in 0 until (cfg.newPerScan + 49) / 50) {
            attempt(errors, "pump.fun") { pump.latest(50, page * 50) }?.forEach { launches.putIfAbsent(it.mint, it) }
        }
        attempt(errors, "Jupiter recent") { jup.recent() }?.forEach { t -> launches[t.mint] = t.mergedWith(launches[t.mint]) }

        // 2. Older tokens with activity, for the survivor strategy.
        val trending = LinkedHashMap<String, Token>()
        for (kind in listOf("toptrending", "toporganicscore", "toptraded")) {
            attempt(errors, "Jupiter $kind") { jup.top(kind, "1h", 50) }?.forEach { trending.putIfAbsent(it.mint, it) }
        }
        trending.values.removeAll { isMajor(it) || (it.ageMin(started) ?: 0.0) > 7 * 1_440 || it.mint in launches }

        // 3. Jupiter's audit data (creator's launch count, authorities, holders) for the launches.
        val needJup = launches.values.filter { it.audit == null || it.priceUsd == null }.map { it.mint }
        val jupData = attempt(errors, "Jupiter tokens") { jup.tokens(needJup) }.orEmpty()
        var fresh = launches.values.map { p -> (jupData[p.mint] ?: p).mergedWith(p) }
            .filter { (it.ageMin(started) ?: 0.0) <= 15.0 }
            .take(cfg.newPerScan + 30)
        // Without a starting price a launch can't join the experiment, so if Jupiter didn't answer,
        // ask DexScreener, then fall back on pump.fun's own market cap (1B tokens on its curve).
        val unpriced = fresh.filter { it.priceUsd == null }.map { it.mint }
        if (unpriced.isNotEmpty()) {
            val dexData = attempt(errors, "DexScreener") { dex.tokens(unpriced.take(90)) }.orEmpty()
            fresh = fresh.map { t ->
                when {
                    t.priceUsd != null -> t
                    dexData[t.mint]?.priceUsd != null -> t.mergedWith(dexData[t.mint])
                    t.launchpad == "pump.fun" && t.mcapUsd != null -> t.copy(priceUsd = t.mcapUsd / 1e9)
                    else -> t
                }
            }
        }
        val all = (fresh + trending.values).distinctBy { it.mint }
        val byMint = all.associateBy { it.mint }

        // 4. Bloodlines: earlier coins for ambiguous creators, first funder for fresh ones.
        val records = HashMap(s.creators)
        val family = LinkedHashMap(s.family)
        var historyBudget = cfg.historyLookupsPerScan
        var traceBudget = cfg.funderTracesPerScan
        // These lookups are extras: when the APIs are slow, whatever is left waits for the next scan.
        val lookupsUntil = started + 3 * 60_000L
        for (dev in all.mapNotNull { it.dev }.distinct()) {
            var rec = records[dev] ?: CreatorRecord(dev, started)
            val mints = all.first { it.dev == dev }.audit?.devMints
            val inTime = clock() < lookupsUntil
            // Jupiter's counts settle 10+ coin wallets; only the in-between ones need their history read.
            if ((mints == null || mints in 2..10) && started - rec.pastCheckedAt > 3 * 3_600_000L && historyBudget > 0 && inTime) {
                historyBudget--
                attempt(errors, "pump.fun history") { pump.createdBy(dev, 20) }?.let { rec = rec.copy(past = it, pastCheckedAt = started) }
            }
            if (!rec.traced && (mints == null || mints <= 3) && traceBudget > 0 && inTime) {
                traceBudget--
                attempt(errors, "funder trace") { tracer.trace(dev, family) }?.let { r ->
                    rec = rec.copy(traced = true, funder = r.funder, funderLabel = r.label, hub = r.hub, busy = r.creatorBusy)
                }
            }
            records[dev] = rec.copy(checkedAt = started)
        }
        val lineages = HashMap<String, Lineage>()
        for (t in all) {
            val dev = t.dev
            val rec = dev?.let { records[it] }
            val funder = rec?.funder
            val fam = if (dev != null && funder != null) (family[funder] ?: FamilyNode(funder, rec.funderLabel, rec.hub)).othersThan(dev) else null
            lineages[t.mint] = Bloodline.classify(dev, t.audit?.devMints, t.audit?.devMigrations, rec?.past, t.mint, fam, rec?.funderLabel, started)
        }
        for (t in all) {
            val dev = t.dev ?: continue
            val rec = records[dev] ?: continue
            val f = rec.funder ?: continue
            if (rec.hub) {
                family[f] = (family[f] ?: FamilyNode(f)).copy(hub = true, label = rec.funderLabel)
                continue
            }
            val lin = lineages[t.mint]
            val ownRotten = lin?.cohort == Cohort.ROTTEN && lin.familyRotten < 2 && lin.familyCreators < 3
            family[f] = (family[f] ?: FamilyNode(f, rec.funderLabel)).withCreator(dev, ownRotten)
        }
        while (family.size > 5_000) family.remove(family.keys.first())

        // 5. Quick fake-token check for everything, then strategy screens. Each strategy with room to
        // buy gets its own deep-check slots for its best-looking candidates, so a busy hour of new
        // launches can't crowd out the strategy that buys older tokens, or the other way round.
        val reports = HashMap<String, Report>()
        for (t in all) reports[t.mint] = radar.assess(Evidence(t, lineages[t.mint], solUsd = solUsd), started)
        val strategies = cfg.strategies.filter { it.enabled }
        val wants = LinkedHashMap<String, MutableList<StrategyConfig>>()
        val tallies = LinkedHashMap<String, ScreenTally>()
        val trusted = learner.trusted()
        for (strat in strategies) {
            val universe = if (strat.universe == "new") fresh else trending.values.toList()
            val reasons = HashMap<String, Int>()
            val passed = ArrayList<Token>()
            for (t in universe) {
                val d = Entry.screen(strat, t, lineages[t.mint], reports[t.mint], started)
                when {
                    !d.ok -> reasons.merge(d.key, 1, Int::plus)
                    s.positions.any { it.mint == t.mint && it.strategy == strat.id } -> reasons.merge("already holding it", 1, Int::plus)
                    else -> passed += t
                }
            }
            val acc = s.accounts.first { it.strategy == strat.id }
            val open = s.positions.count { it.strategy == strat.id && it.mode == Mode.PAPER }
            val room = Risk.canOpen(strat, acc, equity(strat.id), open, started)
            tallies[strat.id] = ScreenTally(strat.id, strat.name, universe.size, passed.size, blocked = room.why.takeUnless { room.ok }, reasons = reasons)
            if (!room.ok) continue
            passed.sortedByDescending { t -> if (trusted) learner.predict(Features.of(t, lineages[t.mint], reports[t.mint], started)) else Entry.momentum(t) }
                .take(DEEP_SLOTS_PER_STRATEGY)
                .forEach { t -> wants.getOrPut(t.mint) { mutableListOf() } += strat }
        }

        // 6. Deep check: on-chain mint and curve, Shield, and a real round-trip quote.
        val candidates = wants.keys.toList()
        val deep = (candidates + fresh.map { it.mint }.filter { it !in wants }.take(cfg.deepChecksPerScan)).distinct()
        val mintInfo = attempt(errors, "RPC mints") { rpc.mints(deep) }.orEmpty()
        val curveKeys = deep.mapNotNull { byMint[it]?.bondingCurve }
        val curves = if (curveKeys.isEmpty()) emptyMap() else attempt(errors, "RPC curves") { rpc.curves(curveKeys) }.orEmpty()
        val ataKeys = deep.mapNotNull { byMint[it]?.bondingCurveAta }
        val ataBalances = if (ataKeys.isEmpty()) emptyMap() else attempt(errors, "RPC curve balances") { rpc.tokenAccountBalances(ataKeys) }.orEmpty()
        val shields = attempt(errors, "Jupiter Shield") { jup.shield(deep) }.orEmpty()
        val roundTrips = HashMap<String, RoundTrip>()
        val sol = solUsd
        for (m in candidates + deep.filter { it !in wants }.take(10)) {
            val strat = wants[m]?.firstOrNull()
            val sizeSol = if (strat != null && sol != null) {
                (Risk.sizeUsd(strat, equity(strat.id), s.accounts.first { it.strategy == strat.id }.cashUsd) / sol).coerceIn(0.02, 5.0)
            } else 0.1
            attempt(errors, "round trip") { roundTrip(m, sizeSol) }?.let { roundTrips[m] = it }
        }
        for (m in deep) {
            val t = byMint[m] ?: continue
            reports[m] = radar.assess(
                Evidence(t, lineages[m], mintInfo[m], t.bondingCurve?.let { curves[it] }, t.bondingCurveAta?.let { ataBalances[it] }, roundTrips[m], shields[m], solUsd),
                started,
            )
        }

        // 7. The experiment: follow every classified token for 24 hours.
        val already = s.tracked.mapTo(HashSet()) { it.mint }
        val rows = ArrayList<Tracked>()
        for (t in all) {
            if (t.mint in already || t.priceUsd == null) continue
            val lin = lineages[t.mint] ?: continue
            val rep = reports[t.mint] ?: continue
            val x = Features.of(t, lin, rep, started)
            rows += Tracked(
                mint = t.mint, symbol = t.symbol, population = if (t.mint in trending) "trending" else "new", t0 = started,
                ageMin = t.ageMin(started), start = Snap(started, t.priceUsd, t.mcapUsd, t.liquidityUsd, t.holders),
                cohort = lin.cohort, cohortReason = lin.reason, verdict = rep.verdict, flags = rep.flags.map { it.id }.distinct(),
                score = rep.score, features = x, predicted = learner.predict(x),
            )
        }
        _state.update { st ->
            val keep = (all.map { it.mint } + st.positions.map { it.mint } + st.latest).distinct().take(700).toSet()
            st.copy(
                tracked = st.tracked + rows,
                creators = records.filterValues { started - it.checkedAt < 12 * 3_600_000L },
                family = family,
                tokens = (st.tokens + byMint).filterKeys { it in keep },
                reports = (st.reports + reports).filterKeys { it in keep },
                lineages = (st.lineages + lineages).filterKeys { it in keep },
                latest = all.sortedByDescending { it.createdAt ?: 0 }.map { it.mint },
            )
        }

        // 8. Trade: each strategy takes its best candidates that passed everything.
        var opened = 0
        for (strat in strategies) {
            val tally = tallies[strat.id] ?: continue
            if (tally.blocked != null) continue
            val reasons = HashMap(tally.reasons)
            fun pass(why: String) = reasons.merge(why, 1, Int::plus).let { null }
            val mine = wants.filterValues { strat in it }.keys
            val picks = mine.mapNotNull { m ->
                val t = byMint[m] ?: return@mapNotNull null
                val rep = reports[m] ?: return@mapNotNull null
                if (!rep.deep) return@mapNotNull pass("full check didn't finish")
                val ok = Entry.confirm(strat, rep)
                if (!ok.ok) return@mapNotNull pass(ok.key)
                val p = rows.firstOrNull { it.mint == m }?.predicted ?: learner.predict(Features.of(t, lineages[m], rep, started))
                if (strat.useLearner && trusted) {
                    val bar = learner.topThreshold()
                    if (bar != null && p < bar) return@mapNotNull pass("below the learner's bar")
                }
                Triple(t, rep, if (trusted) p else Entry.momentum(t))
            }.sortedByDescending { it.third }
            var bought = 0
            for ((t, rep, _) in picks) {
                val acc = s.accounts.first { it.strategy == strat.id }
                val open = s.positions.count { it.strategy == strat.id && it.mode == Mode.PAPER }
                if (!Risk.canOpen(strat, acc, equity(strat.id), open, started).ok) break
                val lin = lineages[t.mint] ?: continue
                if (openPaper(strat, t, lin, rep, "auto", errors) != null) {
                    opened++
                    bought++
                }
                if (settings.live.enabled && settings.live.strategy == strat.id) openLive(strat, t, lin, rep, errors)
            }
            tallies[strat.id] = tally.copy(fullyChecked = mine.count { reports[it]?.deep == true }, passedFullCheck = picks.size, bought = bought, reasons = reasons)
        }

        val summary = ScanSummary(
            at = started,
            newClassified = rows.count { it.population == "new" },
            trending = rows.count { it.population == "trending" },
            rotten = rows.count { it.cohort == Cohort.ROTTEN },
            unknown = rows.count { it.cohort == Cohort.UNKNOWN },
            clean = rows.count { it.cohort == Cohort.CLEAN },
            fake = reports.values.count { it.verdict == Verdict.FAKE },
            danger = reports.values.count { it.verdict == Verdict.DANGER },
            deepChecked = deep.size,
            opened = opened,
            tookMs = clock() - started,
            errors = errors.distinct().take(12),
            trendingSeen = trending.size,
            screens = tallies.values.toList(),
        )
        _state.update { it.copy(lastScanAt = started, lastScan = summary, scans = it.scans + 1) }
        log(
            "Scan: ${summary.newClassified} launches + ${summary.trending} trending classified " +
                "(rotten ${summary.rotten}, unknown ${summary.unknown}, clean ${summary.clean}), ${summary.fake} fake, " +
                "${summary.opened} bought" + if (errors.isNotEmpty()) "; ${errors.size} source errors" else "",
        )
        return summary
    }

    /** Buys [sizeSol] of SOL's worth and sells it straight back, priced by Jupiter. Nothing is traded. */
    private suspend fun roundTrip(mint: String, sizeSol: Double): RoundTrip {
        val lamports = BigInteger.valueOf((sizeSol * 1e9).toLong())
        val buy = bestQuote(SOL_MINT, mint, lamports) ?: return RoundTrip(sizeSol, error = "No buy route on Jupiter")
        val sell = bestQuote(mint, SOL_MINT, buy.outAmount)
        if (sell != null) {
            val ret = (sell.outAmount.toDouble() / lamports.toDouble() - 1) * 100
            return RoundTrip(sizeSol, buy.route ?: "Jupiter", sell.route ?: "Jupiter", ret)
        }
        val partial = bestQuote(mint, SOL_MINT, buy.outAmount / BigInteger.TEN) != null
        return RoundTrip(sizeSol, buy.route ?: "Jupiter", null, null, "No route to sell it all back", partialSell = partial)
    }

    /** Ultra's price across all of Jupiter's routers, or the plain quote if Ultra has nothing. */
    private suspend fun bestQuote(input: String, output: String, amount: BigInteger): Quote? =
        runCatching { jup.order(input, output, amount) }.getOrNull() ?: runCatching { jup.quote(input, output, amount) }.getOrNull()

    // ── Opening positions ───────────────────────────────────────────────────────────────────────

    private suspend fun openPaper(strat: StrategyConfig, t: Token, lin: Lineage, rep: Report, why: String, errors: MutableList<String>, usdOverride: Double? = null): Position? {
        val now = clock()
        val acc = s.accounts.first { it.strategy == strat.id }
        val usd = usdOverride ?: Risk.sizeUsd(strat, equity(strat.id), acc.cashUsd)
        val sol = solUsd ?: return null
        if (usd <= 0 || usd > acc.cashUsd) return null
        val lamports = BigInteger.valueOf((usd / sol * 1e9).toLong())
        val q = bestQuote(SOL_MINT, t.mint, lamports) ?: run {
            errors += "no buy route for ${t.symbol}"
            return null
        }
        val haircut = 1 - settings.executionHaircutPct / 100
        val tokens = BigDecimal(q.outAmount).multiply(BigDecimal.valueOf(haircut)).toBigInteger()
        if (tokens.signum() <= 0) return null
        val feesSol = (q.rentLamports + maxOf(q.networkLamports, 10_000L)) / 1e9
        val costUsd = usd + feesSol * sol
        val pos = Position(
            id = UUID.randomUUID().toString(), strategy = strat.id, mode = Mode.PAPER, mint = t.mint, symbol = t.symbol,
            decimals = t.decimals ?: 6, openedAt = now, costUsd = costUsd, costSol = usd / sol + feesSol, tokensRaw = tokens.toString(),
            cohort = lin.cohort, verdict = rep.verdict, reason = why, stopPct = strat.stopLossPct,
            lastValueUsd = usd * haircut, lastCheckedAt = now, entryLiquidityUsd = t.liquidityUsd,
        )
        _state.update { st ->
            st.copy(
                positions = st.positions + pos,
                accounts = st.accounts.map { if (it.strategy == strat.id) it.copy(cashUsd = it.cashUsd - costUsd, tradesToday = it.tradesToday + 1) else it },
                tracked = st.tracked.map { if (it.mint == t.mint) it.copy(bought = true) else it },
                tokens = st.tokens + (t.mint to t),
                reports = st.reports + (t.mint to rep),
                lineages = st.lineages + (t.mint to lin),
            )
        }
        log("Paper buy (${strat.name}): ${t.symbol} for \$${"%.2f".format(costUsd)} · ${lin.cohort.name.lowercase()} · ${rep.verdict}")
        listener(Event.Opened(pos))
        return pos
    }

    private suspend fun openLive(strat: StrategyConfig, t: Token, lin: Lineage, rep: Report, errors: MutableList<String>, solOverride: Double? = null): Position? {
        val live = settings.live
        val signer = signer ?: return null
        val now = clock()
        rollDay(now)
        if (s.liveHalted != null) return null
        if (s.liveDayPnlSol <= -live.dailyLossLimitSol) {
            _state.update { it.copy(liveHalted = "Daily loss limit of ${live.dailyLossLimitSol} SOL reached") }
            alert("Live trading paused", "Today's live losses reached ${live.dailyLossLimitSol} SOL. It resumes tomorrow.")
            return null
        }
        if (s.positions.count { it.mode == Mode.LIVE } >= live.maxOpen && solOverride == null) return null
        val balance = try {
            rpc.balance(signer.address) / 1e9
        } catch (e: Exception) {
            errors += "wallet balance: ${e.message}"
            return null
        }
        val wanted = solOverride ?: live.maxSolPerTrade
        val sizeSol = minOf(wanted, LiveConfigLimits.hardMax, balance - live.reserveSol)
        if (sizeSol < 0.005) {
            log("Live buy skipped: wallet has ${"%.4f".format(balance)} SOL", "warn")
            return null
        }
        val lamports = BigInteger.valueOf((sizeSol * 1e9).toLong())
        val result = runCatching { swap(signer, SOL_MINT, t.mint, lamports) }
        val ex = result.getOrElse {
            alert("Live buy failed", "${t.symbol}: ${it.message}")
            return null
        }
        val sol = solUsd ?: 0.0
        val spent = ex.inAmount.toDouble() / 1e9 + ex.feesSol
        val pos = Position(
            id = UUID.randomUUID().toString(), strategy = strat.id, mode = Mode.LIVE, mint = t.mint, symbol = t.symbol,
            decimals = t.decimals ?: 6, openedAt = now, costUsd = spent * sol, costSol = spent, tokensRaw = ex.outAmount.toString(),
            cohort = lin.cohort, verdict = rep.verdict, reason = "live", stopPct = strat.stopLossPct,
            lastValueUsd = spent * sol, lastCheckedAt = now, buyTx = ex.signature, entryLiquidityUsd = t.liquidityUsd,
        )
        _state.update { it.copy(positions = it.positions + pos, tokens = it.tokens + (t.mint to t), reports = it.reports + (t.mint to rep), lineages = it.lineages + (t.mint to lin)) }
        log("LIVE buy: ${t.symbol} for ${"%.4f".format(spent)} SOL (tx ${ex.signature.take(12)}…)")
        listener(Event.Opened(pos))
        return pos
    }

    private object LiveConfigLimits {
        val hardMax = bloodline.model.LiveConfig.HARD_MAX_SOL_PER_TRADE
    }

    data class Swapped(val signature: String, val inAmount: BigInteger, val outAmount: BigInteger, val feesSol: Double)

    /** A real swap through Jupiter Ultra, signed by the wallet on this device. */
    suspend fun swap(signer: Signer, input: String, output: String, amount: BigInteger): Swapped {
        val order = jup.order(input, output, amount, taker = signer.address) ?: error("no route on Jupiter")
        val txB64 = order.transaction ?: error("Jupiter sent no transaction")
        val requestId = order.requestId ?: error("Jupiter sent no request id")
        check(order.inputMint == null || order.inputMint == input) { "Jupiter's order is for a different input token" }
        check(order.outputMint == null || order.outputMint == output) { "Jupiter's order is for a different output token" }
        check(order.inAmount == amount) { "Jupiter's order is for a different amount" }
        val signed = Tx.signSingle(Base64.getDecoder().decode(txB64), signer)
        val res = jup.execute(Base64.getEncoder().encodeToString(signed), requestId)
        if (!res.ok) error(res.error ?: "swap failed")
        return Swapped(
            signature = res.signature ?: Tx.signatureOf(signed),
            inAmount = res.inAmount ?: amount,
            outAmount = res.outAmount ?: order.outAmount,
            feesSol = (order.rentLamports + order.networkLamports) / 1e9,
        )
    }

    // ── Checking positions and the experiment ────────────────────────────────────────────────────

    suspend fun check() = lock.withLock {
        setActivity("Checking positions")
        try {
            doCheck()
        } finally {
            setActivity(null)
            save()
        }
    }

    private suspend fun doCheck() {
        val now = clock()
        val errors = ArrayList<String>()
        refreshSol()
        rollDay(now)
        val open = s.positions
        val freshData = if (open.isEmpty()) emptyMap() else attempt(errors, "Jupiter tokens") { jup.tokens(open.map { it.mint }) }.orEmpty()
        val sol = solUsd
        for (p in open) {
            if (sol == null) break
            val strat = strategy(p.strategy)
            val tokens = p.tokensRaw.toBigInteger()
            val q = bestQuote(p.mint, SOL_MINT, tokens)
            val strikes = if (q == null) p.noRouteStrikes + 1 else 0
            val haircut = if (p.mode == Mode.PAPER) 1 - settings.executionHaircutPct / 100 else 1.0
            val value = when {
                q != null -> q.outAmount.toDouble() / 1e9 * sol * haircut
                strikes >= 3 -> 0.0
                else -> p.lastValueUsd
            }
            val pnl = ((p.realizedUsd + value) / p.costUsd - 1) * 100
            val peak = maxOf(p.peakPct, pnl)
            val updated = p.copy(lastPct = pnl, peakPct = peak, lastValueUsd = value, lastCheckedAt = now, noRouteStrikes = strikes, stopPct = Exits.stopFor(strat, p, peak))
            val rug = rugAlarm(updated, freshData[p.mint], strikes)
            val call = Exits.decide(strat, updated, pnl, peak, now, rug)
            replacePosition(updated)
            if (call != null) sell(updated, call, q, value, errors)
        }
        track(now, errors)
        _state.update { st ->
            val points = st.accounts.associate { a ->
                val list = (st.equity[a.strategy].orEmpty() + EquityPoint(now, equity(a.strategy, st)))
                a.strategy to if (list.size > 1_500) list.filterIndexed { i, _ -> i % 2 == 0 || i > list.size - 300 } else list
            }
            st.copy(lastCheckAt = now, equity = points)
        }
        if (errors.isNotEmpty()) log("Check: ${errors.distinct().take(3).joinToString("; ")}", "warn")
    }

    private fun replacePosition(p: Position) {
        _state.update { st -> st.copy(positions = st.positions.map { if (it.id == p.id) p else it }) }
    }

    private fun rugAlarm(p: Position, now: Token?, strikes: Int): String? {
        if (strikes >= 3) return "no buyers on Jupiter for 3 checks"
        if (now == null) return null
        val entryLiq = p.entryLiquidityUsd
        val liq = now.liquidityUsd
        if (entryLiq != null && liq != null && entryLiq > 1_000 && liq < entryLiq * 0.15) return "liquidity fell from \$${entryLiq.toInt()} to \$${liq.toInt()}"
        if (now.audit?.freezeAuthorityDisabled == false && !now.verified) return "freeze authority is on"
        if (now.audit?.mintAuthorityDisabled == false && !now.verified) return "mint authority is on"
        return null
    }

    private suspend fun sell(p: Position, call: ExitCall, quote: Quote?, valueUsd: Double, errors: MutableList<String>) {
        val now = clock()
        val sol = solUsd ?: return
        val fraction = call.fraction.coerceIn(0.0, 1.0)
        val tokens = p.tokensRaw.toBigInteger()
        val sellTokens = if (fraction >= 0.999) tokens else BigDecimal(tokens).multiply(BigDecimal.valueOf(fraction)).toBigInteger()
        var proceedsUsd: Double
        var proceedsSol: Double
        var tx: String? = null
        var reason = call.reason
        if (p.mode == Mode.PAPER) {
            val partialQuote = if (fraction < 0.999) bestQuote(p.mint, SOL_MINT, sellTokens) else quote
            proceedsSol = when {
                partialQuote != null -> partialQuote.outAmount.toDouble() / 1e9 * (1 - settings.executionHaircutPct / 100)
                else -> valueUsd * fraction / sol
            }
            proceedsUsd = proceedsSol * sol
        } else {
            val signer = signer ?: run {
                errors += "live position ${p.symbol} but no wallet"
                return
            }
            val held = runCatching { rpc.tokenBalance(signer.address, p.mint) }.getOrNull() ?: tokens
            val amount = if (fraction >= 0.999) held else BigDecimal(held).multiply(BigDecimal.valueOf(fraction)).toBigInteger()
            if (amount.signum() <= 0) {
                proceedsSol = 0.0
                proceedsUsd = 0.0
            } else {
                val res = runCatching { swap(signer, p.mint, SOL_MINT, amount) }
                val ex = res.getOrElse {
                    val fails = p.sellFailures + 1
                    replacePosition(p.copy(sellFailures = fails))
                    if (fails == 1 || fails % 5 == 0) alert("Live sell failed", "${p.symbol}: ${it.message} (will retry)")
                    if (fails < 10) return
                    // Ten failed sells: stop pretending it has value. The tokens stay in the wallet.
                    reason = "${call.reason}; selling failed 10 times, so it's written off (the tokens are still in the wallet)"
                    null
                }
                proceedsSol = ((ex?.outAmount?.toDouble() ?: 0.0) / 1e9 - (ex?.feesSol ?: 0.0)).coerceAtLeast(0.0)
                proceedsUsd = proceedsSol * sol
                tx = ex?.signature
            }
        }
        if (fraction < 0.999) {
            val rest = p.copy(
                tokensRaw = (tokens - sellTokens).max(BigInteger.ZERO).toString(),
                realizedUsd = p.realizedUsd + proceedsUsd,
                realizedSol = p.realizedSol + proceedsSol,
                tookProfit = true,
                lastValueUsd = (p.lastValueUsd - proceedsUsd).coerceAtLeast(0.0),
            )
            _state.update { st ->
                st.copy(
                    positions = st.positions.map { if (it.id == p.id) rest else it },
                    accounts = if (p.mode == Mode.PAPER) st.accounts.map { if (it.strategy == p.strategy) it.copy(cashUsd = it.cashUsd + proceedsUsd) else it } else st.accounts,
                )
            }
            log("${if (p.mode == Mode.LIVE) "LIVE" else "Paper"} partial sell: ${p.symbol} · $reason")
            return
        }
        val totalUsd = p.realizedUsd + proceedsUsd
        val totalSol = p.realizedSol + proceedsSol
        val trade = Trade(
            id = p.id, strategy = p.strategy, mode = p.mode, mint = p.mint, symbol = p.symbol, openedAt = p.openedAt, closedAt = now,
            costUsd = p.costUsd, proceedsUsd = totalUsd, pnlUsd = totalUsd - p.costUsd, pnlPct = (totalUsd / p.costUsd - 1) * 100,
            exitReason = reason, cohort = p.cohort, verdict = p.verdict, peakPct = p.peakPct, costSol = p.costSol,
            proceedsSol = totalSol, sellTx = tx,
        )
        val strat = strategy(p.strategy)
        _state.update { st ->
            st.copy(
                positions = st.positions.filter { it.id != p.id },
                trades = (st.trades + trade).takeLast(3_000),
                accounts = if (p.mode == Mode.PAPER) st.accounts.map { a ->
                    if (a.strategy != p.strategy) a else {
                        val losses = if (trade.pnlUsd < 0) a.consecutiveLosses + 1 else 0
                        a.copy(
                            cashUsd = a.cashUsd + proceedsUsd,
                            consecutiveLosses = if (losses >= strat.pauseAfterLosses) 0 else losses,
                            haltedUntil = if (losses >= strat.pauseAfterLosses) now + (strat.pauseMin * 60_000).toLong() else a.haltedUntil,
                        )
                    }
                } else st.accounts,
                liveDayPnlSol = if (p.mode == Mode.LIVE) st.liveDayPnlSol + (totalSol - p.costSol) else st.liveDayPnlSol,
            )
        }
        log("${if (p.mode == Mode.LIVE) "LIVE" else "Paper"} sell: ${p.symbol} ${"%+.1f".format(trade.pnlPct)}% (\$${"%+.2f".format(trade.pnlUsd)}) · $reason")
        listener(Event.Closed(trade))
    }

    /** Takes due checkpoint snapshots (15m, 1h, 4h, 24h) and retires tokens whose follow-up is over. */
    private suspend fun track(now: Long, errors: MutableList<String>) {
        val due = s.tracked.filter { dueKey(it, now) != null }.take(400)
        if (due.isNotEmpty()) {
            val mints = due.map { it.mint }
            // If Jupiter is down, take nothing this time: the windows are wide enough to retry.
            val jupData = attempt(errors, "Jupiter tokens (tracking)") { jup.tokens(mints) }
            if (jupData != null) {
                val data = HashMap(jupData)
                val missing = mints.filter { data[it]?.priceUsd == null }
                if (missing.isNotEmpty()) attempt(errors, "DexScreener") { dex.tokens(missing.take(90)) }?.forEach { (m, t) -> data[m] = t.mergedWith(data[m]) }
                val snaps = HashMap<String, Pair<String, Snap>>()
                val labeled = HashSet<String>()
                for (r in due) {
                    val key = dueKey(r, now) ?: continue
                    val t = data[r.mint]
                    val snap = Snap(now, t?.priceUsd, t?.mcapUsd, t?.liquidityUsd, t?.holders)
                    snaps[r.mint] = key to snap
                    if (key == "1h" && !r.labeled) {
                        r.copy(checks = r.checks + (key to snap)).ret("1h")?.let { ret ->
                            learner.learn(r.features, ret >= 0.2, r.predicted)
                            labeled += r.mint
                        }
                    }
                }
                _state.update { st ->
                    st.copy(tracked = st.tracked.map { r ->
                        val (key, snap) = snaps[r.mint] ?: return@map r
                        if (r.checks.containsKey(key)) r
                        else r.copy(checks = r.checks + (key to snap), labeled = r.labeled || r.mint in labeled, done = r.done || key == "24h")
                    })
                }
            }
        }
        // Mark checkpoints whose window was missed (phone asleep) and retire finished rows.
        val current = s.tracked
        val finished = ArrayList<Tracked>()
        val finishedMints = HashSet<String>()
        val patched = HashMap<String, Tracked>()
        for (r0 in current) {
            var r = r0
            for ((key, mins) in Horizons.ALL) {
                if (!r.checks.containsKey(key) && now > r.t0 + windowEnd(mins)) r = r.copy(checks = r.checks + (key to Snap(now)))
            }
            if (r.done || r.checks.size >= Horizons.ALL.size || now - r.t0 > 26 * 3_600_000L) {
                finished += r.copy(done = true)
                finishedMints += r.mint
            } else if (r !== r0) {
                patched[r.mint] = r
            }
        }
        if (finished.isEmpty() && patched.isEmpty()) return
        _state.update { st ->
            st.copy(
                tracked = st.tracked.filter { it.mint !in finishedMints }.map { patched[it.mint] ?: it },
                doneCount = st.doneCount + finished.size,
            )
        }
        if (finished.isNotEmpty()) {
            store.appendDone(finished)
            synchronized(done) {
                finished.forEach { done.addLast(it.copy(features = emptyList())) }
                while (done.size > KEEP_DONE) done.removeFirst()
            }
        }
    }

    private fun windowEnd(mins: Long): Long = (mins + maxOf(15L, mins / 8)) * 60_000L

    /** The checkpoint that's due now, if any: inside its window and not yet taken. */
    private fun dueKey(r: Tracked, now: Long): String? {
        for ((key, mins) in Horizons.ALL) {
            if (r.checks.containsKey(key)) continue
            val start = r.t0 + mins * 60_000L
            if (now < start) return null
            if (now <= r.t0 + windowEnd(mins)) return key
        }
        return null
    }

    // ── Scorecard ────────────────────────────────────────────────────────────────────────────────

    fun experimentRows(): List<Tracked> = synchronized(done) { done.toList() } + s.tracked

    fun scorecard(now: Long = clock()): Scorecard = Scorecards.build(
        rows = experimentRows(), trades = s.trades, positions = s.positions, accounts = s.accounts.filter { it.strategy != Defaults.manual.id },
        equity = s.equity, settings = settings, model = ModelStats(learner.labeled, learner.auc(), learner.baseRate, learner.evaluated),
        since = maxOf(s.startedAt, synchronized(done) { done.firstOrNull()?.t0 } ?: 0L), now = now, zone = zone,
    )

    /** The daily scorecard, once a day after the chosen hour (and only once there are 6 hours of data). */
    suspend fun maybeScorecard(force: Boolean = false): Scorecard? {
        val now = clock()
        val local = Instant.ofEpochMilli(now).atZone(zone)
        val day = local.toLocalDate().toString()
        if (!force && (local.hour < settings.scorecardHour || s.lastScorecardDay == day || now - s.startedAt < 6 * 3_600_000L)) return null
        val card = scorecard(now)
        _state.update { st ->
            st.copy(scorecards = (st.scorecards.filter { it.day != day } + card).takeLast(90), lastScorecardDay = if (force) st.lastScorecardDay else day)
        }
        save()
        if (!force) listener(Event.ScorecardReady(card))
        return card
    }

    // ── Things you do from the app ───────────────────────────────────────────────────────────────

    /**
     * The token in [text]: a mint address, or a pool's address or DexScreener link (resolved to the
     * token it trades). Null when there's no token there.
     */
    suspend fun resolveMint(text: String): String? {
        val candidates = Regex("[1-9A-HJ-NP-Za-km-z]{32,44}").findAll(text).map { it.value }.distinct().toList()
        for (c in candidates) {
            if (Base58.isAddress(c)) {
                val onChain = runCatching { rpc.mints(listOf(c))[c] }
                if (onChain.getOrNull() != null) return c
                // RPC down or rate-limited: Jupiter knowing the token is good enough.
                if (onChain.isFailure && runCatching { jup.tokens(listOf(c))[c] }.getOrNull() != null) return c
            }
            runCatching { dex.tokenOfPool(c) }.getOrNull()?.let { return it }
        }
        return null
    }

    /** A full check of any token: every source, on-chain data, bloodline and a round-trip quote. */
    suspend fun inspect(input: String): Inspection {
        val mint = resolveMint(input) ?: throw IllegalArgumentException(
            "No token found at that address. A wallet's or a pool's address isn't a token: copy the token's own address (its \"mint\" or \"CA\").",
        )
        val now = clock()
        val errors = ArrayList<String>()
        refreshSol()
        if (radar.index.size < 100) refreshVerified(errors)
        var t = attempt(errors, "Jupiter") { jup.tokens(listOf(mint))[mint] } ?: Token(mint)
        if (t.priceUsd == null) attempt(errors, "DexScreener") { dex.tokens(listOf(mint))[mint] }?.let { t = t.mergedWith(it) }
        val mi = attempt(errors, "RPC mint") { rpc.mints(listOf(mint))[mint] }
        if (mi != null) t = t.copy(decimals = t.decimals ?: mi.decimals, tokenProgram = t.tokenProgram ?: mi.program)
        val curveAddr = t.bondingCurve ?: if (t.launchpad == "pump.fun" || mint.endsWith("pump")) Pda.pumpCurve(mint) else null
        val curve = curveAddr?.let { c -> attempt(errors, "RPC curve") { rpc.curves(listOf(c))[c] } }
        var ataBal: BigInteger? = null
        if (curve != null && curveAddr != null) {
            val ata = t.bondingCurveAta ?: Pda.ata(curveAddr, mint, mi?.program ?: TOKEN_2022_PROGRAM)
            t = t.copy(bondingCurve = curveAddr, bondingCurveAta = ata, pumpComplete = curve.complete, dev = t.dev ?: curve.creator, launchpad = t.launchpad ?: "pump.fun")
            ataBal = attempt(errors, "RPC curve balance") { rpc.tokenAccountBalances(listOf(ata))[ata] }
        }
        val past = t.dev?.let { d -> attempt(errors, "pump.fun history") { pump.createdBy(d, 50) } }
        val rec = t.dev?.let { d ->
            s.creators[d]?.takeIf { it.traced } ?: attempt(errors, "funder trace") { tracer.trace(d, s.family) }?.let {
                CreatorRecord(d, now, traced = true, funder = it.funder, funderLabel = it.label, hub = it.hub, busy = it.creatorBusy)
            }
        }
        val fam = rec?.funder?.let { f -> (s.family[f] ?: FamilyNode(f, rec.funderLabel, rec.hub)).othersThan(t.dev!!) }
        val lineage = Bloodline.classify(t.dev, t.audit?.devMints, t.audit?.devMigrations, past, mint, fam, rec?.funderLabel, now)
        val rt = attempt(errors, "round trip") { roundTrip(mint, 0.1) }
        val shield = attempt(errors, "Jupiter Shield") { jup.shield(listOf(mint))[mint] }
        val report = radar.assess(Evidence(t, lineage, mi, curve, ataBal, rt, shield, solUsd), now)
        _state.update { st ->
            st.copy(tokens = st.tokens + (mint to t), reports = st.reports + (mint to report), lineages = st.lineages + (mint to lineage))
        }
        if (errors.isNotEmpty()) log("Check ${t.symbol}: ${errors.distinct().joinToString("; ")}", "warn")
        return Inspection(t, lineage, report, past)
    }

    /** Opens a trade by hand: paper from the manual account, or live from the wallet. */
    suspend fun manualBuy(mint: String, amount: Double, live: Boolean): Position = lock.withLock {
        val insp = inspect(mint)
        val errors = ArrayList<String>()
        val p = if (live) {
            check(signer != null) { "Set up the wallet first." }
            check(amount in 0.001..bloodline.model.LiveConfig.HARD_MAX_SOL_PER_TRADE) { "Live trades are capped at ${bloodline.model.LiveConfig.HARD_MAX_SOL_PER_TRADE} SOL." }
            openLive(Defaults.manual, insp.token, insp.lineage, insp.report, errors, solOverride = amount)
        } else {
            openPaper(Defaults.manual, insp.token, insp.lineage, insp.report, "manual", errors, usdOverride = amount)
        }
        save()
        p ?: error(errors.firstOrNull() ?: "Couldn't open the trade (no route, or not enough paper cash).")
    }

    /** Sells a position now, whatever its rules say. */
    suspend fun close(positionId: String, reason: String = "Closed by you") = lock.withLock {
        val p = s.positions.firstOrNull { it.id == positionId } ?: return@withLock
        refreshSol()
        val q = bestQuote(p.mint, SOL_MINT, p.tokensRaw.toBigInteger())
        val sol = solUsd ?: 0.0
        val value = q?.let { it.outAmount.toDouble() / 1e9 * sol } ?: 0.0
        sell(p, ExitCall(1.0, reason), q, value, ArrayList())
        save()
    }

    suspend fun closeAll(mode: Mode?) {
        for (p in s.positions.filter { mode == null || it.mode == mode }) close(p.id, "Sold everything (your call)")
    }

    /** Sends SOL out of the live wallet. */
    suspend fun withdraw(to: String, sol: Double): String {
        val signer = signer ?: error("No wallet set up.")
        require(Base58.isAddress(to)) { "That isn't a Solana address." }
        val lamports = (sol * 1e9).toLong()
        val balance = rpc.balance(signer.address)
        require(lamports + 5_000 <= balance) { "The wallet has ${balance / 1e9} SOL." }
        val tx = Tx.transfer(signer, to, lamports, rpc.latestBlockhash())
        val sig = rpc.send(Base64.getEncoder().encodeToString(tx))
        log("Sent ${"%.4f".format(sol)} SOL to ${to.take(4)}…${to.takeLast(4)} (tx ${sig.take(12)}…)")
        return sig
    }

    /** Starts the paper accounts over. The experiment's data is kept. */
    fun resetPaper() {
        val start = settings.paperStartUsd
        _state.update { st ->
            st.copy(
                accounts = st.accounts.map { Account(it.strategy, start, start) },
                positions = st.positions.filter { it.mode == Mode.LIVE },
                trades = st.trades.filter { it.mode == Mode.LIVE },
                equity = emptyMap(),
            )
        }
        log("Paper accounts reset to \$${start.toInt()} each")
        save()
    }

    /** Forgets the experiment (scorecards, followed tokens and the learner) and starts it again. */
    fun resetExperiment() {
        synchronized(done) { done.clear() }
        store.clearDone()
        learner = Learner(bloodline.model.LearnerState())
        _state.update { it.copy(tracked = emptyList(), scorecards = emptyList(), doneCount = 0, startedAt = clock(), lastScorecardDay = "") }
        log("Experiment restarted")
        save()
    }

    fun learnerStats() = ModelStats(learner.labeled, learner.auc(), learner.baseRate, learner.evaluated)

    companion object {
        /** About a week of finished rows at ~2,700 a day. */
        const val KEEP_DONE = 20_000

        /** How many of its best-looking candidates each strategy gets fully checked per scan. */
        const val DEEP_SLOTS_PER_STRATEGY = 8
    }
}
