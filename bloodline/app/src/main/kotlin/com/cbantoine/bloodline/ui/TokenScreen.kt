package com.cbantoine.bloodline.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import bloodline.engine.EngineState
import bloodline.engine.Inspection
import bloodline.model.Verdict
import com.cbantoine.bloodline.BloodlineApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Everything about one token: the verdict and why, its bloodline, its market, and the buy buttons. */
@Composable
fun TokenScreen(mint: String, st: EngineState, close: () -> Unit) {
    val bot = BloodlineApp.bot
    val ctx = LocalContext.current
    var insp by remember(mint) { mutableStateOf<Inspection?>(null) }
    var loading by remember(mint) { mutableStateOf(true) }
    var error by remember(mint) { mutableStateOf<String?>(null) }
    var message by remember(mint) { mutableStateOf<String?>(null) }
    val address by bot.walletAddress.collectAsStateWithLifecycle()
    LaunchedEffect(mint) {
        loading = true
        error = null
        val r = withContext(Dispatchers.IO) { runCatching { bot.engine.inspect(mint) } }
        r.onSuccess { insp = it }.onFailure { error = it.message ?: "Couldn't check this token." }
        loading = false
    }
    val token = insp?.token ?: st.tokens[mint]
    val realMint = insp?.token?.mint ?: mint
    val report = insp?.report ?: st.reports[mint]
    val lineage = insp?.lineage ?: st.lineages[mint]
    var paperUsd by remember { mutableStateOf("25") }
    var liveSol by remember { mutableStateOf("0.05") }
    var confirmLive by remember { mutableStateOf(false) }

    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        LazyColumn(contentPadding = ScreenPadding) {
            item {
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = close) { Text("‹ Back") }
                    Text(token?.symbol ?: Fmt.short(mint), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                    TextButton(onClick = { copy(ctx, realMint) }) { Text("Copy address") }
                }
                if (loading) LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 16.dp))
            }
            error?.let { item { Section { Text(it, color = Palette.down) } } }
            if (report != null) item {
                Section {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        VerdictPill(report.verdict)
                        lineage?.let { CohortPill(it.cohort) }
                        Hint("risk ${report.score}/100" + if (!report.deep) " · quick check" else "")
                    }
                    Text(token?.name ?: "", style = MaterialTheme.typography.bodyLarge)
                    Text(
                        when (report.verdict) {
                            Verdict.FAKE -> "Built so you can't get your money out. Don't buy it."
                            Verdict.DANGER -> "Serious risks below. Most tokens like this go to zero."
                            Verdict.CAUTION -> "Warning signs below. Treat it as a gamble."
                            Verdict.SAFE -> "No red flags found. That isn't the same as safe: most new tokens still die."
                        },
                        color = Palette.verdict(report.verdict),
                    )
                }
            }
            if (report != null && report.flags.isNotEmpty()) item {
                Section("What it found") {
                    for (f in report.flags) {
                        Row {
                            SeverityDot(f.severity)
                            androidx.compose.foundation.layout.Column {
                                Text(f.title, fontWeight = FontWeight.Medium)
                                if (f.detail.isNotBlank()) Hint(f.detail)
                            }
                        }
                    }
                }
            }
            lineage?.let { l ->
                item {
                    Section("Bloodline") {
                        Text(l.reason)
                        KeyValue("Creator", Fmt.short(l.dev))
                        l.devMints?.let { KeyValue("Coins it has launched", "$it") }
                        l.devMigrations?.let { KeyValue("Of those, graduated", "$it") }
                        if (l.priorCoins > 0) KeyValue("Recent coins: dead · alive", "${l.priorDead} · ${l.priorAlive} of ${l.priorCoins}")
                        l.funderLabel?.let { KeyValue("First funded by", it) } ?: l.funder?.let { KeyValue("First funded by", Fmt.short(it)) }
                        if (l.familyCreators > 0) KeyValue("Its funder's other creators", "${l.familyCreators} (${l.familyRotten} rotten)")
                    }
                }
            }
            token?.let { t ->
                item {
                    Section("Market") {
                        KeyValue("Price", Fmt.price(t.priceUsd))
                        KeyValue("Market cap", Fmt.compactUsd(t.mcapUsd))
                        KeyValue("Liquidity", if (t.onCurve) "pump.fun bonding curve" else Fmt.compactUsd(t.liquidityUsd))
                        t.holders?.let { KeyValue("Holders", "$it") }
                        KeyValue("Age", Fmt.age(t.ageMin(System.currentTimeMillis())))
                        t.s1h?.priceChange?.let { KeyValue("Last hour", Fmt.signedPct(it), Palette.pnl(it)) }
                        t.s1h?.let { w -> KeyValue("Last hour trades", "${w.numBuys ?: 0} buys · ${w.numSells ?: 0} sells · ${w.numTraders ?: 0} wallets") }
                        t.organicScore?.let { KeyValue("Organic activity (Jupiter)", "${it.toInt()}/100 ${t.organicLabel ?: ""}") }
                        report?.roundTrip?.let { rt ->
                            KeyValue("Buy ${rt.sizeSol} SOL, sell straight back", rt.returnPct?.let { Fmt.signedPct(it) } ?: (rt.error ?: "—"), rt.returnPct?.let { Palette.pnl(it) } ?: Palette.down)
                        }
                        report?.backing?.let { b ->
                            KeyValue("Real SOL in the curve", Fmt.sol(b.realSol))
                            KeyValue("Backing for holders", "${(b.coverage * 100).toInt()}%", if (b.coverage < 0.5) Palette.down else Palette.up)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { view(ctx, "https://dexscreener.com/solana/${t.mint}") }) { Text("DexScreener") }
                            OutlinedButton(onClick = { view(ctx, "https://solscan.io/token/${t.mint}") }) { Text("Solscan") }
                            if (t.launchpad == "pump.fun") OutlinedButton(onClick = { view(ctx, "https://pump.fun/coin/${t.mint}") }) { Text("pump.fun") }
                        }
                    }
                }
                item {
                    Section("Trade it") {
                        Hint("Paper trades use the manual account and the same exits as the bot: a 30% stop, half sold at +100%, then a 25% trailing stop.")
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(paperUsd, { paperUsd = it }, label = { Text("USD") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                            Button(onClick = {
                                val usd = paperUsd.toDoubleOrNull() ?: return@Button
                                bot.run({ message = it ?: "Paper position opened. See Trades." }) { manualBuy(realMint, usd, live = false) }
                            }) { Text("Paper buy") }
                        }
                        if (address != null) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(liveSol, { liveSol = it }, label = { Text("SOL") }, singleLine = true, modifier = Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                                Button(onClick = { confirmLive = true }, enabled = liveSol.toDoubleOrNull() != null) { Text("Buy for real") }
                            }
                        } else {
                            Hint("To trade with real SOL, set up the wallet under More.")
                        }
                        message?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                    }
                }
            }
        }
    }
    if (confirmLive && report != null) {
        val sol = liveSol.toDoubleOrNull() ?: 0.0
        AlertDialog(
            onDismissRequest = { confirmLive = false },
            title = { Text("Spend ${Fmt.sol(sol)} on ${token?.symbol}?") },
            text = {
                Text(
                    "This is a real swap from your Bloodline wallet through Jupiter. Verdict: ${report.verdict.name.lowercase()}" +
                        (report.flags.firstOrNull()?.let { ", top warning: ${it.title}" } ?: "") +
                        ". New tokens usually go to zero; only spend what you can lose.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmLive = false
                    bot.run({ message = it ?: "Bought. It's under Trades, and the bot will manage the exit." }) { manualBuy(realMint, sol, live = true) }
                }) { Text("Buy") }
            },
            dismissButton = { TextButton(onClick = { confirmLive = false }) { Text("Cancel") } },
        )
    }
}

fun copy(ctx: Context, text: String) {
    ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("address", text))
}

fun view(ctx: Context, url: String) {
    runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
}
