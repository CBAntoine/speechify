package com.cbantoine.bloodline.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import bloodline.engine.EngineState
import bloodline.model.Cohort
import bloodline.model.Verdict

private val FILTERS = listOf("All", "Fake", "Danger", "Rotten", "Unknown", "Clean", "Bought")

@Composable
fun TokensScreen(st: EngineState, openToken: (String) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    var filter by rememberSaveable { mutableStateOf("All") }
    val bought = st.positions.map { it.mint }.toSet() + st.trades.takeLast(200).map { it.mint }
    val rows = st.latest.mapNotNull { m -> st.tokens[m]?.let { Triple(it, st.reports[m], st.lineages[m]) } }.filter { (t, r, l) ->
        when (filter) {
            "Fake" -> r?.verdict == Verdict.FAKE
            "Danger" -> r?.verdict == Verdict.DANGER
            "Rotten" -> l?.cohort == Cohort.ROTTEN
            "Unknown" -> l?.cohort == Cohort.UNKNOWN
            "Clean" -> l?.cohort == Cohort.CLEAN
            "Bought" -> t.mint in bought
            else -> true
        }
    }
    val now = System.currentTimeMillis()
    LazyColumn(contentPadding = ScreenPadding) {
        item {
            Section("Check any token") {
                Hint("Paste a token address, or a DexScreener, pump.fun or Solscan link. You can also share one to Bloodline from any app.")
                val go = { Fmt.extractMint(query)?.let(openToken) }
                OutlinedTextField(
                    value = query, onValueChange = { query = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    placeholder = { Text("Token address") },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { go() }),
                )
                Button(onClick = { go() }, enabled = Fmt.extractMint(query) != null) { Text("Check it") }
            }
        }
        item {
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (f in FILTERS) FilterChip(selected = filter == f, onClick = { filter = f }, label = { Text(f) })
            }
        }
        item {
            Text(
                if (st.latest.isEmpty()) "No scan yet." else "${rows.size} from the last scan (${Fmt.ago(st.lastScanAt)})",
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
                style = MaterialTheme.typography.labelLarge,
            )
        }
        items(rows, key = { it.first.mint }) { (t, r, l) ->
            Column(Modifier.fillMaxWidth().clickable { openToken(t.mint) }.padding(horizontal = 20.dp, vertical = 10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(t.symbol, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    Spacer(Modifier.width(8.dp))
                    Text(t.name, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text(Fmt.compactUsd(t.mcapUsd), style = MaterialTheme.typography.bodyMedium)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
                    r?.let { VerdictPill(it.verdict) }
                    l?.let { CohortPill(it.cohort) }
                    Hint(Fmt.age(t.ageMin(now)) + " old")
                }
                val top = r?.flags?.firstOrNull { it.severity >= bloodline.model.Severity.HIGH }?.title ?: l?.reason
                if (top != null) Hint(top)
            }
            HorizontalDivider(Modifier.padding(horizontal = 20.dp))
        }
    }
}
