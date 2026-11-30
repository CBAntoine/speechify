package com.cbantoine.bloodline.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import bloodline.engine.EngineState
import bloodline.model.Defaults
import bloodline.model.Mode
import com.cbantoine.bloodline.BloodlineApp
import com.cbantoine.bloodline.bot.Alarms
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val HM = DateTimeFormatter.ofPattern("HH:mm")

@Composable
fun HomeScreen(st: EngineState, openToken: (String) -> Unit, goTab: (String) -> Unit) {
    val bot = BloodlineApp.bot
    val on by bot.on.collectAsStateWithLifecycle()
    val activity by bot.engine.activity.collectAsStateWithLifecycle()
    var tick by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            tick++
        }
    }
    LazyColumn(contentPadding = ScreenPadding) {
        item { Setup() }
        item {
            Section {
                Text("Bloodline", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Hint("Scans new Solana launches every ${st.settings.scanEveryMin} min, sorts them by their creator's bloodline, catches fakes, and paper-trades the rest. Positions are checked every ${st.settings.checkEveryMin} min.")
                val status = when {
                    activity != null -> "$activity…"
                    on -> "Running · last scan ${Fmt.ago(st.lastScanAt)}" + if (st.lastScanAt > 0) " · next ${at(st.lastScanAt + st.settings.scanEveryMin * 60_000L)}" else ""
                    else -> "Stopped"
                }
                Text(status, style = MaterialTheme.typography.bodyLarge, color = if (on) Palette.up else MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (on) OutlinedButton(onClick = { bot.stop() }) { Text("Stop bot") } else Button(onClick = { bot.start() }) { Text("Start bot") }
                    OutlinedButton(onClick = { bot.scanNow() }, enabled = activity == null) { Text("Scan now") }
                    OutlinedButton(onClick = { bot.checkNow() }, enabled = activity == null) { Text("Check") }
                }
            }
        }
        item {
            Section("Paper accounts") {
                Hint("Fake money, real Jupiter prices: every buy and sell is priced by a live quote, minus a 1% allowance for slippage.")
                for (cfg in st.settings.strategies + Defaults.manual) {
                    val acc = st.accounts.firstOrNull { it.strategy == cfg.id } ?: continue
                    val open = st.positions.count { it.strategy == cfg.id && it.mode == Mode.PAPER }
                    val trades = st.trades.count { it.strategy == cfg.id && it.mode == Mode.PAPER }
                    if (cfg.id == Defaults.manual.id && open == 0 && trades == 0) continue
                    val eq = bot.engine.equity(cfg.id, st)
                    val pnl = (eq / acc.startUsd - 1) * 100
                    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(cfg.name + if (!cfg.enabled && cfg.id != Defaults.manual.id) " (off)" else "", modifier = Modifier.weight(1f), fontWeight = FontWeight.Medium)
                            Text("${Fmt.usd(eq)}  ", fontWeight = FontWeight.SemiBold)
                            Text(Fmt.signedPct(pnl), color = Palette.pnl(pnl), fontWeight = FontWeight.SemiBold)
                        }
                        Hint("$open open · $trades closed · started at ${Fmt.usd(acc.startUsd)}" + if (acc.haltedUntil > System.currentTimeMillis()) " · paused after losses until ${at(acc.haltedUntil)}" else "")
                    }
                }
            }
        }
        item { LiveSummary(st) }
        st.lastScan?.let { s ->
            item {
                Section("Last scan · ${Fmt.ago(s.at)}") {
                    KeyValue("New launches classified", "${s.newClassified}")
                    KeyValue("Older tokens with activity", "${maxOf(s.trendingSeen, s.trending)}")
                    KeyValue("Rotten · unknown · clean", "${s.rotten} · ${s.unknown} · ${s.clean}")
                    KeyValue("Fake tokens caught", "${s.fake}", Palette.verdict(bloodline.model.Verdict.FAKE))
                    KeyValue("Bought", "${s.opened}")
                    for (t in s.screens) {
                        Text(t.name, fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 6.dp))
                        Hint(t.summary())
                        t.reasonsLine()?.let { Hint(it) }
                    }
                    if (s.errors.isNotEmpty()) Hint("Sources that didn't answer: " + s.errors.joinToString("; ") { it.substringBefore(":") })
                    TextButton(onClick = { goTab("tokens") }) { Text("See the tokens") }
                }
            }
        }
        st.scorecards.lastOrNull()?.let { card ->
            item {
                Section("Latest scorecard · ${card.day}", Modifier.clickable { goTab("scorecard") }) {
                    Text(card.headline, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
        item {
            Section("Activity") {
                for (line in st.log.takeLast(8).reversed()) {
                    Text("${at(line.t)}  ${line.msg}", style = MaterialTheme.typography.bodySmall, color = if (line.level == "alert") Palette.down else MaterialTheme.colorScheme.onSurface)
                }
                if (st.log.isEmpty()) Hint("Nothing yet. Start the bot or tap Scan now.")
            }
        }
    }
}

private fun at(t: Long): String = Instant.ofEpochMilli(t).atZone(ZoneId.systemDefault()).format(HM)

@Composable
private fun LiveSummary(st: EngineState) {
    val bot = BloodlineApp.bot
    val address by bot.walletAddress.collectAsStateWithLifecycle()
    if (address == null) return
    val live = st.positions.filter { it.mode == Mode.LIVE }
    val closed = st.trades.filter { it.mode == Mode.LIVE }
    Section("Live trading · ${if (st.settings.live.enabled) "ON" else "off"}") {
        KeyValue("Wallet", Fmt.short(address))
        KeyValue("Open live positions", "${live.size}")
        KeyValue("Closed live trades", "${closed.size} · ${Fmt.sol(closed.sumOf { it.proceedsSol - it.costSol })}")
        KeyValue("Today", Fmt.sol(st.liveDayPnlSol), Palette.pnl(st.liveDayPnlSol))
        st.liveHalted?.let { Text(it, color = Palette.down) }
        Hint("Settings for live trading are under More.")
    }
}

/** Notifications, exact alarms and battery: what the bot needs to keep its schedule. */
@SuppressLint("BatteryLife")
@Composable
private fun Setup() {
    val ctx = LocalContext.current
    var refresh by remember { mutableIntStateOf(0) }
    LifecycleResumeEffect(Unit) {
        refresh++
        onPauseOrDispose { }
    }
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { refresh++ }
    val needNotify = remember(refresh) {
        Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    }
    val needExact = remember(refresh) { !Alarms.canExact(ctx) }
    val needBattery = remember(refresh) { !(ctx.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(ctx.packageName) }
    if (!needNotify && !needExact && !needBattery) return
    Section("Set up") {
        Hint("So the bot can keep to its schedule in the background and send you the daily scorecard:")
        if (needNotify) SetupRow("Notifications", "Trades, alerts and the daily scorecard") {
            if (Build.VERSION.SDK_INT >= 33) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (needExact && Build.VERSION.SDK_INT >= 31) SetupRow("Alarms & reminders", "Wakes the bot on time for each check") {
            ctx.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${ctx.packageName}")))
        }
        if (needBattery) SetupRow("Run without battery limits", "Stops Android pausing the bot while the phone sleeps") {
            ctx.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}")))
        }
    }
}

@Composable
private fun SetupRow(title: String, why: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.Medium)
            Hint(why)
        }
        TextButton(onClick = onClick) { Text("Turn on") }
    }
}
