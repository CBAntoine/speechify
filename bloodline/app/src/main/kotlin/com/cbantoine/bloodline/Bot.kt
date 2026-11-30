package com.cbantoine.bloodline

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import bloodline.engine.Engine
import bloodline.engine.Event
import bloodline.engine.FileStore
import bloodline.sources.Rpc
import com.cbantoine.bloodline.bot.Alarms
import com.cbantoine.bloodline.bot.BotService
import com.cbantoine.bloodline.bot.Notify
import com.cbantoine.bloodline.data.Prefs
import com.cbantoine.bloodline.data.Wallet
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import java.io.File

/** One per process: the engine, its files, the wallet and the switches the app flips. */
class Bot(private val app: Context) {
    val prefs = Prefs(app)
    val wallet = Wallet(app)
    val store = FileStore(File(app.filesDir, "bloodline"))
    val engine = Engine(store, rpcUrl = rpcUrl())
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _on = MutableStateFlow(prefs.botOn)
    val on: StateFlow<Boolean> = _on

    /** Changes whenever the wallet is created, imported or removed. */
    private val _walletAddress = MutableStateFlow(wallet.address)
    val walletAddress: StateFlow<String?> = _walletAddress

    init {
        engine.signer = wallet.signer()
        engine.listener = { e -> onEvent(e) }
    }

    fun rpcUrl(): String = prefs.heliusKey()?.let(Rpc::heliusUrl) ?: prefs.customRpc ?: Rpc.DEFAULT_URL

    fun refreshRpc() = engine.setRpcUrl(rpcUrl())

    fun refreshWallet() {
        engine.signer = wallet.signer()
        _walletAddress.value = wallet.address
        if (wallet.address == null && engine.state.value.settings.live.enabled) {
            engine.updateSettings { it.copy(live = it.live.copy(enabled = false)) }
        }
    }

    private fun onEvent(e: Event) {
        when (e) {
            is Event.Opened -> if (if (e.position.mode == bloodline.model.Mode.LIVE) prefs.notifyLiveTrades else prefs.notifyPaperTrades) Notify.opened(app, e.position)
            is Event.Closed -> if (if (e.trade.mode == bloodline.model.Mode.LIVE) prefs.notifyLiveTrades else prefs.notifyPaperTrades) Notify.closed(app, e.trade)
            is Event.ScorecardReady -> Notify.scorecard(app, e.card)
            is Event.Alert -> Notify.alert(app, e.title, e.text)
        }
    }

    fun start() {
        prefs.botOn = true
        _on.value = true
        ContextCompat.startForegroundService(app, Intent(app, BotService::class.java).setAction(BotService.ACTION_TICK))
    }

    fun stop() {
        prefs.botOn = false
        _on.value = false
        Alarms.cancel(app)
        app.stopService(Intent(app, BotService::class.java))
    }

    /** Runs [action] on the bot's thread pool; [done] gets the error message, or null. */
    fun run(done: (String?) -> Unit = {}, action: suspend Engine.() -> Unit) {
        scope.launch {
            val err = runCatching { engine.action() }.exceptionOrNull()?.let { it.message ?: it.javaClass.simpleName }
            kotlinx.coroutines.withContext(Dispatchers.Main) { done(err) }
        }
    }

    fun scanNow() {
        if (on.value) ContextCompat.startForegroundService(app, Intent(app, BotService::class.java).setAction(BotService.ACTION_SCAN))
        else run { scan() }
    }

    fun checkNow() {
        if (on.value) ContextCompat.startForegroundService(app, Intent(app, BotService::class.java).setAction(BotService.ACTION_CHECK))
        else run { check() }
    }
}
