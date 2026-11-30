package com.cbantoine.pilot.phone

import android.Manifest
import android.app.NotificationManager
import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.cbantoine.pilot.PilotApp

/** Everything Pilot can be given access to, whether it has it, and where the user grants it. */
object Access {
    enum class Kind { KEY, RUNTIME, SPECIAL }

    class Item(
        val id: String,
        val title: String,
        val why: String,
        val kind: Kind,
        val required: Boolean,
        /** Runtime permissions this item asks for together. */
        val permissions: List<String> = emptyList(),
        val granted: Boolean,
        /** The settings screen to open for special access. */
        val settings: Intent? = null,
    )

    fun items(context: Context): List<Item> {
        fun has(p: String) = ContextCompat.checkSelfPermission(context, p) == PackageManager.PERMISSION_GRANTED
        fun all(ps: List<String>) = ps.all(::has)
        val pkg = Uri.fromParts("package", context.packageName, null)
        val list = ArrayList<Item>()
        list += Item(
            "key", "Claude API key", "Pilot thinks with Claude, using your own key from console.anthropic.com.",
            Kind.KEY, required = true, granted = PilotApp.controller(context).store.apiKey() != null,
        )
        list += Item(
            "screen", "See and use the screen",
            "Lets Pilot read what's on screen and tap, type and scroll in any app. Android → Accessibility → Pilot.",
            Kind.SPECIAL, required = true, granted = PilotAccessibilityService.instance != null || accessibilityOn(context),
            settings = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS),
        )
        val mic = listOf(Manifest.permission.RECORD_AUDIO)
        list += Item("mic", "Microphone", "For voice commands.", Kind.RUNTIME, required = false, permissions = mic, granted = all(mic))
        if (Build.VERSION.SDK_INT >= 33) {
            val post = listOf(Manifest.permission.POST_NOTIFICATIONS)
            list += Item("post", "Show notifications", "The \"Pilot is working\" notification with its Stop button.", Kind.RUNTIME, false, post, all(post))
        }
        list += Item(
            "listener", "Read and answer notifications",
            "So Pilot can read your notifications aloud, reply to messages and clear them.",
            Kind.SPECIAL, required = false, granted = PilotNotificationListener.instance != null || listenerOn(context),
            settings = if (Build.VERSION.SDK_INT >= 30) {
                Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                    .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, ComponentName(context, PilotNotificationListener::class.java).flattenToString())
            } else {
                Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")
            },
        )
        val contacts = listOf(Manifest.permission.READ_CONTACTS)
        list += Item("contacts", "Contacts", "To call and text people by name.", Kind.RUNTIME, false, contacts, all(contacts))
        val phone = listOf(Manifest.permission.CALL_PHONE, Manifest.permission.ANSWER_PHONE_CALLS, Manifest.permission.READ_PHONE_STATE)
        list += Item("phone", "Phone calls", "To place, answer and end calls.", Kind.RUNTIME, false, phone, all(phone))
        val sms = listOf(Manifest.permission.SEND_SMS, Manifest.permission.READ_SMS)
        list += Item("sms", "Text messages", "To send and read SMS.", Kind.RUNTIME, false, sms, all(sms))
        val cal = listOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
        list += Item("calendar", "Calendar", "To read your schedule and add events.", Kind.RUNTIME, false, cal, all(cal))
        val loc = listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        list += Item("location", "Location", "To answer \"where am I\" and find things nearby.", Kind.RUNTIME, false, loc, all(loc))
        list += Item(
            "write_settings", "Change system settings", "For brightness, auto-rotate and the screen timeout.",
            Kind.SPECIAL, false, granted = Settings.System.canWrite(context),
            settings = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, pkg),
        )
        val nm = context.getSystemService(NotificationManager::class.java)
        list += Item(
            "dnd", "Do Not Disturb", "To switch Do Not Disturb and silent mode on and off.",
            Kind.SPECIAL, false, granted = nm.isNotificationPolicyAccessGranted,
            settings = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS),
        )
        val pm = context.getSystemService(PowerManager::class.java)
        list += Item(
            "battery", "Run without battery limits", "So Android doesn't pause Pilot in the middle of a task.",
            Kind.SPECIAL, false, granted = pm.isIgnoringBatteryOptimizations(context.packageName),
            settings = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg),
        )
        list += Item(
            "assistant", "Pilot as your assistant (optional)",
            "Long-press the power or home button to talk to Pilot. Choose Pilot under Digital assistant app. This replaces Google's assistant for that gesture.",
            Kind.SPECIAL, false, granted = isAssistant(context),
            settings = Intent(Settings.ACTION_VOICE_INPUT_SETTINGS),
        )
        return list
    }

    /** Every runtime permission Pilot can use, to ask for them all at once. */
    fun allRuntime(context: Context): List<String> = items(context).flatMap { it.permissions }.distinct()

    fun accessibilityOn(context: Context): Boolean {
        val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        val me = ComponentName(context, PilotAccessibilityService::class.java)
        return enabled.split(':').any { ComponentName.unflattenFromString(it) == me }
    }

    private fun listenerOn(context: Context): Boolean {
        val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
        val me = ComponentName(context, PilotNotificationListener::class.java)
        return enabled.split(':').any { ComponentName.unflattenFromString(it) == me }
    }

    private fun isAssistant(context: Context): Boolean = if (Build.VERSION.SDK_INT >= 29) {
        runCatching { context.getSystemService(RoleManager::class.java).isRoleHeld(RoleManager.ROLE_ASSISTANT) }.getOrDefault(false)
    } else {
        Settings.Secure.getString(context.contentResolver, "assistant")?.contains(context.packageName) == true
    }

    /** Opens Pilot's App info, where Android 13+ hides "Allow restricted settings" for sideloaded apps. */
    fun appInfo(context: Context): Intent =
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
}
