package com.cbantoine.bloodline.ui

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cbantoine.bloodline.BloodlineApp
import com.cbantoine.bloodline.R

class MainActivity : ComponentActivity() {
    private val tab = mutableStateOf("home")
    private val openMint = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handle(intent)
        setContent { BloodlineTheme { Root(tab, openMint) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(i: Intent?) {
        i ?: return
        i.getStringExtra("tab")?.let { tab.value = it }
        if (i.action == Intent.ACTION_SEND) i.getStringExtra(Intent.EXTRA_TEXT)?.let(Fmt::extractMint)?.let { openMint.value = it }
    }
}

private data class Tab(val id: String, val label: String, val icon: Int)

private val TABS = listOf(
    Tab("home", "Bot", R.drawable.ic_home),
    Tab("tokens", "Tokens", R.drawable.ic_list),
    Tab("trades", "Trades", R.drawable.ic_swap),
    Tab("scorecard", "Scorecard", R.drawable.ic_chart),
    Tab("more", "More", R.drawable.ic_more),
)

@Composable
private fun Root(tab: MutableState<String>, openMint: MutableState<String?>) {
    val bot = BloodlineApp.bot
    val st by bot.engine.state.collectAsStateWithLifecycle()
    val open: (String) -> Unit = { openMint.value = it }
    Scaffold(
        bottomBar = {
            NavigationBar {
                for (t in TABS) {
                    NavigationBarItem(
                        selected = tab.value == t.id,
                        onClick = {
                            openMint.value = null
                            tab.value = t.id
                        },
                        icon = { Icon(painterResource(t.icon), contentDescription = null) },
                        label = { Text(t.label) },
                    )
                }
            }
        },
    ) { pad ->
        Box(Modifier.fillMaxSize().padding(pad)) {
            when (tab.value) {
                "tokens" -> TokensScreen(st, open)
                "trades" -> TradesScreen(st, open)
                "scorecard" -> ScorecardScreen(st)
                "more" -> MoreScreen(st)
                else -> HomeScreen(st, open) { tab.value = it }
            }
            openMint.value?.let { mint -> TokenScreen(mint, st) { openMint.value = null } }
        }
    }
    BackHandler(enabled = openMint.value != null) { openMint.value = null }
}
