package com.cbantoine.bloodline.bot

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.ContextCompat
import bloodline.engine.Engine
import com.cbantoine.bloodline.BloodlineApp
import java.time.ZonedDateTime

/**
 * Wakes the bot when its next piece of work is due. Exact alarms when Android allows them (Settings
 * → Alarms & reminders); otherwise inexact ones, which Android may space out to every ~10 minutes
 * while the phone sleeps.
 */
object Alarms {
    private fun pending(context: Context): PendingIntent = PendingIntent.getBroadcast(
        context, 1, Intent(context, AlarmReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    fun canExact(context: Context): Boolean {
        val am = context.getSystemService(AlarmManager::class.java)
        return Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    }

    fun scheduleNext(context: Context, engine: Engine) {
        val now = System.currentTimeMillis()
        val st = engine.state.value
        val local = ZonedDateTime.now()
        var scorecardAt = local.withHour(st.settings.scorecardHour).withMinute(1).withSecond(0)
        if (!scorecardAt.isAfter(local)) scorecardAt = scorecardAt.plusDays(1)
        val at = minOf(engine.nextDueAt(), scorecardAt.toInstant().toEpochMilli()).coerceIn(now + 45_000, now + st.settings.checkEveryMin * 60_000L + 60_000)
        val am = context.getSystemService(AlarmManager::class.java)
        if (canExact(context)) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context))
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context))
        }
    }

    fun cancel(context: Context) {
        context.getSystemService(AlarmManager::class.java).cancel(pending(context))
    }
}

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val bot = BloodlineApp.bot
        if (!bot.on.value) return
        try {
            ContextCompat.startForegroundService(context, Intent(context, BotService::class.java).setAction(BotService.ACTION_TICK))
        } catch (e: Exception) {
            // Android refused to start the service from the background (inexact alarm, battery limits).
            Notify.alert(context, "Bot paused by Android", "Open Bloodline to resume, and allow it to run without battery limits.")
        }
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val bot = BloodlineApp.bot
        if (bot.on.value) runCatching { bot.start() }
    }
}

/** The "Scan now" and "Stop" buttons on the bot's notification. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val bot = BloodlineApp.bot
        when (intent.action) {
            BotService.ACTION_STOP -> bot.stop()
            BotService.ACTION_SCAN -> bot.scanNow()
        }
    }
}
