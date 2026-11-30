package com.cbantoine.bloodline.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bloodline.engine.EngineState
import bloodline.model.Mode
import bloodline.model.Position
import com.cbantoine.bloodline.BloodlineApp

@Composable
fun TradesScreen(st: EngineState, openToken: (String) -> Unit) {
    val bot = BloodlineApp.bot
    var mode by rememberSaveable { mutableStateOf("All") }
    var selling by remember { mutableStateOf<Position?>(null) }
    var sellAll by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    fun keep(m: Mode) = mode == "All" || (mode == "Paper" && m == Mode.PAPER) || (mode == "Live" && m == Mode.LIVE)
    val open = st.positions.filter { keep(it.mode) }.sortedByDescending { it.openedAt }
    val closed = st.trades.filter { keep(it.mode) }.sortedByDescending { it.closedAt }.take(200)
    val names = (st.settings.strategies.associate { it.id to it.name } + ("manual" to "Manual"))
    LazyColumn(contentPadding = ScreenPadding) {
        item {
            Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                for (m in listOf("All", "Paper", "Live")) FilterChip(selected = mode == m, onClick = { mode = m }, label = { Text(m) })
                if (open.isNotEmpty()) TextButton(onClick = { sellAll = true }) { Text("Sell all") }
            }
            note?.let { Text(it, modifier = Modifier.padding(horizontal = 20.dp), color = MaterialTheme.colorScheme.primary) }
        }
        item { Text("Open (${open.size})", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) }
        if (open.isEmpty()) item { Hint("   Nothing open.") }
        items(open, key = { it.id }) { p ->
            Section {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(p.symbol, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).clickable { openToken(p.mint) })
                    if (p.mode == Mode.LIVE) Pill("LIVE", Palette.down)
                    Text("  " + Fmt.signedPct(p.lastPct), color = Palette.pnl(p.lastPct), fontWeight = FontWeight.SemiBold)
                }
                Hint("${names[p.strategy] ?: p.strategy} · in ${if (p.mode == Mode.LIVE) Fmt.sol(p.costSol) else Fmt.usd(p.costUsd)} · now ${Fmt.usd(p.lastValueUsd + p.realizedUsd)} · peak ${Fmt.signedPct(p.peakPct)}")
                Hint("Stop at −${p.stopPct.toInt()}%${if (p.tookProfit) " (profit already taken)" else ""} · ${p.cohort.name.lowercase()} bloodline · opened ${Fmt.ago(p.openedAt)} · checked ${Fmt.ago(p.lastCheckedAt)}")
                OutlinedButton(onClick = { selling = p }) { Text("Sell now") }
            }
        }
        item { Text("Closed (${st.trades.count { keep(it.mode) }})", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) }
        items(closed, key = { "t" + it.id }) { t ->
            Column(Modifier.fillMaxWidth().clickable { openToken(t.mint) }.padding(horizontal = 20.dp, vertical = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(t.symbol, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                    if (t.mode == Mode.LIVE) Pill("LIVE", Palette.down)
                    Text("  " + Fmt.signedPct(t.pnlPct) + "  " + (if (t.mode == Mode.LIVE) Fmt.sol(t.proceedsSol - t.costSol) else Fmt.signedUsd(t.pnlUsd)), color = Palette.pnl(t.pnlUsd))
                }
                Hint("${names[t.strategy] ?: t.strategy} · ${t.cohort.name.lowercase()} · ${t.exitReason} · ${Fmt.ago(t.closedAt)}")
            }
            HorizontalDivider(Modifier.padding(horizontal = 20.dp))
        }
    }
    selling?.let { p ->
        AlertDialog(
            onDismissRequest = { selling = null },
            title = { Text("Sell ${p.symbol} now?") },
            text = { Text(if (p.mode == Mode.LIVE) "A real sell of everything the wallet holds of it, through Jupiter." else "Closes the paper position at Jupiter's current price.") },
            confirmButton = {
                TextButton(onClick = {
                    selling = null
                    bot.run({ note = it ?: "Sold ${p.symbol}." }) { close(p.id) }
                }) { Text("Sell") }
            },
            dismissButton = { TextButton(onClick = { selling = null }) { Text("Cancel") } },
        )
    }
    if (sellAll) {
        AlertDialog(
            onDismissRequest = { sellAll = false },
            title = { Text("Sell every open position?") },
            text = { Text("Everything shown under Open (${mode.lowercase()}), at Jupiter's current prices. Live positions are real sells.") },
            confirmButton = {
                TextButton(onClick = {
                    sellAll = false
                    val m = when (mode) { "Paper" -> Mode.PAPER; "Live" -> Mode.LIVE; else -> null }
                    bot.run({ note = it ?: "Sold." }) { closeAll(m) }
                }) { Text("Sell all") }
            },
            dismissButton = { TextButton(onClick = { sellAll = false }) { Text("Cancel") } },
        )
    }
}
