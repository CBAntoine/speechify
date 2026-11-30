package bloodline.cli

import bloodline.engine.Engine
import bloodline.engine.Event
import bloodline.engine.FileStore
import bloodline.model.Mode
import bloodline.sources.Rpc
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

/**
 * The same bot from a terminal, for a computer or a server:
 *   run [--minutes N] [--scan-every M] [--check-every M]   keep it going (Ctrl-C to stop)
 *   scan | tick | scorecard | status | check <mint> | csv <file>
 * Options: --dir <folder> (default ./bloodline-data), --rpc <url> or HELIUS_API_KEY in the environment.
 */
fun main(args: Array<String>) = runBlocking {
    val opts = HashMap<String, String>()
    val words = ArrayList<String>()
    var i = 0
    while (i < args.size) {
        val a = args[i]
        if (a.startsWith("--") && i + 1 < args.size) {
            opts[a.removePrefix("--")] = args[i + 1]
            i += 2
        } else {
            words += a
            i++
        }
    }
    val dir = File(opts["dir"] ?: "bloodline-data")
    val store = FileStore(dir)
    val rpc = opts["rpc"] ?: System.getenv("HELIUS_API_KEY")?.takeIf { it.isNotBlank() }?.let(Rpc::heliusUrl) ?: Rpc.DEFAULT_URL
    val engine = Engine(store, rpcUrl = rpc, zone = opts["zone"]?.let(ZoneId::of) ?: ZoneId.systemDefault())
    engine.listener = { e ->
        when (e) {
            is Event.Opened -> println("  ▲ ${if (e.position.mode == Mode.LIVE) "LIVE" else "paper"} buy ${e.position.symbol} \$${"%.2f".format(e.position.costUsd)} (${e.position.strategy}, ${e.position.cohort.name.lowercase()})")
            is Event.Closed -> println("  ▼ sell ${e.trade.symbol} ${"%+.1f".format(e.trade.pnlPct)}% (\$${"%+.2f".format(e.trade.pnlUsd)}) · ${e.trade.exitReason}")
            is Event.ScorecardReady -> println("\n" + e.card.text + "\n")
            is Event.Alert -> println("  ! ${e.title}: ${e.text}")
        }
    }
    opts["scan-every"]?.toIntOrNull()?.let { v -> engine.updateSettings { it.copy(scanEveryMin = v) } }
    opts["check-every"]?.toIntOrNull()?.let { v -> engine.updateSettings { it.copy(checkEveryMin = v) } }
    opts["new-per-scan"]?.toIntOrNull()?.let { v -> engine.updateSettings { it.copy(newPerScan = v) } }

    when (words.firstOrNull() ?: "status") {
        "scan" -> {
            val s = engine.scan()
            println("Scan took ${s.tookMs / 1000}s: ${s.newClassified} launches + ${s.trending} trending · rotten ${s.rotten} · unknown ${s.unknown} · clean ${s.clean} · fake ${s.fake} · danger ${s.danger} · deep-checked ${s.deepChecked} · bought ${s.opened}")
            println("Older tokens looked at: ${s.trendingSeen}")
            for (t in s.screens) {
                println("  ${t.name}: ${t.summary()}")
                t.reasonsLine(6)?.let { println("    $it") }
            }
            s.errors.forEach { println("  source error: $it") }
            for ((host, h) in engine.net.hostStats().entries.sortedByDescending { it.value.millis.get() }) {
                println("  $host: ${h.requests.get()} requests, ${h.failures.get()} failed, ${h.millis.get() / 1000}s waiting on answers")
            }
            printStatus(engine)
        }
        "tick" -> {
            engine.tick()
            printStatus(engine)
        }
        "run" -> {
            val minutes = opts["minutes"]?.toLongOrNull()
            val until = minutes?.let { System.currentTimeMillis() + it * 60_000 }
            println("Running${minutes?.let { " for $it minutes" } ?: ""}: scan every ${engine.state.value.settings.scanEveryMin} min, positions every ${engine.state.value.settings.checkEveryMin} min. State in ${dir.absolutePath}")
            while (until == null || System.currentTimeMillis() < until) {
                runCatching { engine.tick() }.onFailure { println("  tick failed: ${it.message}") }
                printStatus(engine, brief = true)
                val wait = (engine.nextDueAt() - System.currentTimeMillis()).coerceIn(15_000, 120_000)
                delay(if (until != null) minOf(wait, until - System.currentTimeMillis()).coerceAtLeast(1_000) else wait)
            }
            printStatus(engine)
        }
        "scorecard" -> println(engine.scorecard().text)
        "check" -> {
            val mint = words.getOrNull(1) ?: error("check <mint>")
            val r = engine.inspect(mint)
            println("${r.token.symbol} · ${r.token.name} · ${r.report.verdict} (risk ${r.report.score}/100)")
            println("Bloodline: ${r.lineage.cohort} · ${r.lineage.reason}")
            r.report.roundTrip?.let { println("Round trip ${it.sizeSol} SOL: ${it.returnPct?.let { p -> "%+.1f%%".format(p) } ?: it.error} (buy via ${it.buyRoute ?: "no route"}, sell via ${it.sellRoute ?: "no route"})") }
            r.report.backing?.let { println("Curve: real ${"%.3f".format(it.realSol)} SOL, virtual ${"%.1f".format(it.virtualSol)} SOL, coverage ${"%.1f".format(it.coverage * 100)}%, standard=${it.standardCurve}") }
            r.report.flags.forEach { println("  [${it.severity}] ${it.title}${if (it.detail.isNotBlank()) " — ${it.detail}" else ""}") }
        }
        "csv" -> {
            val out = File(words.getOrNull(1) ?: "experiment.csv")
            val n = store.exportCsv(engine.state.value.tracked, out)
            println("Wrote $n rows to ${out.absolutePath}")
        }
        else -> printStatus(engine)
    }
}

private fun printStatus(engine: Engine, brief: Boolean = false) {
    val st = engine.state.value
    val t = Instant.now().atZone(ZoneId.systemDefault()).toLocalTime().withNano(0)
    val accounts = st.accounts.filter { it.strategy != "manual" }.joinToString(" · ") { a ->
        val eq = engine.equity(a.strategy)
        "${a.strategy} \$${"%.2f".format(Locale.US, eq)} (${"%+.1f".format(Locale.US, (eq / a.startUsd - 1) * 100)}%)"
    }
    println("[$t] $accounts · open ${st.positions.size} · closed ${st.trades.size} · following ${st.tracked.size} tokens, ${st.doneCount} finished")
    if (brief) return
    for (p in st.positions) {
        println("  open ${p.symbol} (${p.strategy}) ${"%+.1f".format(p.lastPct)}% · peak ${"%+.1f".format(p.peakPct)}% · stop -${p.stopPct.toInt()}% · ${p.cohort.name.lowercase()}")
    }
    for (tr in st.trades.takeLast(8)) {
        println("  closed ${tr.symbol} (${tr.strategy}) ${"%+.1f".format(tr.pnlPct)}% · ${tr.exitReason}")
    }
}
