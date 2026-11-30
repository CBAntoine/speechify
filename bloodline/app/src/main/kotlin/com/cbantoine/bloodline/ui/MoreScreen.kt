package com.cbantoine.bloodline.ui

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import bloodline.engine.EngineState
import bloodline.model.LiveConfig
import bloodline.model.StrategyConfig
import bloodline.sources.SOL_MINT
import com.cbantoine.bloodline.BloodlineApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

@Composable
fun MoreScreen(st: EngineState) {
    LazyColumn(contentPadding = ScreenPadding) {
        item { WalletSection(st) }
        item { LiveSection(st) }
        item { ScheduleSection(st) }
        for (cfg in st.settings.strategies) item(key = cfg.id) { StrategySection(cfg) }
        item { DataSection(st) }
        item { RisksSection() }
        item {
            Section("Activity log") {
                for (line in st.log.takeLast(60).reversed()) {
                    Text("${Fmt.ago(line.t)} · ${line.msg}", style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace)
                }
            }
        }
    }
}

@Composable
private fun WalletSection(st: EngineState) {
    val bot = BloodlineApp.bot
    val ctx = LocalContext.current
    val address by bot.walletAddress.collectAsStateWithLifecycle()
    var balance by remember { mutableStateOf<String?>(null) }
    var holdings by remember { mutableStateOf<List<String>>(emptyList()) }
    var importing by remember { mutableStateOf(false) }
    var importText by remember { mutableStateOf("") }
    var exportShown by remember { mutableStateOf<String?>(null) }
    var confirmExport by remember { mutableStateOf(false) }
    var confirmRemove by remember { mutableStateOf(false) }
    var sendTo by remember { mutableStateOf("") }
    var sendSol by remember { mutableStateOf("") }
    var note by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableStateOf(0) }

    LaunchedEffect(address, refresh) {
        val a = address ?: return@LaunchedEffect
        val h = withContext(Dispatchers.IO) { runCatching { bot.engine.jup.holdings(a) }.getOrNull() }
        if (h == null) {
            balance = "couldn't load"
            return@LaunchedEffect
        }
        balance = Fmt.sol((h.firstOrNull { it.mint == SOL_MINT }?.amountRaw?.toDouble() ?: 0.0) / 1e9)
        holdings = h.filter { it.mint != SOL_MINT }.map { x ->
            val sym = st.tokens[x.mint]?.symbol ?: Fmt.short(x.mint)
            "$sym: ${x.amountRaw.toBigDecimal().movePointLeft(x.decimals).stripTrailingZeros().toPlainString()}" + if (x.frozen) " (frozen)" else ""
        }
    }

    Section("Wallet") {
        if (address == null) {
            Text("Live trading needs a wallet that lives on this phone, so the bot can sign its own trades.")
            Hint("Its secret key is encrypted by Android's keystore and never leaves the phone. Keep only what you're willing to lose in it, and send the rest back to your main wallet.")
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    bot.wallet.create()
                    bot.refreshWallet()
                }) { Text("Create wallet") }
                OutlinedButton(onClick = { importing = true }) { Text("Import a key") }
            }
            if (importing) {
                OutlinedTextField(importText, { importText = it }, label = { Text("Secret key (base58 or [1,2,…])") }, modifier = Modifier.fillMaxWidth(), visualTransformation = PasswordVisualTransformation())
                Button(onClick = {
                    note = runCatching { bot.wallet.import(importText) }.fold({ "Imported ${Fmt.short(it)}." }, { "That key didn't work: ${it.message}" })
                    importText = ""
                    importing = false
                    bot.refreshWallet()
                }) { Text("Import") }
            }
        } else {
            KeyValue("Address", Fmt.short(address))
            KeyValue("Balance", balance ?: "…")
            holdings.forEach { Hint(it) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { copy(ctx, address!!); note = "Address copied. Send SOL to it from Phantom or an exchange." }) { Text("Copy address") }
                OutlinedButton(onClick = { refresh++ }) { Text("Refresh") }
            }
            Text("Send SOL out", fontWeight = FontWeight.Medium)
            OutlinedTextField(sendTo, { sendTo = it }, label = { Text("To address") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(sendSol, { sendSol = it }, label = { Text("SOL") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                Button(onClick = {
                    val amt = sendSol.toDoubleOrNull() ?: return@Button
                    bot.run({ note = it ?: "Sent. It shows in the destination wallet within a minute."; refresh++ }) { withdraw(sendTo.trim(), amt) }
                }, enabled = sendSol.toDoubleOrNull() != null && sendTo.length >= 32) { Text("Send") }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = { confirmExport = true }) { Text("Show secret key") }
                TextButton(onClick = { confirmRemove = true }) { Text("Remove wallet") }
            }
        }
        note?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        exportShown?.let {
            Text(it, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
            Row {
                TextButton(onClick = { copy(ctx, it); note = "Secret key copied. Paste it into Phantom (Add wallet → Import private key), then clear your clipboard." }) { Text("Copy") }
                TextButton(onClick = { exportShown = null }) { Text("Hide") }
            }
        }
    }
    if (confirmExport) {
        AlertDialog(
            onDismissRequest = { confirmExport = false },
            title = { Text("Show the secret key?") },
            text = { Text("Anyone who sees it can take everything in this wallet. Don't screenshot it or paste it anywhere but a wallet app.") },
            confirmButton = { TextButton(onClick = { confirmExport = false; exportShown = bot.wallet.exportSecret() }) { Text("Show it") } },
            dismissButton = { TextButton(onClick = { confirmExport = false }) { Text("Cancel") } },
        )
    }
    if (confirmRemove) {
        AlertDialog(
            onDismissRequest = { confirmRemove = false },
            title = { Text("Remove this wallet?") },
            text = { Text("Anything still in it is lost unless you've saved its secret key or moved the funds out first. Live trading turns off.") },
            confirmButton = { TextButton(onClick = { confirmRemove = false; bot.wallet.remove(); bot.refreshWallet(); exportShown = null }) { Text("Remove") } },
            dismissButton = { TextButton(onClick = { confirmRemove = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun LiveSection(st: EngineState) {
    val bot = BloodlineApp.bot
    val address by bot.walletAddress.collectAsStateWithLifecycle()
    val live = st.settings.live
    var arming by remember { mutableStateOf(false) }
    var typed by remember { mutableStateOf("") }
    var maxSol by remember(live.maxSolPerTrade) { mutableStateOf(live.maxSolPerTrade.toString()) }
    var dayLimit by remember(live.dailyLossLimitSol) { mutableStateOf(live.dailyLossLimitSol.toString()) }
    var maxOpen by remember(live.maxOpen) { mutableStateOf(live.maxOpen.toString()) }
    val paperTrades = st.trades.count { it.strategy == live.strategy && it.mode == bloodline.model.Mode.PAPER }
    val paperPnl = st.trades.filter { it.strategy == live.strategy && it.mode == bloodline.model.Mode.PAPER }.sumOf { it.pnlUsd }
    Section("Live trading") {
        Text("When on, the strategy you pick also trades real SOL from the wallet, inside the limits below. Paper trading carries on alongside.")
        if (paperTrades < 50 || paperPnl <= 0) {
            Text("Its paper record so far: $paperTrades closed trades, ${Fmt.signedUsd(paperPnl)}. Wait for 50+ paper trades that are making money before risking real SOL.", color = Palette.down)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Live trading", modifier = Modifier.weight(1f), fontWeight = FontWeight.Medium)
            Switch(
                checked = live.enabled,
                enabled = address != null,
                onCheckedChange = { on ->
                    if (on) arming = true else bot.engine.updateSettings { it.copy(live = it.live.copy(enabled = false)) }
                },
            )
        }
        if (address == null) Hint("Create or import a wallet first.")
        Text("Strategy", fontWeight = FontWeight.Medium)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (cfg in st.settings.strategies) {
                androidx.compose.material3.FilterChip(
                    selected = live.strategy == cfg.id,
                    onClick = { bot.engine.updateSettings { it.copy(live = it.live.copy(strategy = cfg.id)) } },
                    label = { Text(cfg.name) },
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(maxSol, { maxSol = it }, label = { Text("Max SOL a trade") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
            OutlinedTextField(maxOpen, { maxOpen = it }, label = { Text("Max open") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
        }
        OutlinedTextField(dayLimit, { dayLimit = it }, label = { Text("Stop for the day after losing (SOL)") }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
        Button(onClick = {
            bot.engine.updateSettings {
                it.copy(live = it.live.copy(
                    maxSolPerTrade = (maxSol.toDoubleOrNull() ?: it.live.maxSolPerTrade).coerceIn(0.005, LiveConfig.HARD_MAX_SOL_PER_TRADE),
                    maxOpen = (maxOpen.toIntOrNull() ?: it.live.maxOpen).coerceIn(1, 10),
                    dailyLossLimitSol = (dayLimit.toDoubleOrNull() ?: it.live.dailyLossLimitSol).coerceIn(0.01, 50.0),
                ))
            }
        }) { Text("Save limits") }
        Hint("A single trade can never exceed ${LiveConfig.HARD_MAX_SOL_PER_TRADE} SOL whatever you set here. ${live.reserveSol} SOL always stays in the wallet for fees.")
    }
    if (arming) {
        AlertDialog(
            onDismissRequest = { arming = false; typed = "" },
            title = { Text("Trade real money?") },
            text = {
                Column {
                    Text("The bot will buy and sell tokens on its own with up to ${live.maxSolPerTrade} SOL a trade, ${live.maxOpen} at a time, stopping for the day after losing ${live.dailyLossLimitSol} SOL. Most new Solana tokens go to zero and no strategy here has proven an edge. Type LIVE to turn it on.")
                    OutlinedTextField(typed, { typed = it }, singleLine = true)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    bot.engine.updateSettings { it.copy(live = it.live.copy(enabled = true)) }
                    arming = false
                    typed = ""
                }, enabled = typed.trim() == "LIVE") { Text("Turn on") }
            },
            dismissButton = { TextButton(onClick = { arming = false; typed = "" }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun ScheduleSection(st: EngineState) {
    val bot = BloodlineApp.bot
    val s = st.settings
    var helius by remember { mutableStateOf("") }
    var heliusSet by remember { mutableStateOf(bot.prefs.heliusKey() != null) }
    var notifyPaper by remember { mutableStateOf(bot.prefs.notifyPaperTrades) }
    var notifyLive by remember { mutableStateOf(bot.prefs.notifyLiveTrades) }
    Section("Schedule") {
        Choice("Scan for new tokens every", listOf(30, 60, 120), s.scanEveryMin, { "$it min" }) { v -> bot.engine.updateSettings { it.copy(scanEveryMin = v) } }
        Choice("Check positions every", listOf(2, 3, 5, 10), s.checkEveryMin, { "$it min" }) { v -> bot.engine.updateSettings { it.copy(checkEveryMin = v) } }
        Choice("Daily scorecard at", listOf(7, 9, 12, 18, 21), s.scorecardHour, { "$it:00" }) { v -> bot.engine.updateSettings { it.copy(scorecardHour = v) } }
        Choice("New launches per scan", listOf(50, 100, 150), s.newPerScan, { "$it" }) { v -> bot.engine.updateSettings { it.copy(newPerScan = v) } }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Notify me of paper trades", modifier = Modifier.weight(1f))
            Switch(notifyPaper, { notifyPaper = it; bot.prefs.notifyPaperTrades = it })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Notify me of live trades", modifier = Modifier.weight(1f))
            Switch(notifyLive, { notifyLive = it; bot.prefs.notifyLiveTrades = it })
        }
        Text("Solana RPC", fontWeight = FontWeight.Medium)
        Hint(if (heliusSet) "Using your Helius key." else "Using Solana's free public RPC. A free Helius key (helius.dev) is faster and more reliable for the on-chain checks.")
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(helius, { helius = it }, label = { Text("Helius API key") }, singleLine = true, modifier = Modifier.weight(1f), visualTransformation = PasswordVisualTransformation())
            TextButton(onClick = {
                bot.prefs.setHeliusKey(helius.ifBlank { null })
                heliusSet = helius.isNotBlank()
                helius = ""
                bot.refreshRpc()
            }) { Text(if (helius.isBlank() && heliusSet) "Remove" else "Save") }
        }
    }
}

@Composable
private fun <T> Choice(label: String, options: List<T>, current: T, show: (T) -> String, pick: (T) -> Unit) {
    Text(label, style = MaterialTheme.typography.bodyMedium)
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (o in options) androidx.compose.material3.FilterChip(selected = o == current, onClick = { pick(o) }, label = { Text(show(o)) })
    }
}

@Composable
private fun StrategySection(cfg: StrategyConfig) {
    val bot = BloodlineApp.bot
    fun set(f: (StrategyConfig) -> StrategyConfig) = bot.engine.updateSettings { s -> s.copy(strategies = s.strategies.map { if (it.id == cfg.id) f(it) else it }) }
    var stop by remember(cfg.stopLossPct) { mutableStateOf(cfg.stopLossPct.toInt().toString()) }
    var tp by remember(cfg.takeProfitPct) { mutableStateOf(cfg.takeProfitPct.toInt().toString()) }
    var size by remember(cfg.positionPct) { mutableStateOf(cfg.positionPct.toString()) }
    Section(cfg.name) {
        Hint(
            if (cfg.universe == "new") "Buys launches under ${cfg.maxAgeMin.toInt()} minutes old${if (cfg.excludeRotten) " whose creator isn't rotten" else ""}, if they pass the fake-token check and sell back cleanly."
            else "Buys tokens ${cfg.minAgeMin.toInt()} min to ${(cfg.maxAgeMin / 1440).toInt()} days old with ${Fmt.compactUsd(cfg.minLiquidityUsd)}+ liquidity, ${cfg.minHolders}+ holders, rising ${cfg.minChange1hPct.toInt()}–${cfg.maxChange1hPct.toInt()}% in the last hour with more buyers than sellers.",
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("On", modifier = Modifier.weight(1f))
            Switch(cfg.enabled, { on -> set { it.copy(enabled = on) } })
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(stop, { stop = it }, label = { Text("Stop-loss %") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            OutlinedTextField(tp, { tp = it }, label = { Text("Take profit %") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            OutlinedTextField(size, { size = it }, label = { Text("Size % of account") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
        }
        TextButton(onClick = {
            set {
                it.copy(
                    stopLossPct = (stop.toDoubleOrNull() ?: it.stopLossPct).coerceIn(3.0, 90.0),
                    takeProfitPct = (tp.toDoubleOrNull() ?: it.takeProfitPct).coerceIn(5.0, 1_000.0),
                    positionPct = (size.toDoubleOrNull() ?: it.positionPct).coerceIn(0.5, 25.0),
                )
            }
        }) { Text("Save") }
        Hint("Also: sells ${(cfg.takeProfitFraction * 100).toInt()}% at the take-profit, trails the rest ${cfg.trailPct.toInt()}% below its peak, gives up after ${(cfg.timeStopMin / 60).toInt()}h going nowhere, stops for the day after losing ${cfg.dailyLossLimitPct.toInt()}%, and pauses ${(cfg.pauseMin / 60).toInt()}h after ${cfg.pauseAfterLosses} losses in a row.")
    }
}

@Composable
private fun DataSection(st: EngineState) {
    val bot = BloodlineApp.bot
    val ctx = LocalContext.current
    var confirm by remember { mutableStateOf<String?>(null) }
    Section("Data") {
        KeyValue("Tokens being followed", "${st.tracked.size}")
        KeyValue("Finished (24h done)", "${st.doneCount}")
        KeyValue("Scans", "${st.scans}")
        KeyValue("Requests made", "${bot.engine.net.requests.get()} (${bot.engine.net.failures.get()} retried or failed)")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = {
                bot.run {
                    val dir = File(ctx.cacheDir, "exports").apply { mkdirs() }
                    val f = File(dir, "bloodline-experiment.csv")
                    bot.store.exportCsv(state.value.tracked, f)
                    val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
                    withContext(Dispatchers.Main) {
                        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/csv").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Export experiment"))
                    }
                }
            }) { Text("Export CSV") }
            TextButton(onClick = { confirm = "paper" }) { Text("Reset paper") }
            TextButton(onClick = { confirm = "experiment" }) { Text("Restart experiment") }
        }
    }
    confirm?.let { what ->
        AlertDialog(
            onDismissRequest = { confirm = null },
            title = { Text(if (what == "paper") "Reset the paper accounts?" else "Restart the experiment?") },
            text = { Text(if (what == "paper") "Every paper account goes back to ${Fmt.usd(st.settings.paperStartUsd)} and paper positions close. The experiment's data is kept." else "Forgets every followed token, scorecard and what the learner has learned. Trades are kept.") },
            confirmButton = {
                TextButton(onClick = {
                    if (what == "paper") bot.engine.resetPaper() else bot.engine.resetExperiment()
                    confirm = null
                }) { Text("Reset") }
            },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun RisksSection() {
    Section("Read this") {
        Text("What Bloodline can and can't do", fontWeight = FontWeight.Medium)
        Hint("It catches the tricks it knows: impersonators, tokens you can't sell, prices with no real money behind them, creators who can print or freeze tokens, taxes, wash trading and serial launchers. Scammers invent new tricks, so a clean report is never a guarantee.")
        Hint("Most new Solana tokens lose nearly everything within a day. The strategies here are experiments, and the scorecard exists to tell you honestly whether any of them works. Paper results don't include every real-world cost (failed transactions, being front-run), so real results are usually worse.")
        Hint("Nothing here is financial advice. Live trading is off until you turn it on, and only ever spends from the wallet on this phone.")
    }
}

