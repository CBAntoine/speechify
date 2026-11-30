package com.cbantoine.bloodline.bot

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import bloodline.model.Mode
import bloodline.model.Position
import bloodline.model.Scorecard
import bloodline.model.Trade
import com.cbantoine.bloodline.Bot
import com.cbantoine.bloodline.R
import com.cbantoine.bloodline.ui.Fmt
import com.cbantoine.bloodline.ui.MainActivity
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

object Notify {
    const val ID_STATUS = 1
    private const val ID_SCORECARD = 2
    private const val CH_STATUS = "status"
    private const val CH_TRADES = "trades"
    private const val CH_SCORECARD = "scorecard"
    private const val CH_ALERTS = "alerts"
    private val HM = DateTimeFormatter.ofPattern("HH:mm")

    fun channels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_STATUS, "Bot running", NotificationManager.IMPORTANCE_LOW).apply {
            description = "The bot's status while it runs: accounts, open positions and the next scan."
            setShowBadge(false)
        })
        nm.createNotificationChannel(NotificationChannel(CH_TRADES, "Trades", NotificationManager.IMPORTANCE_DEFAULT).apply {
            description = "Each buy and sell. Paper trades only if you turn them on in Settings."
        })
        nm.createNotificationChannel(NotificationChannel(CH_SCORECARD, "Daily scorecard", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Once a day: rotten vs unknown tokens, and how each strategy did."
        })
        nm.createNotificationChannel(NotificationChannel(CH_ALERTS, "Alerts", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Live trades that failed, loss limits hit, and the bot being paused."
        })
    }

    private fun open(context: Context, tab: String? = null): PendingIntent = PendingIntent.getActivity(
        context, tab.hashCode(),
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP).apply { if (tab != null) putExtra("tab", tab) },
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun action(context: Context, action: String, code: Int): PendingIntent = PendingIntent.getBroadcast(
        context, code, Intent(context, ActionReceiver::class.java).setAction(action),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun allowed(context: Context) =
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun post(context: Context, id: Int, n: Notification) {
        if (!allowed(context)) return
        runCatching { NotificationManagerCompat.from(context).notify(id, n) }
    }

    fun status(context: Context, bot: Bot): Notification {
        val st = bot.engine.state.value
        val parts = st.settings.strategies.filter { it.enabled }.map { s ->
            val acc = st.accounts.firstOrNull { it.strategy == s.id }
            val eq = bot.engine.equity(s.id)
            "${s.name.substringBefore(' ')} ${Fmt.usd(eq)} (${Fmt.signedPct(if (acc != null) (eq / acc.startUsd - 1) * 100 else 0.0)})"
        }
        val next = Instant.ofEpochMilli(st.lastScanAt + st.settings.scanEveryMin * 60_000L).atZone(ZoneId.systemDefault()).format(HM)
        val live = if (st.settings.live.enabled) " · LIVE on" else ""
        val text = "${parts.joinToString(" · ")} · ${st.positions.size} open$live"
        return NotificationCompat.Builder(context, CH_STATUS)
            .setSmallIcon(R.drawable.ic_stat_bloodline)
            .setContentTitle(if (st.lastScanAt == 0L) "Bloodline is starting its first scan" else "Bloodline is running · next scan $next")
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(open(context))
            .addAction(0, "Scan now", action(context, BotService.ACTION_SCAN, 10))
            .addAction(0, "Stop", action(context, BotService.ACTION_STOP, 11))
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    fun refreshStatus(context: Context, bot: Bot) = post(context, ID_STATUS, status(context, bot))

    fun opened(context: Context, p: Position) {
        val live = p.mode == Mode.LIVE
        post(context, p.id.hashCode(), NotificationCompat.Builder(context, CH_TRADES)
            .setSmallIcon(R.drawable.ic_stat_bloodline)
            .setContentTitle("${if (live) "LIVE buy" else "Paper buy"}: ${p.symbol}")
            .setContentText("${if (live) Fmt.sol(p.costSol) else Fmt.usd(p.costUsd)} · ${p.strategy} · ${p.cohort.name.lowercase()} bloodline · ${p.verdict.name.lowercase()}")
            .setContentIntent(open(context, "trades"))
            .setAutoCancel(true)
            .build())
    }

    fun closed(context: Context, t: Trade) {
        val live = t.mode == Mode.LIVE
        val money = if (live) Fmt.sol(t.proceedsSol - t.costSol) else Fmt.signedUsd(t.pnlUsd)
        post(context, t.id.hashCode(), NotificationCompat.Builder(context, CH_TRADES)
            .setSmallIcon(R.drawable.ic_stat_bloodline)
            .setContentTitle("${if (live) "LIVE sell" else "Paper sell"}: ${t.symbol} ${Fmt.signedPct(t.pnlPct)}")
            .setContentText("$money · ${t.exitReason}")
            .setStyle(NotificationCompat.BigTextStyle().bigText("$money · ${t.exitReason}"))
            .setContentIntent(open(context, "trades"))
            .setAutoCancel(true)
            .build())
    }

    fun scorecard(context: Context, card: Scorecard) {
        post(context, ID_SCORECARD, NotificationCompat.Builder(context, CH_SCORECARD)
            .setSmallIcon(R.drawable.ic_stat_bloodline)
            .setContentTitle("Daily scorecard")
            .setContentText(card.headline)
            .setStyle(NotificationCompat.BigTextStyle().bigText(card.text))
            .setContentIntent(open(context, "scorecard"))
            .setAutoCancel(true)
            .build())
    }

    fun alert(context: Context, title: String, text: String) {
        post(context, (title + text).hashCode(), NotificationCompat.Builder(context, CH_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_bloodline)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open(context))
            .setAutoCancel(true)
            .build())
    }
}
