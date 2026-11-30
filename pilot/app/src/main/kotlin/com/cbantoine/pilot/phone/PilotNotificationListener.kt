package com.cbantoine.pilot.phone

import android.app.ActivityOptions
import android.app.Notification
import android.content.Context
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.cbantoine.pilot.PilotApp

/** Lets Pilot read, answer and clear notifications, once the user allows notification access. */
class PilotNotificationListener : NotificationListenerService() {
    /** One notification as Pilot describes it. */
    class Item(
        val key: String,
        val app: String,
        val title: String,
        val text: String,
        val time: Long,
        val replyAction: Notification.Action?,
        val sbn: StatusBarNotification,
    ) {
        fun describe(): String = buildString {
            append(app)
            if (title.isNotEmpty()) append(" · ").append(title)
            if (text.isNotEmpty()) append(": ").append(text)
            append(" (").append(CommsTools.ago(time)).append(')')
            if (replyAction != null) append(" · can reply")
        }
    }

    companion object {
        @Volatile
        var instance: PilotNotificationListener? = null
            private set

        /** Opens what a notification points to, as tapping it would. */
        fun open(context: Context, item: Item): Boolean {
            val intent = item.sbn.notification.contentIntent ?: return false
            return runCatching {
                if (Build.VERSION.SDK_INT >= 34) {
                    @Suppress("DEPRECATION")
                    val options = ActivityOptions.makeBasic()
                        .setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
                        .toBundle()
                    intent.send(context, 0, null, null, null, null, options)
                } else {
                    intent.send()
                }
                true
            }.getOrDefault(false)
        }
    }

    /** The list the numbers in Claude's last "list" refer to. */
    @Volatile var lastList: List<Item> = emptyList()

    override fun onListenerConnected() {
        instance = this
        PilotApp.controller(this).refreshSetup()
    }

    override fun onListenerDisconnected() {
        if (instance === this) instance = null
        PilotApp.controller(this).refreshSetup()
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    fun current(): List<Item> {
        val all = runCatching { activeNotifications }.getOrNull() ?: return emptyList()
        return all
            .filter { it.packageName != packageName }
            .filter { it.notification.flags and Notification.FLAG_GROUP_SUMMARY == 0 }
            .filter { !it.isOngoing || it.notification.category == Notification.CATEGORY_CALL }
            .sortedByDescending { it.postTime }
            .take(40)
            .map(::item)
    }

    private fun item(sbn: StatusBarNotification): Item {
        val n = sbn.notification
        val extras = n.extras
        val title = (extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE) ?: extras.getCharSequence(Notification.EXTRA_TITLE))
            ?.toString().orEmpty()
        val text = messagesText(n) ?: (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString().orEmpty()
        val reply = n.actions?.firstOrNull { a -> a.remoteInputs?.any { it.allowFreeFormInput } == true }
        val app = PilotAccessibilityService.instance?.appLabel(sbn.packageName) ?: runCatching {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(sbn.packageName, 0)).toString()
        }.getOrDefault(sbn.packageName)
        return Item(sbn.key, app, title.clean(), text.clean(), sbn.postTime, reply, sbn)
    }

    /** The last few messages of a chat notification ("Mom: are you coming? · Mom: hello?"). */
    private fun messagesText(n: Notification): String? {
        @Suppress("DEPRECATION")
        val messages = n.extras.getParcelableArray(Notification.EXTRA_MESSAGES) ?: return null
        val list = Notification.MessagingStyle.Message.getMessagesFromBundleArray(messages)
        if (list.isEmpty()) return null
        return list.takeLast(4).joinToString(" · ") { m ->
            val who = m.senderPerson?.name ?: ""
            if (who.isNotEmpty()) "$who: ${m.text}" else m.text.toString()
        }
    }

    private fun String.clean() = replace(Regex("\\s+"), " ").trim().let { if (it.length > 300) it.take(299) + "…" else it }
}
