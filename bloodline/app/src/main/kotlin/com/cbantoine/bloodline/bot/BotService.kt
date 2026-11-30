package com.cbantoine.bloodline.bot

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import com.cbantoine.bloodline.BloodlineApp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Keeps the bot alive while it's switched on. It does no work on its own clock: an alarm wakes it
 * for each tick (positions every few minutes, a scan every hour, the scorecard once a day), it holds
 * a wake lock only while that tick runs, and then it books the next alarm.
 */
class BotService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var work: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val bot = BloodlineApp.bot
        goForeground()
        if (intent?.action == ACTION_STOP || !bot.on.value) {
            if (intent?.action == ACTION_STOP) bot.stop()
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        runWork(intent?.action ?: ACTION_TICK)
        return START_STICKY
    }

    private fun goForeground() {
        val n = Notify.status(this, BloodlineApp.bot)
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, Notify.ID_STATUS, n, type)
    }

    private fun runWork(action: String) {
        if (work?.isActive == true) return
        val bot = BloodlineApp.bot
        work = scope.launch {
            val pm = getSystemService(POWER_SERVICE) as PowerManager
            // A scan usually takes 2 to 3 minutes; when the free APIs are rate-limiting it can take
            // several times that. The lock is released as soon as the work is done.
            val lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "bloodline:tick").apply { acquire(15 * 60_000L) }
            try {
                when (action) {
                    ACTION_SCAN -> bot.engine.scan()
                    ACTION_CHECK -> bot.engine.check()
                    else -> bot.engine.tick()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                bot.engine.log("Tick failed: ${e.message ?: e.javaClass.simpleName}", "warn")
            } finally {
                if (lock.isHeld) lock.release()
                if (bot.on.value) {
                    Alarms.scheduleNext(this@BotService, bot.engine)
                    Notify.refreshStatus(this@BotService, bot)
                }
            }
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_TICK = "com.cbantoine.bloodline.TICK"
        const val ACTION_SCAN = "com.cbantoine.bloodline.SCAN"
        const val ACTION_CHECK = "com.cbantoine.bloodline.CHECK"
        const val ACTION_STOP = "com.cbantoine.bloodline.STOP"
    }
}
