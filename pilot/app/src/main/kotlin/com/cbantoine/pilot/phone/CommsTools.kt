package com.cbantoine.pilot.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract
import android.provider.Telephony
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.text.format.DateUtils
import androidx.core.content.ContextCompat
import com.cbantoine.pilot.agent.S
import com.cbantoine.pilot.agent.Tool
import com.cbantoine.pilot.agent.ToolError
import com.cbantoine.pilot.agent.ToolResult
import com.cbantoine.pilot.agent.quote
import com.cbantoine.pilot.agent.tool
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** Calls, texts, contacts and notifications. */
class CommsTools(private val context: Context) {
    data class Contact(val name: String, val phones: List<Pair<String, String>>, val emails: List<String>)

    private fun has(permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    private fun need(permission: String, what: String) {
        if (!has(permission)) throw ToolError("Pilot isn't allowed to $what: that permission is off. Ask the user to turn it on in Pilot's Setup screen.")
    }

    fun findContacts(query: String, limit: Int = 8): List<Contact> {
        need(Manifest.permission.READ_CONTACTS, "read contacts")
        val cr = context.contentResolver
        val uri = Uri.withAppendedPath(ContactsContract.Contacts.CONTENT_FILTER_URI, Uri.encode(query.trim()))
        val found = ArrayList<Pair<Long, String>>()
        cr.query(uri, arrayOf(ContactsContract.Contacts._ID, ContactsContract.Contacts.DISPLAY_NAME_PRIMARY), null, null, null)?.use { c ->
            while (c.moveToNext() && found.size < limit) found += c.getLong(0) to (c.getString(1) ?: "")
        }
        return found.map { (id, name) ->
            val phones = ArrayList<Pair<String, String>>()
            cr.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                    ContactsContract.CommonDataKinds.Phone.TYPE,
                    ContactsContract.CommonDataKinds.Phone.LABEL,
                ),
                "${ContactsContract.CommonDataKinds.Phone.CONTACT_ID} = ?", arrayOf(id.toString()), null,
            )?.use { c ->
                while (c.moveToNext()) {
                    val number = c.getString(0) ?: continue
                    val type = ContactsContract.CommonDataKinds.Phone.getTypeLabel(context.resources, c.getInt(1), c.getString(2)).toString()
                    if (phones.none { digits(it.first) == digits(number) }) phones += number to type
                }
            }
            val emails = ArrayList<String>()
            cr.query(
                ContactsContract.CommonDataKinds.Email.CONTENT_URI,
                arrayOf(ContactsContract.CommonDataKinds.Email.ADDRESS),
                "${ContactsContract.CommonDataKinds.Email.CONTACT_ID} = ?", arrayOf(id.toString()), null,
            )?.use { c -> while (c.moveToNext()) c.getString(0)?.let { if (it !in emails) emails += it } }
            Contact(name, phones, emails)
        }
    }

    private fun digits(s: String) = s.filter { it.isDigit() }.takeLast(10)

    private fun looksLikeNumber(s: String) = s.count { it.isDigit() } >= 3 && s.all { it.isDigit() || it in "+-() .#*" }

    /** A phone number for "Mom", "+1 555 123 4567" or "Linda Smith"; asks Claude to check with the user when unclear. */
    fun resolve(to: String): Pair<String, String> {
        if (looksLikeNumber(to)) return nameFor(to) to to
        val matches = findContacts(to).filter { it.phones.isNotEmpty() }
        if (matches.isEmpty()) throw ToolError("No contact with a phone number matches \"$to\". Ask the user for the number, or try find_contacts with other words.")
        if (matches.size > 1) {
            val exact = matches.filter { it.name.equals(to, ignoreCase = true) }
            if (exact.size != 1) {
                throw ToolError("Several contacts match \"$to\": " + matches.joinToString { it.name } + ". Ask the user which one.")
            }
            return pick(exact[0])
        }
        return pick(matches[0])
    }

    private fun pick(c: Contact): Pair<String, String> {
        if (c.phones.size == 1) return c.name to c.phones[0].first
        val mobile = c.phones.filter { it.second.contains("mobile", ignoreCase = true) || it.second.contains("cell", ignoreCase = true) }
        if (mobile.size == 1) return c.name to mobile[0].first
        throw ToolError("${c.name} has several numbers: " + c.phones.joinToString { "${it.second} ${it.first}" } + ". Ask the user which one.")
    }

    /** The contact name for a number, or the number itself. */
    fun nameFor(number: String): String {
        if (!has(Manifest.permission.READ_CONTACTS)) return number
        val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number))
        return runCatching {
            context.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull() ?: number
    }

    private fun start(intent: Intent) {
        val s = PilotAccessibilityService.instance
        if (s != null) s.launch(intent) else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    val findContactsTool = tool(
        name = "find_contacts",
        description = "Look up contacts by name (or part of one): their phone numbers and email addresses.",
        schema = S.obj("query" to S.str("A name or part of one."), required = listOf("query")),
        step = { a -> "Looking up ${quote(a.str("query"))} in contacts" },
    ) { a, _ ->
        val list = withContext(Dispatchers.IO) { findContacts(a.need("query")) }
        if (list.isEmpty()) ToolResult.ok("No contacts match \"${a.str("query")}\".")
        else ToolResult.ok(
            list.joinToString("\n") { c ->
                c.name + ": " + (c.phones.joinToString { "${it.second} ${it.first}" }.ifEmpty { "no phone number" }) +
                    if (c.emails.isNotEmpty()) "; email " + c.emails.joinToString() else ""
            },
        )
    }

    val call = tool(
        name = "phone_call",
        description = "Phone calls: action=call rings a number or a contact by name; answer picks up a ringing " +
            "call; hang_up ends the current call. For calls through WhatsApp and similar apps, use the app instead.",
        schema = S.obj(
            "action" to S.str("What to do.", "call", "answer", "hang_up"),
            "to" to S.str("For call: a phone number, or a contact's name."),
            required = listOf("action"),
        ),
        observes = true,
        step = { a ->
            when (a.str("action")) {
                "answer" -> "Answering the call"
                "hang_up" -> "Hanging up"
                else -> "Calling ${a.str("to")}"
            }
        },
        approval = { a, _ ->
            when (a.str("action")) {
                "call" -> {
                    val (name, number) = withContext(Dispatchers.IO) { resolve(a.need("to")) }
                    if (name == number) "Call $number" else "Call $name ($number)"
                }
                "answer" -> "Answer the incoming call"
                else -> null
            }
        },
    ) { a, _ ->
        val telecom = context.getSystemService(TelecomManager::class.java)
        when (a.need("action")) {
            "call" -> {
                val (name, number) = withContext(Dispatchers.IO) { resolve(a.need("to")) }
                val direct = has(Manifest.permission.CALL_PHONE)
                start(Intent(if (direct) Intent.ACTION_CALL else Intent.ACTION_DIAL, Uri.fromParts("tel", number, null)))
                delay(1500)
                ToolResult.ok(if (direct) "Calling $name." else "Opened the dialer with $name's number: the Phone permission is off, so tap the call button.")
            }
            "answer" -> {
                need(Manifest.permission.ANSWER_PHONE_CALLS, "answer calls")
                @SuppressLint("MissingPermission")
                @Suppress("DEPRECATION")
                telecom.acceptRingingCall()
                ToolResult.ok("Answered.")
            }
            "hang_up" -> {
                need(Manifest.permission.ANSWER_PHONE_CALLS, "end calls")
                if (Build.VERSION.SDK_INT < 28) throw ToolError("Ending calls needs Android 9 or newer.")
                @SuppressLint("MissingPermission")
                @Suppress("DEPRECATION")
                val ended = telecom.endCall()
                if (ended) ToolResult.ok("Hung up.") else ToolResult.error("There was no call to end.")
            }
            else -> throw ToolError("action must be call, answer or hang_up.")
        }
    }

    val sendSms = tool(
        name = "send_sms",
        description = "Send a text message (SMS) to a phone number or a contact by name. For WhatsApp, " +
            "Telegram, Signal and the like, use the app itself instead.",
        schema = S.obj(
            "to" to S.str("A phone number, or a contact's name."),
            "message" to S.str("The message, exactly as it should be sent."),
            required = listOf("to", "message"),
        ),
        step = { a -> "Texting ${a.str("to")}" },
        approval = { a, _ ->
            val (name, number) = withContext(Dispatchers.IO) { resolve(a.need("to")) }
            "Text ${if (name == number) number else "$name ($number)"}: ${quote(a.text("message"), 120)}"
        },
    ) { a, _ ->
        val (name, number) = withContext(Dispatchers.IO) { resolve(a.need("to")) }
        val message = a.text("message") ?: throw ToolError("Missing \"message\".")
        if (!has(Manifest.permission.SEND_SMS)) {
            start(Intent(Intent.ACTION_SENDTO, Uri.fromParts("smsto", number, null)).putExtra("sms_body", message))
            delay(1500)
            return@tool ToolResult.ok("The SMS permission is off, so I opened Messages with the text ready. Use read_screen and tap its send button.")
        }
        val sms = if (Build.VERSION.SDK_INT >= 31) context.getSystemService(SmsManager::class.java) else @Suppress("DEPRECATION") SmsManager.getDefault()
        val parts = sms.divideMessage(message)
        if (parts.size > 1) sms.sendMultipartTextMessage(number, null, parts, null, null)
        else sms.sendTextMessage(number, null, message, null, null)
        ToolResult.ok("Sent the text to $name.")
    }

    val readMessages = tool(
        name = "read_messages",
        description = "Read recent text messages (SMS), newest first, optionally only those with one contact or number.",
        schema = S.obj(
            "with" to S.str("A contact's name or a number, to see only that conversation."),
            "limit" to S.int("How many messages, up to 30 (default 10)."),
        ),
        step = { a -> if (a.str("with") != null) "Reading texts with ${a.str("with")}" else "Reading recent texts" },
    ) { a, _ ->
        need(Manifest.permission.READ_SMS, "read text messages")
        val limit = (a.int("limit") ?: 10).coerceIn(1, 30)
        val with = a.str("with")
        val numbers: Set<String>? = with?.let { w ->
            if (looksLikeNumber(w)) setOf(digits(w))
            else withContext(Dispatchers.IO) { findContacts(w) }.flatMap { c -> c.phones.map { digits(it.first) } }.toSet()
                .ifEmpty { throw ToolError("No contact matches \"$w\".") }
        }
        val lines = withContext(Dispatchers.IO) {
            val out = ArrayList<String>()
            val names = HashMap<String, String>()
            context.contentResolver.query(
                Telephony.Sms.CONTENT_URI,
                arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE, Telephony.Sms.TYPE),
                null, null, "${Telephony.Sms.DATE} DESC",
            )?.use { c ->
                while (c.moveToNext() && out.size < limit) {
                    val address = c.getString(0) ?: continue
                    if (numbers != null && digits(address) !in numbers) continue
                    val body = (c.getString(1) ?: "").replace(Regex("\\s+"), " ").let { if (it.length > 400) it.take(399) + "…" else it }
                    val sent = c.getInt(3) == Telephony.Sms.MESSAGE_TYPE_SENT
                    val who = names.getOrPut(address) { nameFor(address) }
                    val time = DateUtils.getRelativeTimeSpanString(c.getLong(2), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS)
                    out += "$time · ${if (sent) "You to $who" else "From $who"}: $body"
                }
            }
            out
        }
        ToolResult.ok(if (lines.isEmpty()) "No text messages found." else lines.joinToString("\n"))
    }

    // ── Notifications ─────────────────────────────────────────────────────────────────────────────

    private fun listener() = PilotNotificationListener.instance ?: throw ToolError(
        "Notification access is off. Ask the user to allow it in Pilot's Setup screen.",
    )

    private fun notification(n: Int?) = listener().let { l ->
        val list = l.lastList.ifEmpty { l.current() }
        val i = n ?: throw ToolError("Which notification? Give its number from the list.")
        list.getOrNull(i - 1) ?: throw ToolError("There's no notification [$i]: list them again.")
    }

    val notifications = tool(
        name = "notifications",
        description = "The phone's notifications: action=list shows them numbered (newest first); reply answers " +
            "a message notification (WhatsApp, Messages, Gmail…) with text, without opening the app; dismiss " +
            "clears one; clear_all clears them all. Use open_notification to open one.",
        schema = S.obj(
            "action" to S.str("What to do.", "list", "reply", "dismiss", "clear_all"),
            "number" to S.int("The notification's number from the latest list (reply, dismiss)."),
            "text" to S.str("For reply: the reply, exactly."),
            required = listOf("action"),
        ),
        step = { a ->
            when (a.str("action")) {
                "reply" -> "Replying to a notification"
                "dismiss" -> "Dismissing a notification"
                "clear_all" -> "Clearing notifications"
                else -> "Reading notifications"
            }
        },
        approval = { a, _ ->
            when (a.str("action")) {
                "reply" -> {
                    val n = notification(a.int("number"))
                    "Reply to ${n.title.ifEmpty { n.app }} in ${n.app}: ${quote(a.text("text"), 120)}"
                }
                "clear_all" -> "Clear all notifications"
                else -> null
            }
        },
    ) { a, _ ->
        val l = listener()
        when (a.need("action")) {
            "list" -> {
                val list = l.current()
                l.lastList = list
                ToolResult.ok(if (list.isEmpty()) "No notifications." else list.mapIndexed { i, n -> "[${i + 1}] ${n.describe()}" }.joinToString("\n"))
            }
            "reply" -> {
                val n = notification(a.int("number"))
                val text = a.text("text") ?: throw ToolError("Missing \"text\".")
                val action = n.replyAction ?: throw ToolError("That notification can't be answered from here: use open_notification and reply in the app.")
                val inputs = action.remoteInputs ?: emptyArray()
                val results = Bundle().apply { inputs.forEach { putCharSequence(it.resultKey, text) } }
                val fill = Intent()
                RemoteInput.addResultsToIntent(inputs, fill, results)
                action.actionIntent.send(context, 0, fill)
                ToolResult.ok("Replied to ${n.title.ifEmpty { n.app }} in ${n.app}.")
            }
            "dismiss" -> {
                val n = notification(a.int("number"))
                l.cancelNotification(n.key)
                ToolResult.ok("Dismissed.")
            }
            "clear_all" -> {
                l.cancelAllNotifications()
                ToolResult.ok("Cleared all notifications that can be cleared.")
            }
            else -> throw ToolError("action must be list, reply, dismiss or clear_all.")
        }
    }

    val openNotification = tool(
        name = "open_notification",
        description = "Open a notification (as if tapped), by its number from the latest notifications list.",
        schema = S.obj("number" to S.int("The notification's number."), required = listOf("number")),
        observes = true,
        step = { "Opening a notification" },
    ) { a, _ ->
        val n = notification(a.needInt("number"))
        if (!PilotNotificationListener.open(context, n)) throw ToolError("That notification doesn't open anything.")
        delay(1200)
        PilotAccessibilityService.instance?.awaitIdle(maxMs = 4000)
        ToolResult.ok("Opened the notification from ${n.app}.")
    }

    fun all(): List<Tool> = listOf(call, sendSms, readMessages, findContactsTool, notifications, openNotification)

    companion object {
        fun ago(time: Long): String =
            DateUtils.getRelativeTimeSpanString(time, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
    }
}
