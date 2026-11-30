package com.cbantoine.pilot.agent

/**
 * The second safety net, under Claude's own confirm_action: before a tap that looks like it sends, buys,
 * deletes or calls, Pilot asks the user itself. It doesn't rely on Claude, so text on a web page can't
 * talk it out of asking.
 */
object Safety {
    private val risky = Regex(
        "\\b(send|send now|post|publish|tweet|submit|pay|pay now|buy|buy now|purchase|checkout|check out|" +
            "place order|order now|confirm order|complete order|confirm and pay|book|book now|reserve|subscribe|" +
            "donate|transfer|withdraw|delete|delete all|remove|erase|uninstall|factory reset|reset|wipe|clear data|" +
            "clear storage|clear all|sign out|log out|logout|deactivate|unsubscribe|confirm|call|dial|video call|" +
            "voice call|archive|block|report|forward|share now)\\b",
        RegexOption.IGNORE_CASE,
    )

    /** Packages where the enter key in a text box sends what's typed to someone. */
    private val messaging = setOf(
        "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "org.thoughtcrime.securesms",
        "com.facebook.orca", "com.facebook.katana", "com.instagram.android", "com.snapchat.android",
        "com.google.android.apps.messaging", "com.samsung.android.messaging", "com.discord", "com.Slack",
        "com.microsoft.teams", "com.twitter.android", "com.zhiliaoapp.musically", "com.linkedin.android",
        "com.google.android.gm", "com.microsoft.office.outlook", "com.reddit.frontpage", "jp.naver.line.android",
        "com.viber.voip", "com.skype.raider", "com.google.android.apps.dynamite", "com.wire",
    )

    private val messageBox = Regex(
        "\\b(message|messages|reply|comment|chat|text message|write|post|tweet|caption|say something|send)\\b",
        RegexOption.IGNORE_CASE,
    )

    /** Whether tapping something with these words could do something hard to undo. */
    fun riskyLabel(label: String): Boolean {
        val l = label.trim()
        // Long labels are list rows and messages ("can you send me the address"), not buttons.
        return l.isNotEmpty() && l.length <= 40 && risky.containsMatchIn(l)
    }

    fun tapApproval(e: Element, app: String): String? =
        if (riskyLabel(e.label)) "Tap ${quote(e.label)} in ${app.ifEmpty { "this app" }}" else null

    /** Pressing enter after typing into a chat box sends the message. */
    fun submitApproval(box: Element?, text: String, app: String, packageName: String): String? {
        val looksLikeChat = packageName in messaging || (box != null && messageBox.containsMatchIn(box.label))
        return if (looksLikeChat) "Send ${quote(text, 80)} in ${app.ifEmpty { "this app" }}" else null
    }
}
