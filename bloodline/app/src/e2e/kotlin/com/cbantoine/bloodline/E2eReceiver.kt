package com.cbantoine.bloodline

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.launch

/**
 * Test hook for the emulator run in CI (adb only: it needs the DUMP permission). Each action runs on
 * the bot's own scope and logs one line tagged BloodlineE2E that the test script waits for.
 *   adb shell am broadcast -n com.cbantoine.bloodline/.E2eReceiver -a scan
 *   ... -a check --es mint <address>  |  -a start  |  -a tick  |  -a scorecard
 */
class E2eReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val bot = BloodlineApp.bot
        val action = intent.action ?: return
        bot.scope.launch {
            val line = runCatching {
                when (action) {
                    "scan" -> {
                        bot.engine.updateSettings { it.copy(newPerScan = 50, deepChecksPerScan = 15, funderTracesPerScan = 5, historyLookupsPerScan = 10) }
                        val s = bot.engine.scan()
                        "scan ok classified=${s.newClassified + s.trending} rotten=${s.rotten} unknown=${s.unknown} clean=${s.clean} fake=${s.fake} opened=${s.opened} errors=${s.errors.size}" +
                            s.screens.joinToString("") { t -> " ${t.strategy}=${t.passedScreen}/${t.considered}fit,${t.fullyChecked}checked,${t.bought}bought" }
                    }
                    "check" -> {
                        val r = bot.engine.inspect(intent.getStringExtra("mint") ?: error("no mint"))
                        "check ok symbol=${r.token.symbol} verdict=${r.report.verdict} cohort=${r.lineage.cohort} flags=${r.report.flags.joinToString(",") { it.id }}"
                    }
                    "tick" -> {
                        bot.engine.check()
                        "tick ok positions=${bot.engine.state.value.positions.size}"
                    }
                    "start" -> {
                        bot.start()
                        "start ok"
                    }
                    "scorecard" -> {
                        val c = bot.engine.maybeScorecard(force = true)
                        "scorecard ok ${c?.headline}"
                    }
                    else -> "unknown action $action"
                }
            }.getOrElse { "$action failed: ${it.javaClass.simpleName}: ${it.message}" }
            Log.i("BloodlineE2E", line)
        }
    }
}
