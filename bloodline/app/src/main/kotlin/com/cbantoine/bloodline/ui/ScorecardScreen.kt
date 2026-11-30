package com.cbantoine.bloodline.ui

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bloodline.engine.EngineState
import bloodline.model.Cohort
import bloodline.model.Scorecard
import bloodline.research.Scorecards
import com.cbantoine.bloodline.BloodlineApp

/** The daily scorecard: does a rotten bloodline predict a crash, and is any strategy making money? */
@Composable
fun ScorecardScreen(st: EngineState) {
    val bot = BloodlineApp.bot
    val ctx = LocalContext.current
    var live by remember { mutableStateOf<Scorecard?>(null) }
    var showing by remember { mutableStateOf<Scorecard?>(null) }
    var busy by remember { mutableStateOf(false) }
    val card = showing ?: live ?: st.scorecards.lastOrNull()
    LazyColumn(contentPadding = ScreenPadding) {
        item {
            Section {
                Text("Rotten vs unknown", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Hint("Every token a scan classifies is followed for 24 hours, bought or not: its price 15 minutes, 1 hour, 4 hours and 24 hours later. The scorecard asks whether tokens from rotten creators crash more often than unknown ones, and whether the gap is bigger than luck would give. It arrives as a notification at ${st.settings.scorecardHour}:00 each day.")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = {
                        busy = true
                        bot.run({ busy = false }) { live = maybeScorecard(force = true); showing = null }
                    }, enabled = !busy) { Text(if (busy) "Working…" else "Score it now") }
                    if (card != null) OutlinedButton(onClick = {
                        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, card.text), "Share scorecard"))
                    }) { Text("Share") }
                }
            }
        }
        if (card == null) {
            item { Section { Hint("No scorecard yet. The first comes after 6 hours of data, or tap Score it now.") } }
        } else {
            item {
                Section("${card.day} · ${card.classified} launches followed") {
                    Text(card.headline, fontWeight = FontWeight.Medium)
                }
            }
            item {
                Section("How each bloodline did") {
                    for (c in card.cohorts) {
                        val crash = if (c.withOutcome > 0) c.crashed.toDouble() / c.withOutcome else 0.0
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(c.cohort.name.lowercase(), modifier = Modifier.width(76.dp), color = Palette.cohort(c.cohort), fontWeight = FontWeight.SemiBold)
                            Box(Modifier.weight(1f).height(14.dp).background(MaterialTheme.colorScheme.surface, RoundedCornerShape(7.dp))) {
                                Box(Modifier.fillMaxHeight().fillMaxWidth(crash.toFloat().coerceIn(0.01f, 1f)).background(Palette.cohort(c.cohort), RoundedCornerShape(7.dp)))
                            }
                            Text("  ${Scorecards.pct(crash)} crashed", style = MaterialTheme.typography.bodySmall)
                        }
                        Hint("${c.n} classified · ${c.withOutcome} with outcomes · ${c.rugged} fell 90%+ · ${c.doubled} doubled" + (c.medianRet?.let { " · median ${Fmt.signedPct(it * 100)}" } ?: ""))
                    }
                    if ((card.cohorts.firstOrNull { it.cohort == Cohort.CLEAN }?.withOutcome ?: 0) < 30) Hint("Clean tokens are rare, so their numbers swing a lot.")
                }
            }
            if (card.tests.isNotEmpty()) item {
                Section("Is the gap real?") {
                    val real = Scorecards.realGaps(card.tests)
                    for (t in card.tests) {
                        val med = t.name.startsWith("Median")
                        val a = if (med) Fmt.signedPct(t.rottenRate * 100) else Scorecards.pct(t.rottenRate)
                        val b = if (med) Fmt.signedPct(t.unknownRate * 100) else Scorecards.pct(t.unknownRate)
                        Text(t.name, fontWeight = FontWeight.Medium)
                        Hint("rotten $a (n=${t.rottenN}) vs unknown $b (n=${t.unknownN}) · ${Scorecards.pv(t.pValue)} · " + Scorecards.label(t, real))
                    }
                    Hint(
                        "p is the chance of a gap at least this big if bloodline made no difference. The main test (fell 50%+) counts as real " +
                            "under 0.05; the others are held to a stricter bar because several are run at once. Trust a gap once it has held for a few days.",
                    )
                }
            }
            item {
                Section("Strategies (paper)") {
                    for (s in card.strategies) {
                        val pnl = s.pnlUsd / s.startUsd * 100
                        KeyValue(s.name, "${Fmt.usd(s.equityUsd)} (${Fmt.signedPct(pnl)})", Palette.pnl(pnl))
                        Hint("${s.trades} closed · ${s.wins} won · ${s.openPositions} open · worst drawdown ${s.maxDrawdownPct.toInt()}%" +
                            if (s.tradesByCohort.isNotEmpty()) " · " + s.tradesByCohort.entries.joinToString { (c, n) -> "${c.lowercase()} $n (${Fmt.signedUsd(s.pnlByCohort[c] ?: 0.0)})" } else "")
                    }
                }
            }
            item {
                Section("Fakes caught (24h)") {
                    KeyValue("Rated fake", "${card.fakesCaught["total"] ?: 0} of ${card.fakesCaught["checked"] ?: 0}")
                    card.fakesCaught["phantom_price"]?.let { KeyValue("Price not backed by real SOL", "$it") }
                    card.fakesCaught["honeypot"]?.let { KeyValue("Can't be sold", "$it") }
                    card.fakesCaught["impersonation"]?.let { KeyValue("Impersonating a real token", "$it") }
                    KeyValue("Rated dangerous", "${card.fakesCaught["danger"] ?: 0}")
                }
            }
            card.model?.let { m ->
                item {
                    Section("Learner") {
                        Hint("A model that predicts which tokens are up 20%+ an hour after classification. It's graded only on tokens it hadn't seen. It gets a say in trades once its AUC holds above 0.55 over 300 tokens.")
                        KeyValue("Tokens learned from", "${m.labeled}")
                        KeyValue("AUC on unseen tokens", m.auc?.let { String.format(java.util.Locale.US, "%.2f (0.50 = coin flip)", it) } ?: "not yet")
                        m.baseRate?.let { KeyValue("Tokens up 20%+ after 1h", Scorecards.pct(it)) }
                    }
                }
            }
            item {
                Section("Full text") {
                    Text(card.text, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        if (st.scorecards.size > 1) {
            item { Text("Earlier days", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) }
            items(st.scorecards.reversed(), key = { it.day + it.createdAt }) { c ->
                Column(Modifier.fillMaxWidth().clickable { showing = c }.padding(horizontal = 20.dp, vertical = 8.dp)) {
                    Text(c.day, fontWeight = FontWeight.Medium)
                    Hint(c.headline)
                }
            }
        }
    }
}
