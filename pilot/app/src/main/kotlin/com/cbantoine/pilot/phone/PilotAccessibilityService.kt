package com.cbantoine.pilot.phone

import android.accessibilityservice.AccessibilityButtonController
import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Point
import android.graphics.Rect
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.accessibility.AccessibilityWindowInfo
import androidx.annotation.RequiresApi
import com.cbantoine.pilot.PilotApp
import com.cbantoine.pilot.agent.Box
import com.cbantoine.pilot.agent.Screen
import com.cbantoine.pilot.agent.ScreenBuilder
import com.cbantoine.pilot.agent.Shot
import com.cbantoine.pilot.agent.ToolError
import com.cbantoine.pilot.agent.WindowContent
import com.cbantoine.pilot.ui.SheetActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.resume

/**
 * Pilot's hands and eyes: reads every window on the screen, taps, types, scrolls, swipes, presses
 * Back/Home, takes pictures of the screen, and shows the status pill. Android only runs it once the
 * user switches Pilot on in Settings → Accessibility.
 */
class PilotAccessibilityService : AccessibilityService() {
    companion object {
        private const val TAG = "Pilot"

        @Volatile
        var instance: PilotAccessibilityService? = null
            private set

        /** The running service, or a plain explanation for Claude when screen control is off. */
        fun require(): PilotAccessibilityService = instance ?: throw ToolError(
            "Screen control is off. Ask the user to switch Pilot on in Settings → Accessibility (Pilot's Setup screen has a button for it).",
        )
    }

    @Volatile private var lastEvent = 0L
    private lateinit var gestureThread: HandlerThread
    private lateinit var gestureHandler: Handler
    private val labels = ConcurrentHashMap<String, String>()

    lateinit var overlay: StatusOverlay
        private set

    /** The screen as last read: element numbers refer to this. */
    @Volatile var lastScreen: Screen? = null
        private set

    private val buttonCallback by lazy {
        object : AccessibilityButtonController.AccessibilityButtonCallback() {
            override fun onClicked(controller: AccessibilityButtonController) {
                SheetActivity.listen(this@PilotAccessibilityService)
            }
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        gestureThread = HandlerThread("pilot-gestures").apply { start() }
        gestureHandler = Handler(gestureThread.looper)
        overlay = StatusOverlay(this) { PilotApp.controller(this).stop() }
        instance = this
        runCatching { accessibilityButtonController.registerAccessibilityButtonCallback(buttonCallback) }
        Log.i(TAG, "Screen control is on")
        PilotApp.controller(this).refreshSetup()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || event.packageName?.toString() == packageName) return
        lastEvent = SystemClock.uptimeMillis()
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        shutDown()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        shutDown()
        super.onDestroy()
    }

    private fun shutDown() {
        if (instance === this) instance = null
        if (::overlay.isInitialized) overlay.hide()
        runCatching { accessibilityButtonController.unregisterAccessibilityButtonCallback(buttonCallback) }
        if (::gestureThread.isInitialized) gestureThread.quitSafely()
        Log.i(TAG, "Screen control is off")
        PilotApp.controller(this).refreshSetup()
    }

    // ── Reading the screen ──────────────────────────────────────────────────────────────────────────

    /** Waits until apps stop changing the screen (or a few seconds pass). */
    suspend fun awaitIdle(quietMs: Long = 450, maxMs: Long = 3500, minMs: Long = 200) {
        val start = SystemClock.uptimeMillis()
        delay(minMs)
        while (true) {
            val now = SystemClock.uptimeMillis()
            if (now - lastEvent >= quietMs || now - start >= maxMs) return
            delay(60)
        }
    }

    /** Waits until [pkg] is the app in front (an app that's starting can take a few seconds), then until it settles. */
    suspend fun awaitApp(pkg: String, maxMs: Long = 8000): Boolean {
        val start = SystemClock.uptimeMillis()
        while (SystemClock.uptimeMillis() - start < maxMs) {
            val front = runCatching {
                windows.filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
                    .maxByOrNull { it.layer }?.root?.packageName?.toString()
            }.getOrNull()
            if (front == pkg) {
                awaitIdle(quietMs = 600, maxMs = 4000)
                return true
            }
            delay(150)
        }
        return false
    }

    fun screenSize(): Point {
        val p = Point()
        val display = getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
        @Suppress("DEPRECATION")
        display.getRealSize(p)
        return p
    }

    fun readScreen(): Screen {
        val size = screenSize()
        val contents = ArrayList<WindowContent>()
        var keyboard = false
        var ownInFront = false
        val windowList = runCatching { windows }.getOrDefault(emptyList())
        for (w in windowList.sortedByDescending { it.layer }) {
            when (w.type) {
                AccessibilityWindowInfo.TYPE_INPUT_METHOD -> { keyboard = true; continue }
                AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY,
                AccessibilityWindowInfo.TYPE_SPLIT_SCREEN_DIVIDER -> continue
            }
            if (Build.VERSION.SDK_INT >= 29 && w.type == AccessibilityWindowInfo.TYPE_MAGNIFICATION_OVERLAY) continue
            val root = w.root ?: continue
            val pkg = root.packageName?.toString()
            if (pkg == packageName) {
                // Pilot's own screens stay out of Claude's view, but Claude should know they're in front.
                if (contents.isEmpty() && w.type == AccessibilityWindowInfo.TYPE_APPLICATION) ownInFront = true
                continue
            }
            val r = Rect()
            w.getBoundsInScreen(r)
            val system = w.type == AccessibilityWindowInfo.TYPE_SYSTEM
            if (system && r.height() < size.y / 4) continue // the status and navigation bars
            val title = w.title?.toString()
            contents += WindowContent(AndroidNode(root), title, pkg, pkg?.let(::appLabel), system)
        }
        if (contents.isEmpty()) {
            rootInActiveWindow?.takeIf { it.packageName?.toString() != packageName }?.let { root ->
                val pkg = root.packageName?.toString()
                contents += WindowContent(AndroidNode(root), null, pkg, pkg?.let(::appLabel), false)
            }
        }
        val note = if (ownInFront && contents.none { !it.system }) {
            "Pilot's own chat is in front: the user asked you from inside Pilot, and you can't see Pilot's screens. Open the app the task needs (open_app), or press home."
        } else {
            null
        }
        val screen = ScreenBuilder.build(contents, size.x, size.y, keyboard, note)
        lastScreen = screen
        return screen
    }

    fun appLabel(pkg: String): String = labels.getOrPut(pkg) {
        runCatching {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
        }.getOrDefault(pkg)
    }

    /** The screen Claude's numbers refer to; reads it if there's none yet. */
    fun currentScreen(): Screen = lastScreen ?: readScreen()

    // ── Pictures of the screen ──────────────────────────────────────────────────────────────────────

    suspend fun screenshot(): Shot? {
        if (Build.VERSION.SDK_INT < 30) return null
        val size = screenSize()
        val scale = Screen.scaleFor(size.x, size.y)
        overlay.hold()
        delay(120)
        val full = try { capture() } finally { overlay.release() } ?: return null
        return withContext(Dispatchers.Default) {
            val w = (full.width * scale).toInt().coerceAtLeast(1)
            val h = (full.height * scale).toInt().coerceAtLeast(1)
            val scaled = if (w != full.width) Bitmap.createScaledBitmap(full, w, h, true) else full
            val out = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 72, out)
            Shot(out.toByteArray(), w, h)
        }
    }

    @RequiresApi(30)
    private suspend fun capture(): Bitmap? = suspendCancellableCoroutine { cont ->
        takeScreenshot(
            Display.DEFAULT_DISPLAY, mainExecutor,
            object : TakeScreenshotCallback {
                override fun onSuccess(result: ScreenshotResult) {
                    val buffer = result.hardwareBuffer
                    val bitmap = runCatching {
                        Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)?.copy(Bitmap.Config.ARGB_8888, false)
                    }.getOrNull()
                    buffer.close()
                    if (cont.isActive) cont.resume(bitmap)
                }

                override fun onFailure(errorCode: Int) {
                    Log.w(TAG, "Screenshot failed: $errorCode")
                    if (cont.isActive) cont.resume(null)
                }
            },
        )
    }

    // ── Gestures ────────────────────────────────────────────────────────────────────────────────────

    suspend fun tapAt(x: Int, y: Int, long: Boolean = false): Boolean {
        val path = Path().apply { moveTo(x.toFloat(), y.toFloat()) }
        val stroke = GestureDescription.StrokeDescription(path, 0, if (long) 850 else 60)
        return gesture(GestureDescription.Builder().addStroke(stroke).build(), Box(x - 2, y - 2, x + 2, y + 2))
    }

    suspend fun swipe(x1: Int, y1: Int, x2: Int, y2: Int, millis: Long = 350): Boolean {
        val path = Path().apply {
            moveTo(x1.toFloat(), y1.toFloat())
            lineTo(x2.toFloat(), y2.toFloat())
        }
        val stroke = GestureDescription.StrokeDescription(path, 0, millis.coerceIn(50, 5000))
        val area = Box(minOf(x1, x2) - 2, minOf(y1, y2) - 2, maxOf(x1, x2) + 2, maxOf(y1, y2) + 2)
        return gesture(GestureDescription.Builder().addStroke(stroke).build(), area)
    }

    private suspend fun gesture(g: GestureDescription, area: Box): Boolean {
        // A tap aimed under the status pill would hit the pill: take it away for a moment.
        val hide = overlay.covers(area)
        if (hide) {
            overlay.hold()
            delay(80)
        }
        try {
            return withContext(Dispatchers.Main) {
                suspendCancellableCoroutine { cont ->
                    val sent = dispatchGesture(
                        g,
                        object : GestureResultCallback() {
                            override fun onCompleted(d: GestureDescription?) {
                                if (cont.isActive) cont.resume(true)
                            }

                            override fun onCancelled(d: GestureDescription?) {
                                if (cont.isActive) cont.resume(false)
                            }
                        },
                        gestureHandler,
                    )
                    if (!sent && cont.isActive) cont.resume(false)
                }
            }
        } finally {
            if (hide) overlay.release()
        }
    }

    // ── Acting on what's on the screen ──────────────────────────────────────────────────────────────

    /** Clicks a view the way Android's own accessibility does, climbing to its clickable parent if needed. */
    fun click(node: AccessibilityNodeInfo, long: Boolean): Boolean {
        if (!node.refresh()) return false
        var n: AccessibilityNodeInfo? = node
        var hops = 0
        while (n != null && hops < 8) {
            val can = if (long) n.isLongClickable else n.isClickable
            if (can && n.isEnabled) {
                return n.performAction(if (long) AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK)
            }
            n = n.parent
            hops++
        }
        return false
    }

    /** The text box with the keyboard's focus, or the first one on the screen. */
    fun focusedInput(): AccessibilityNodeInfo? {
        val roots = runCatching { windows }.getOrDefault(emptyList())
            .filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION || it.type == AccessibilityWindowInfo.TYPE_SYSTEM }
            .mapNotNull { it.root }
            .filter { it.packageName?.toString() != packageName }
        for (r in roots) r.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.takeIf { it.isEditable }?.let { return it }
        for (r in roots) firstEditable(r, 0)?.let { return it }
        return null
    }

    private fun firstEditable(n: AccessibilityNodeInfo?, depth: Int): AccessibilityNodeInfo? {
        if (n == null || depth > 60 || !n.isVisibleToUser) return null
        if (n.isEditable) return n
        for (i in 0 until n.childCount) firstEditable(n.getChild(i), depth + 1)?.let { return it }
        return null
    }

    /** Types into a text box: replaces what's there unless [append]. Returns what was done, in words. */
    suspend fun type(box: AccessibilityNodeInfo, text: String, append: Boolean, submit: Boolean): String {
        if (box.isPassword) throw ToolError("That's a password box. Ask the user to type it themselves.")
        if (!box.isFocused) {
            box.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
            box.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            delay(150)
        }
        box.refresh()
        val current = if (Build.VERSION.SDK_INT >= 26 && box.isShowingHintText) "" else box.text?.toString().orEmpty()
        val wanted = if (append && current.isNotEmpty()) current + text else text
        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, wanted)
        }
        var done = box.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        if (!done) {
            // Some apps (and web pages) ignore "set text" but take a paste.
            val clip = getSystemService(ClipboardManager::class.java)
            withContext(Dispatchers.Main) { clip.setPrimaryClip(ClipData.newPlainText("Pilot", text)) }
            if (!append) {
                box.performAction(
                    AccessibilityNodeInfo.ACTION_SET_SELECTION,
                    Bundle().apply {
                        putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0)
                        putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, current.length)
                    },
                )
            }
            done = box.performAction(AccessibilityNodeInfo.ACTION_PASTE)
        }
        if (!done) throw ToolError("That box didn't take the text. Tap it first, or try look_at_screen.")
        if (!submit) return "Typed."
        delay(120)
        return if (pressEnter(box)) "Typed and pressed enter." else "Typed, but the keyboard's enter key didn't do anything here: tap the search or send button instead."
    }

    fun pressEnter(box: AccessibilityNodeInfo? = focusedInput()): Boolean {
        if (box == null || Build.VERSION.SDK_INT < 30) return false
        box.refresh()
        return box.performAction(AccessibilityAction.ACTION_IME_ENTER.id)
    }

    /** Scrolls a list (the given one, or the biggest on screen). "down" shows what's further down. */
    suspend fun scroll(direction: String, target: AccessibilityNodeInfo?): Boolean {
        val d = direction.lowercase()
        val forward = !(d.contains("up") || d.contains("left") || d.contains("back") || d.contains("top"))
        val horizontal = d.contains("left") || d.contains("right")
        val list = target?.takeIf { it.refresh() }?.let { scrollableFrom(it) } ?: biggestScrollable()
        if (list != null) {
            val directed = when {
                d.contains("left") -> AccessibilityAction.ACTION_SCROLL_LEFT
                d.contains("right") -> AccessibilityAction.ACTION_SCROLL_RIGHT
                forward -> AccessibilityAction.ACTION_SCROLL_DOWN
                else -> AccessibilityAction.ACTION_SCROLL_UP
            }
            if (list.actionList.any { it.id == directed.id } && list.performAction(directed.id)) return true
            val generic = if (forward) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
            if (list.performAction(generic)) return true
        }
        // No list that scrolls: swipe across it (or across the screen) instead.
        val area = list?.let { val r = Rect(); it.getBoundsInScreen(r); r } ?: screenSize().let { Rect(0, 0, it.x, it.y) }
        val cx = area.centerX()
        val cy = area.centerY()
        return if (horizontal) {
            val dx = (area.width() * 0.35).toInt()
            if (forward) swipe(cx + dx, cy, cx - dx, cy) else swipe(cx - dx, cy, cx + dx, cy)
        } else {
            val dy = (area.height() * 0.3).toInt()
            if (forward) swipe(cx, cy + dy, cx, cy - dy) else swipe(cx, cy - dy, cx, cy + dy)
        }
    }

    private fun scrollableFrom(n: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var cur: AccessibilityNodeInfo? = n
        var hops = 0
        while (cur != null && hops < 10) {
            if (cur.isScrollable) return cur
            cur = cur.parent
            hops++
        }
        return null
    }

    private fun biggestScrollable(): AccessibilityNodeInfo? {
        var best: AccessibilityNodeInfo? = null
        var bestArea = 0L
        fun visit(n: AccessibilityNodeInfo?, depth: Int) {
            if (n == null || depth > 60 || !n.isVisibleToUser) return
            if (n.isScrollable) {
                val r = Rect()
                n.getBoundsInScreen(r)
                val a = r.width().toLong() * r.height()
                if (a > bestArea) { best = n; bestArea = a }
            }
            for (i in 0 until n.childCount) visit(n.getChild(i), depth + 1)
        }
        runCatching { windows }.getOrDefault(emptyList())
            .filter { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
            .sortedByDescending { it.layer }
            .firstOrNull()?.root?.let { visit(it, 0) }
        if (best == null) visit(rootInActiveWindow, 0)
        return best
    }

    /** Back, Home, recent apps, the notification shade… */
    fun globalKey(key: String): Boolean {
        val action = when (key) {
            "back" -> GLOBAL_ACTION_BACK
            "home" -> GLOBAL_ACTION_HOME
            "recents", "recent_apps" -> GLOBAL_ACTION_RECENTS
            "notifications" -> GLOBAL_ACTION_NOTIFICATIONS
            "quick_settings" -> GLOBAL_ACTION_QUICK_SETTINGS
            "power_dialog" -> GLOBAL_ACTION_POWER_DIALOG
            "lock_screen" -> if (Build.VERSION.SDK_INT >= 28) GLOBAL_ACTION_LOCK_SCREEN else return false
            "screenshot" -> if (Build.VERSION.SDK_INT >= 28) GLOBAL_ACTION_TAKE_SCREENSHOT else return false
            "split_screen" -> GLOBAL_ACTION_TOGGLE_SPLIT_SCREEN
            "close_notifications" -> if (Build.VERSION.SDK_INT >= 31) GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE else GLOBAL_ACTION_BACK
            else -> throw ToolError("Unknown key \"$key\".")
        }
        return performGlobalAction(action)
    }

    /** Starts an activity from here: an accessibility service may open apps from the background. */
    fun launch(intent: Intent) {
        startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
