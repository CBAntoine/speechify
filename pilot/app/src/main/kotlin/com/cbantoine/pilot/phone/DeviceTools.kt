package com.cbantoine.pilot.phone

import android.Manifest
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.NotificationManager
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.MediaStore
import android.provider.Settings
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import com.cbantoine.pilot.agent.AppMatcher
import com.cbantoine.pilot.agent.S
import com.cbantoine.pilot.agent.Tool
import com.cbantoine.pilot.agent.ToolError
import com.cbantoine.pilot.agent.ToolResult
import com.cbantoine.pilot.agent.quote
import com.cbantoine.pilot.agent.tool
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import kotlin.coroutines.resume
import kotlin.math.roundToInt

/** Volume, brightness, flashlight, Do Not Disturb, alarms, calendar, location, links, settings pages. */
class DeviceTools(private val context: Context, private val screenTools: ScreenTools) {
    private val audio get() = context.getSystemService(AudioManager::class.java)

    private fun has(permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    private fun start(intent: Intent) {
        val s = PilotAccessibilityService.instance
        try {
            if (s != null) s.launch(intent) else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: ActivityNotFoundException) {
            throw ToolError("No app on this phone handles that.")
        }
    }

    private suspend fun settle() {
        delay(800)
        PilotAccessibilityService.instance?.awaitIdle(maxMs = 4000)
    }

    // ── Settings Android lets an app change directly ──────────────────────────────────────────────

    val control = tool(
        name = "device_control",
        description = "Change a phone setting directly: volume (value 0-100, up, down, max, mute, unmute; stream " +
            "media, ring, alarm, notification or call), ringer_mode (normal, vibrate, silent), do_not_disturb " +
            "(on, off, alarms_only), brightness (0-100, up, down, auto), flashlight (on, off), auto_rotate " +
            "(on, off), screen_timeout (seconds), media (play, pause, play_pause, next, previous, stop). " +
            "Wi-Fi, Bluetooth, mobile data, airplane mode, hotspot, location, NFC, dark mode and battery saver " +
            "can't be switched by apps directly: use open_settings and tap the switch.",
        schema = S.obj(
            "setting" to S.str(
                "What to change.", "volume", "ringer_mode", "do_not_disturb", "brightness", "flashlight",
                "auto_rotate", "screen_timeout", "media",
            ),
            "value" to S.str("The new value, as listed above."),
            "stream" to S.str("For volume: which one (default media).", "media", "ring", "alarm", "notification", "call"),
            required = listOf("setting", "value"),
        ),
        step = { a -> "Setting ${a.str("setting")?.replace('_', ' ')} to ${a.str("value")}" },
    ) { a, _ ->
        val value = a.need("value").lowercase(Locale.ROOT)
        when (a.need("setting")) {
            "volume" -> volume(value, a.str("stream") ?: "media")
            "ringer_mode" -> ringer(value)
            "do_not_disturb" -> dnd(value)
            "brightness" -> brightness(value)
            "flashlight" -> flashlight(value)
            "auto_rotate" -> systemSetting(Settings.System.ACCELEROMETER_ROTATION, if (on(value)) 1 else 0, "Auto-rotate ${if (on(value)) "on" else "off"}.")
            "screen_timeout" -> {
                val seconds = value.filter { it.isDigit() }.toIntOrNull() ?: throw ToolError("Give the timeout in seconds.")
                systemSetting(Settings.System.SCREEN_OFF_TIMEOUT, seconds.coerceIn(15, 1800) * 1000, "Screen timeout set to $seconds seconds.")
            }
            "media" -> media(value)
            else -> throw ToolError("Unknown setting \"${a.str("setting")}\".")
        }
    }

    private fun on(v: String) = v in setOf("on", "true", "yes", "1", "enable", "enabled")

    private fun volume(value: String, streamName: String): ToolResult {
        val stream = when (streamName) {
            "ring" -> AudioManager.STREAM_RING
            "alarm" -> AudioManager.STREAM_ALARM
            "notification" -> AudioManager.STREAM_NOTIFICATION
            "call" -> AudioManager.STREAM_VOICE_CALL
            else -> AudioManager.STREAM_MUSIC
        }
        val max = audio.getStreamMaxVolume(stream)
        try {
            when (value) {
                "up", "louder" -> audio.adjustStreamVolume(stream, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                "down", "quieter" -> audio.adjustStreamVolume(stream, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                "mute" -> audio.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI)
                "unmute" -> audio.adjustStreamVolume(stream, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI)
                "max", "maximum", "full" -> audio.setStreamVolume(stream, max, AudioManager.FLAG_SHOW_UI)
                else -> {
                    val pct = value.filter { it.isDigit() }.toIntOrNull() ?: throw ToolError("Volume is 0-100, up, down, max, mute or unmute.")
                    audio.setStreamVolume(stream, (max * pct.coerceIn(0, 100) / 100.0).roundToInt(), AudioManager.FLAG_SHOW_UI)
                }
            }
        } catch (e: SecurityException) {
            throw ToolError("Android won't change that volume while Do Not Disturb is on, unless Pilot has Do Not Disturb access (Setup screen).")
        }
        val now = (audio.getStreamVolume(stream) * 100.0 / max).roundToInt()
        return ToolResult.ok("$streamName volume is now $now%.")
    }

    private fun ringer(value: String): ToolResult {
        val mode = when (value) {
            "normal", "ring", "sound", "on" -> AudioManager.RINGER_MODE_NORMAL
            "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
            "silent", "mute", "off" -> AudioManager.RINGER_MODE_SILENT
            else -> throw ToolError("Ringer mode is normal, vibrate or silent.")
        }
        try {
            audio.ringerMode = mode
        } catch (e: SecurityException) {
            throw ToolError("Android needs Pilot to have Do Not Disturb access for that (Setup screen).")
        }
        return ToolResult.ok("Ringer set to $value.")
    }

    private fun dnd(value: String): ToolResult {
        val nm = context.getSystemService(NotificationManager::class.java)
        if (!nm.isNotificationPolicyAccessGranted) throw ToolError("Pilot doesn't have Do Not Disturb access. Ask the user to allow it in Pilot's Setup screen.")
        val filter = when (value) {
            "on", "priority", "true" -> NotificationManager.INTERRUPTION_FILTER_PRIORITY
            "alarms_only", "alarms" -> NotificationManager.INTERRUPTION_FILTER_ALARMS
            "total_silence", "none" -> NotificationManager.INTERRUPTION_FILTER_NONE
            "off", "false" -> NotificationManager.INTERRUPTION_FILTER_ALL
            else -> throw ToolError("Do Not Disturb is on, off or alarms_only.")
        }
        nm.setInterruptionFilter(filter)
        return ToolResult.ok(if (filter == NotificationManager.INTERRUPTION_FILTER_ALL) "Do Not Disturb is off." else "Do Not Disturb is on.")
    }

    private fun requireWriteSettings() {
        if (!Settings.System.canWrite(context)) throw ToolError("Pilot isn't allowed to change system settings. Ask the user to allow \"Modify system settings\" in Pilot's Setup screen.")
    }

    private fun systemSetting(name: String, value: Int, done: String): ToolResult {
        requireWriteSettings()
        Settings.System.putInt(context.contentResolver, name, value)
        return ToolResult.ok(done)
    }

    private fun brightness(value: String): ToolResult {
        requireWriteSettings()
        val cr = context.contentResolver
        if (value == "auto" || value == "automatic") {
            Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC)
            return ToolResult.ok("Brightness is automatic.")
        }
        val current = Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS, 128)
        val target = when (value) {
            "up", "brighter" -> (current + 51).coerceAtMost(255)
            "down", "dimmer", "darker" -> (current - 51).coerceAtLeast(5)
            "max", "maximum", "full" -> 255
            "min", "minimum" -> 5
            else -> {
                val pct = value.filter { it.isDigit() }.toIntOrNull() ?: throw ToolError("Brightness is 0-100, up, down or auto.")
                (pct.coerceIn(0, 100) * 255 / 100).coerceAtLeast(3)
            }
        }
        Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
        Settings.System.putInt(cr, Settings.System.SCREEN_BRIGHTNESS, target)
        return ToolResult.ok("Brightness set to ${target * 100 / 255}%.")
    }

    private fun flashlight(value: String): ToolResult {
        val cm = context.getSystemService(CameraManager::class.java)
        val id = cm.cameraIdList.firstOrNull { id ->
            val c = cm.getCameraCharacteristics(id)
            c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true &&
                c.get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
        } ?: cm.cameraIdList.firstOrNull { cm.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true }
            ?: throw ToolError("This phone has no flashlight.")
        val turnOn = on(value)
        cm.setTorchMode(id, turnOn)
        return ToolResult.ok("Flashlight ${if (turnOn) "on" else "off"}.")
    }

    private fun media(value: String): ToolResult {
        val code = when (value) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "play_pause", "toggle", "resume" -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            "next", "skip" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous", "back" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            "stop" -> KeyEvent.KEYCODE_MEDIA_STOP
            else -> throw ToolError("media is play, pause, play_pause, next, previous or stop.")
        }
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        return ToolResult.ok("Sent $value to the media player.")
    }

    // ── What state the phone is in ────────────────────────────────────────────────────────────────

    /** One line for the context block of every command. */
    fun summary(): String {
        val parts = ArrayList<String>()
        battery()?.let { parts += it }
        network()?.let { parts += it }
        runCatching {
            val nm = context.getSystemService(NotificationManager::class.java)
            if (nm.currentInterruptionFilter > NotificationManager.INTERRUPTION_FILTER_ALL) parts += "Do Not Disturb on"
        }
        runCatching {
            when (audio.ringerMode) {
                AudioManager.RINGER_MODE_SILENT -> parts += "ringer silent"
                AudioManager.RINGER_MODE_VIBRATE -> parts += "ringer on vibrate"
            }
        }
        if (context.getSystemService(KeyguardManager::class.java).isKeyguardLocked) parts += "LOCKED (the user must unlock it)"
        return parts.joinToString(" · ")
    }

    private fun battery(): String? = runCatching {
        val bm = context.getSystemService(BatteryManager::class.java)
        val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        "battery $pct%" + if (bm.isCharging) " (charging)" else ""
    }.getOrNull()

    private fun network(): String? = runCatching {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        when {
            Settings.Global.getInt(context.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) == 1 -> "airplane mode on"
            caps == null -> "offline"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "on Wi-Fi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "on mobile data"
            else -> "online"
        }
    }.getOrNull()

    val status = tool(
        name = "device_status",
        description = "The phone's state: battery, network, volumes, ringer, Do Not Disturb, brightness, storage, model and Android version.",
        schema = S.obj(),
        step = { "Checking the phone's status" },
    ) { _, _ ->
        val lines = ArrayList<String>()
        lines += "${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}"
        battery()?.let { lines += it }
        network()?.let { lines += it }
        fun pct(stream: Int) = runCatching { (audio.getStreamVolume(stream) * 100.0 / audio.getStreamMaxVolume(stream)).roundToInt() }.getOrDefault(-1)
        lines += "volume: media ${pct(AudioManager.STREAM_MUSIC)}%, ring ${pct(AudioManager.STREAM_RING)}%, alarm ${pct(AudioManager.STREAM_ALARM)}%"
        lines += "ringer: " + when (audio.ringerMode) {
            AudioManager.RINGER_MODE_SILENT -> "silent"
            AudioManager.RINGER_MODE_VIBRATE -> "vibrate"
            else -> "normal"
        }
        runCatching {
            val f = context.getSystemService(NotificationManager::class.java).currentInterruptionFilter
            lines += "Do Not Disturb: " + if (f > NotificationManager.INTERRUPTION_FILTER_ALL) "on" else "off"
        }
        runCatching {
            val cr = context.contentResolver
            val auto = Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS_MODE) == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC
            lines += "brightness: " + if (auto) "automatic" else "${Settings.System.getInt(cr, Settings.System.SCREEN_BRIGHTNESS) * 100 / 255}%"
        }
        runCatching {
            val st = StatFs(Environment.getDataDirectory().path)
            lines += "storage free: %.1f of %.1f GB".format(st.availableBytes / 1e9, st.totalBytes / 1e9)
        }
        ToolResult.ok(lines.joinToString("\n"))
    }

    // ── Settings pages, for what apps can't switch themselves ─────────────────────────────────────

    val openSettings = tool(
        name = "open_settings",
        description = "Open a page of the phone's Settings (or a quick panel), then tap what's needed on it. " +
            "Use for Wi-Fi, Bluetooth, mobile data, airplane mode, hotspot, location, NFC, dark mode, battery " +
            "saver and anything else apps can't switch directly. app_details and app_notifications need app.",
        schema = S.obj(
            "page" to S.str(
                "Which page.", "main", "wifi", "bluetooth", "internet", "airplane_mode", "hotspot", "location", "nfc",
                "display", "dark_mode", "sound", "volume_panel", "battery", "battery_saver", "storage", "apps",
                "app_details", "app_notifications", "notifications", "do_not_disturb", "accessibility", "privacy",
                "security", "date_time", "language", "keyboard", "developer", "about", "default_apps",
                "data_usage", "vpn", "accounts", "cast",
            ),
            "app" to S.str("For app_details and app_notifications: the app's name or package."),
            required = listOf("page"),
        ),
        observes = true,
        step = { a -> "Opening ${a.str("page")?.replace('_', ' ')} settings" },
    ) { a, _ ->
        val page = a.need("page")
        val candidates = settingsIntents(page, a.str("app"))
        var opened = false
        for (intent in candidates) {
            try {
                start(intent)
                opened = true
                break
            } catch (_: ToolError) {
            } catch (_: ActivityNotFoundException) {
            } catch (_: SecurityException) {
            }
        }
        if (!opened) throw ToolError("This phone doesn't have that settings page. Try open_settings with page=main.")
        settle()
        ToolResult.ok("Opened ${page.replace('_', ' ')} settings.")
    }

    private fun appPackage(name: String?): String {
        val q = name ?: throw ToolError("Say which app.")
        return AppMatcher.best(q, screenTools.launcherApps())?.packageName
            ?: if (q.contains('.')) q else throw ToolError("No app called \"$q\".")
    }

    private fun settingsIntents(page: String, app: String?): List<Intent> {
        fun i(action: String) = Intent(action)
        val panel = Build.VERSION.SDK_INT >= 29
        return when (page) {
            "wifi" -> listOfNotNull(if (panel) i(Settings.Panel.ACTION_WIFI) else null, i(Settings.ACTION_WIFI_SETTINGS))
            "internet" -> listOfNotNull(if (panel) i(Settings.Panel.ACTION_INTERNET_CONNECTIVITY) else null, i(Settings.ACTION_WIRELESS_SETTINGS))
            "bluetooth" -> listOf(i(Settings.ACTION_BLUETOOTH_SETTINGS))
            "airplane_mode" -> listOf(i(Settings.ACTION_AIRPLANE_MODE_SETTINGS))
            "hotspot" -> listOf(i("android.settings.TETHER_SETTINGS"), i(Settings.ACTION_WIRELESS_SETTINGS))
            "location" -> listOf(i(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
            "nfc" -> listOfNotNull(if (panel) i(Settings.Panel.ACTION_NFC) else null, i(Settings.ACTION_NFC_SETTINGS))
            "display" -> listOf(i(Settings.ACTION_DISPLAY_SETTINGS))
            "dark_mode" -> listOf(i("android.settings.DARK_THEME_SETTINGS"), i(Settings.ACTION_DISPLAY_SETTINGS))
            "sound" -> listOf(i(Settings.ACTION_SOUND_SETTINGS))
            "volume_panel" -> listOfNotNull(if (panel) i(Settings.Panel.ACTION_VOLUME) else null, i(Settings.ACTION_SOUND_SETTINGS))
            "battery" -> listOf(i(Intent.ACTION_POWER_USAGE_SUMMARY), i(Settings.ACTION_BATTERY_SAVER_SETTINGS))
            "battery_saver" -> listOf(i(Settings.ACTION_BATTERY_SAVER_SETTINGS))
            "storage" -> listOf(i(Settings.ACTION_INTERNAL_STORAGE_SETTINGS))
            "apps" -> listOf(i(Settings.ACTION_MANAGE_APPLICATIONS_SETTINGS), i(Settings.ACTION_APPLICATION_SETTINGS))
            "app_details" -> listOf(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", appPackage(app), null)))
            "app_notifications" -> listOf(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, appPackage(app)),
            )
            "notifications" -> listOf(i("android.settings.NOTIFICATION_SETTINGS"), i(Settings.ACTION_SETTINGS))
            "do_not_disturb" -> listOf(i("android.settings.ZEN_MODE_SETTINGS"), i(Settings.ACTION_SOUND_SETTINGS))
            "accessibility" -> listOf(i(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            "privacy" -> listOf(i(Settings.ACTION_PRIVACY_SETTINGS))
            "security" -> listOf(i(Settings.ACTION_SECURITY_SETTINGS))
            "date_time" -> listOf(i(Settings.ACTION_DATE_SETTINGS))
            "language" -> listOf(i(Settings.ACTION_LOCALE_SETTINGS))
            "keyboard" -> listOf(i(Settings.ACTION_INPUT_METHOD_SETTINGS))
            "developer" -> listOf(i(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
            "about" -> listOf(i(Settings.ACTION_DEVICE_INFO_SETTINGS))
            "default_apps" -> listOf(i(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))
            "data_usage" -> listOfNotNull(if (Build.VERSION.SDK_INT >= 28) i(Settings.ACTION_DATA_USAGE_SETTINGS) else null, i(Settings.ACTION_WIRELESS_SETTINGS))
            "vpn" -> listOf(i(Settings.ACTION_VPN_SETTINGS))
            "accounts" -> listOf(i(Settings.ACTION_SYNC_SETTINGS))
            "cast" -> listOf(i(Settings.ACTION_CAST_SETTINGS))
            else -> listOf(i(Settings.ACTION_SETTINGS))
        }
    }

    // ── Alarms and timers ─────────────────────────────────────────────────────────────────────────

    val setAlarm = tool(
        name = "set_alarm",
        description = "Set an alarm in the clock app. days repeats it weekly (mon, tue, wed, thu, fri, sat, sun).",
        schema = S.obj(
            "hour" to S.int("Hour, 0-23."),
            "minute" to S.int("Minute, 0-59."),
            "label" to S.str("What the alarm is for."),
            "days" to S.strList("Days to repeat on, e.g. [\"mon\",\"fri\"]. Leave out for once."),
            required = listOf("hour", "minute"),
        ),
        step = { a -> "Setting an alarm for %02d:%02d".format(a.int("hour") ?: 0, a.int("minute") ?: 0) },
    ) { a, _ ->
        val hour = a.needInt("hour").coerceIn(0, 23)
        val minute = a.needInt("minute").coerceIn(0, 59)
        val intent = Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, hour)
            .putExtra(AlarmClock.EXTRA_MINUTES, minute)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        a.str("label")?.let { intent.putExtra(AlarmClock.EXTRA_MESSAGE, it) }
        val days = a.list("days").mapNotNull { dayOf(it) }
        if (days.isNotEmpty()) intent.putExtra(AlarmClock.EXTRA_DAYS, ArrayList(days))
        start(intent)
        ToolResult.ok("Alarm set for %02d:%02d%s.".format(hour, minute, if (days.isNotEmpty()) ", repeating" else ""))
    }

    private fun dayOf(s: String): Int? = when (s.trim().lowercase().take(3)) {
        "mon" -> Calendar.MONDAY
        "tue" -> Calendar.TUESDAY
        "wed" -> Calendar.WEDNESDAY
        "thu" -> Calendar.THURSDAY
        "fri" -> Calendar.FRIDAY
        "sat" -> Calendar.SATURDAY
        "sun" -> Calendar.SUNDAY
        else -> null
    }

    val setTimer = tool(
        name = "set_timer",
        description = "Start a countdown timer in the clock app.",
        schema = S.obj(
            "seconds" to S.int("Length in seconds (5 minutes = 300)."),
            "label" to S.str("What the timer is for."),
            required = listOf("seconds"),
        ),
        step = { a -> "Starting a ${(a.int("seconds") ?: 0) / 60} min timer" },
    ) { a, _ ->
        val seconds = a.needInt("seconds").coerceIn(1, 86_399)
        val intent = Intent(AlarmClock.ACTION_SET_TIMER)
            .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        a.str("label")?.let { intent.putExtra(AlarmClock.EXTRA_MESSAGE, it) }
        start(intent)
        ToolResult.ok("Timer started for ${seconds / 60} min ${seconds % 60} s.")
    }

    // ── Calendar ──────────────────────────────────────────────────────────────────────────────────

    val calendar = tool(
        name = "calendar",
        description = "The phone's calendars: action=list shows events from today for the next days; action=add " +
            "creates an event. Times are local, as 2026-12-01T15:30 (or just 2026-12-01 for all day).",
        schema = S.obj(
            "action" to S.str("What to do.", "list", "add"),
            "days" to S.int("For list: how many days from today (default 1)."),
            "title" to S.str("For add: the event's title."),
            "start" to S.str("For add: when it starts, e.g. 2026-12-01T15:30."),
            "end" to S.str("For add: when it ends (default one hour after start)."),
            "location" to S.str("For add: where."),
            "notes" to S.str("For add: a description."),
            required = listOf("action"),
        ),
        step = { a -> if (a.str("action") == "add") "Adding ${quote(a.str("title"))} to the calendar" else "Checking the calendar" },
    ) { a, _ ->
        when (a.need("action")) {
            "list" -> withContext(Dispatchers.IO) { listEvents((a.int("days") ?: 1).coerceIn(1, 31)) }
            "add" -> withContext(Dispatchers.IO) { addEvent(a.need("title"), a.need("start"), a.str("end"), a.str("location"), a.str("notes")) }
            else -> throw ToolError("action must be list or add.")
        }
    }

    private fun listEvents(days: Int): ToolResult {
        if (!has(Manifest.permission.READ_CALENDAR)) throw ToolError("The Calendar permission is off (Setup screen).")
        val zone = ZoneId.systemDefault()
        val from = LocalDate.now().atStartOfDay(zone).toInstant().toEpochMilli()
        val to = LocalDate.now().plusDays(days.toLong()).atStartOfDay(zone).toInstant().toEpochMilli()
        val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also {
            android.content.ContentUris.appendId(it, from)
            android.content.ContentUris.appendId(it, to)
        }.build()
        val fmt = DateTimeFormatter.ofPattern("EEE d MMM HH:mm", Locale.getDefault())
        val day = DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault())
        val lines = ArrayList<String>()
        context.contentResolver.query(
            uri,
            arrayOf(
                CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END,
                CalendarContract.Instances.ALL_DAY, CalendarContract.Instances.EVENT_LOCATION,
            ),
            null, null, "${CalendarContract.Instances.BEGIN} ASC",
        )?.use { c ->
            while (c.moveToNext() && lines.size < 50) {
                val allDay = c.getInt(3) == 1
                val begin = c.getLong(1)
                val end = c.getLong(2)
                val title = c.getString(0) ?: "(no title)"
                val where = c.getString(4)?.takeIf { it.isNotBlank() }?.let { " at $it" } ?: ""
                lines += if (allDay) {
                    val d = java.time.Instant.ofEpochMilli(begin).atZone(ZoneOffset.UTC).toLocalDate()
                    "${day.format(d)} (all day): $title$where"
                } else {
                    val b = java.time.Instant.ofEpochMilli(begin).atZone(zone)
                    val e = java.time.Instant.ofEpochMilli(end).atZone(zone)
                    "${fmt.format(b)}–${DateTimeFormatter.ofPattern("HH:mm").format(e)}: $title$where"
                }
            }
        }
        return ToolResult.ok(if (lines.isEmpty()) "No events in the next $days day(s)." else lines.joinToString("\n"))
    }

    private fun addEvent(title: String, start: String, end: String?, location: String?, notes: String?): ToolResult {
        if (!has(Manifest.permission.WRITE_CALENDAR)) throw ToolError("The Calendar permission is off (Setup screen).")
        val zone = ZoneId.systemDefault()
        val allDay = !start.contains('T')
        val (begin, finish) = try {
            if (allDay) {
                val d = LocalDate.parse(start.take(10))
                val e = end?.let { LocalDate.parse(it.take(10)) } ?: d
                d.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli() to e.plusDays(1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
            } else {
                val s = LocalDateTime.parse(start.take(16))
                val e = end?.let { LocalDateTime.parse(it.take(16)) } ?: s.plusHours(1)
                s.atZone(zone).toInstant().toEpochMilli() to e.atZone(zone).toInstant().toEpochMilli()
            }
        } catch (e: Exception) {
            throw ToolError("Couldn't read the time \"$start\": use 2026-12-01T15:30.")
        }
        val (calendarId, calendarName) = writableCalendar() ?: throw ToolError("There's no calendar on this phone that events can be added to.")
        val values = ContentValues().apply {
            put(CalendarContract.Events.CALENDAR_ID, calendarId)
            put(CalendarContract.Events.TITLE, title)
            put(CalendarContract.Events.DTSTART, begin)
            put(CalendarContract.Events.DTEND, finish)
            put(CalendarContract.Events.ALL_DAY, if (allDay) 1 else 0)
            put(CalendarContract.Events.EVENT_TIMEZONE, if (allDay) "UTC" else TimeZone.getDefault().id)
            location?.let { put(CalendarContract.Events.EVENT_LOCATION, it) }
            notes?.let { put(CalendarContract.Events.DESCRIPTION, it) }
        }
        context.contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
            ?: throw ToolError("The calendar didn't take the event.")
        return ToolResult.ok("Added \"$title\" to $calendarName.")
    }

    private fun writableCalendar(): Pair<Long, String>? {
        context.contentResolver.query(
            CalendarContract.Calendars.CONTENT_URI,
            arrayOf(
                CalendarContract.Calendars._ID, CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
                CalendarContract.Calendars.IS_PRIMARY, CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
                CalendarContract.Calendars.VISIBLE,
            ),
            null, null, null,
        )?.use { c ->
            var best: Pair<Long, String>? = null
            var bestScore = -1
            while (c.moveToNext()) {
                if (c.getInt(3) < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) continue
                val score = (if (c.getInt(2) == 1) 2 else 0) + (if (c.getInt(4) == 1) 1 else 0)
                if (score > bestScore) {
                    bestScore = score
                    best = c.getLong(0) to (c.getString(1) ?: "your calendar")
                }
            }
            return best
        }
        return null
    }

    // ── Links, search, maps, music ────────────────────────────────────────────────────────────────

    val openUrl = tool(
        name = "open_url",
        description = "Open a web address (or another link such as a maps or app link) in the app that handles it.",
        schema = S.obj("url" to S.str("The address, e.g. https://example.com."), required = listOf("url")),
        observes = true,
        step = { a -> "Opening ${a.str("url")}" },
    ) { a, _ ->
        var url = a.need("url")
        if (!url.contains("://") && !url.startsWith("mailto:") && !url.startsWith("geo:")) url = "https://$url"
        val scheme = Uri.parse(url).scheme?.lowercase()
        if (scheme in setOf("file", "content", "javascript", "intent")) throw ToolError("Pilot only opens web and app links.")
        start(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE))
        settle()
        ToolResult.ok("Opened $url.")
    }

    val webSearch = tool(
        name = "web_search",
        description = "Search the web on the phone (opens the results in the browser or search app).",
        schema = S.obj("query" to S.str("What to search for."), required = listOf("query")),
        observes = true,
        step = { a -> "Searching the web for ${quote(a.str("query"))}" },
    ) { a, _ ->
        val q = a.need("query")
        try {
            start(Intent(Intent.ACTION_WEB_SEARCH).putExtra(SearchManager.QUERY, q))
        } catch (_: ToolError) {
            start(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=" + Uri.encode(q))))
        }
        settle()
        ToolResult.ok("Searched for \"$q\".")
    }

    val navigate = tool(
        name = "navigate",
        description = "Get directions to a place in the maps app, and start navigation.",
        schema = S.obj(
            "destination" to S.str("An address, a place name, or \"home\"/\"work\" as the maps app knows them."),
            "mode" to S.str("How to travel (default driving).", "driving", "walking", "bicycling", "transit"),
            required = listOf("destination"),
        ),
        observes = true,
        step = { a -> "Getting directions to ${a.str("destination")}" },
    ) { a, _ ->
        val mode = a.str("mode") ?: "driving"
        val uri = Uri.parse(
            "https://www.google.com/maps/dir/?api=1&destination=" + Uri.encode(a.need("destination")) +
                "&travelmode=" + mode + if (mode != "transit") "&dir_action=navigate" else "",
        )
        start(Intent(Intent.ACTION_VIEW, uri))
        settle()
        ToolResult.ok("Opened directions to ${a.str("destination")}.")
    }

    val playMusic = tool(
        name = "play_music",
        description = "Play a song, artist, album, playlist or podcast by asking a music app to find and play it " +
            "(Spotify, YouTube Music and most others accept this). Name the app if the user did.",
        schema = S.obj(
            "query" to S.str("What to play, e.g. \"Bohemian Rhapsody by Queen\"."),
            "app" to S.str("The music app to use, if the user said one."),
            required = listOf("query"),
        ),
        observes = true,
        step = { a -> "Playing ${quote(a.str("query"))}" },
    ) { a, _ ->
        val intent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH)
            .putExtra(SearchManager.QUERY, a.need("query"))
            .putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
        a.str("app")?.let { intent.setPackage(appPackage(it)) }
        start(intent)
        settle()
        ToolResult.ok("Asked ${a.str("app") ?: "the music app"} to play \"${a.str("query")}\". Check the screen to see what started.")
    }

    // ── Location ──────────────────────────────────────────────────────────────────────────────────

    val location = tool(
        name = "get_location",
        description = "Where the phone is now: coordinates, the nearest address, and a maps link.",
        schema = S.obj(),
        step = { "Finding where you are" },
    ) { _, _ ->
        if (!has(Manifest.permission.ACCESS_FINE_LOCATION) && !has(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            throw ToolError("The Location permission is off (Setup screen).")
        }
        val loc = currentLocation() ?: throw ToolError("The phone couldn't get a location fix. Is Location turned on?")
        val address = withContext(Dispatchers.IO) { address(loc) }
        ToolResult.ok(
            "%.5f, %.5f (within about %d m)".format(loc.latitude, loc.longitude, loc.accuracy.roundToInt()) +
                (address?.let { "\nNear: $it" } ?: "") +
                "\nhttps://maps.google.com/?q=${loc.latitude},${loc.longitude}",
        )
    }

    @SuppressLint("MissingPermission")
    private suspend fun currentLocation(): Location? {
        val lm = context.getSystemService(LocationManager::class.java)
        val providers = lm.getProviders(true)
        if (Build.VERSION.SDK_INT >= 30) {
            val provider = when {
                Build.VERSION.SDK_INT >= 31 && LocationManager.FUSED_PROVIDER in providers -> LocationManager.FUSED_PROVIDER
                LocationManager.NETWORK_PROVIDER in providers -> LocationManager.NETWORK_PROVIDER
                LocationManager.GPS_PROVIDER in providers -> LocationManager.GPS_PROVIDER
                else -> null
            }
            if (provider != null) {
                val fresh = withTimeoutOrNull(10_000) {
                    suspendCancellableCoroutine<Location?> { cont ->
                        lm.getCurrentLocation(provider, null, context.mainExecutor) { if (cont.isActive) cont.resume(it) }
                    }
                }
                if (fresh != null) return fresh
            }
        }
        return providers.mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }.maxByOrNull { it.time }
    }

    @Suppress("DEPRECATION")
    private fun address(loc: Location): String? = runCatching {
        if (!Geocoder.isPresent()) return null
        Geocoder(context, Locale.getDefault()).getFromLocation(loc.latitude, loc.longitude, 1)
            ?.firstOrNull()?.getAddressLine(0)
    }.getOrNull()

    fun all(): List<Tool> = listOf(
        control, status, openSettings, setAlarm, setTimer, calendar, openUrl, webSearch, navigate, playMusic, location,
    )
}
