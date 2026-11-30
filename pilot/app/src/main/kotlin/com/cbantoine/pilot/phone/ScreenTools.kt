package com.cbantoine.pilot.phone

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import com.cbantoine.pilot.agent.AppEntry
import com.cbantoine.pilot.agent.AppMatcher
import com.cbantoine.pilot.agent.Args
import com.cbantoine.pilot.agent.Element
import com.cbantoine.pilot.agent.S
import com.cbantoine.pilot.agent.Safety
import com.cbantoine.pilot.agent.Screen
import com.cbantoine.pilot.agent.Tool
import com.cbantoine.pilot.agent.ToolError
import com.cbantoine.pilot.agent.ToolResult
import com.cbantoine.pilot.agent.quote
import com.cbantoine.pilot.agent.tool
import kotlinx.coroutines.delay

/** The tools that use the screen: tap, type, scroll, swipe, press keys, open apps. */
class ScreenTools(private val context: Context) {
    private val service get() = PilotAccessibilityService.require()

    private fun element(n: Int): Pair<Screen, Element> {
        val screen = service.currentScreen()
        val e = screen.element(n) ?: throw ToolError(
            "There's no item [$n] on the current screen (it has ${screen.elements.size}). Use the numbers from the latest screen.",
        )
        return screen to e
    }

    val tap = tool(
        name = "tap",
        description = "Tap an item on the screen by its number from the latest screen. long=true for a long " +
            "press (menus, selecting text, rearranging).",
        schema = S.obj(
            "item" to S.int("The item's number, as in [12]."),
            "long" to S.bool("Long-press instead of tap."),
            required = listOf("item"),
        ),
        observes = true,
        step = { a ->
            val label = runCatching { PilotAccessibilityService.instance?.lastScreen?.element(a.needInt("item"))?.label }.getOrNull()
            (if (a.bool("long")) "Long-pressing " else "Tapping ") + (label?.takeIf { it.isNotEmpty() }?.let(::quote) ?: "[${a.int("item")}]")
        },
        approval = { a, _ ->
            val (screen, e) = element(a.needInt("item"))
            if (a.bool("long")) null else Safety.tapApproval(e, screen.app)
        },
    ) { a, _ ->
        val (screen, e) = element(a.needInt("item"))
        val long = a.bool("long")
        val node = (e.node as? AndroidNode)?.info
        val clicked = node != null && service.click(node, long)
        if (!clicked && !service.tapAt(e.bounds.cx, e.bounds.cy, long)) {
            throw ToolError("Android didn't take the tap on [${e.number}].")
        }
        ToolResult.ok("${if (long) "Long-pressed" else "Tapped"} [${e.number}] ${quote(e.label)} in ${screen.app}.")
    }

    val tapPoint = tool(
        name = "tap_point",
        description = "Tap a point on the screen by coordinates (screen coordinates, the same as in the screen " +
            "list and in look_at_screen pictures). Use it for things the list doesn't show.",
        schema = S.obj(
            "x" to S.int("Across, from the left edge."),
            "y" to S.int("Down, from the top edge."),
            "long" to S.bool("Long-press instead of tap."),
            required = listOf("x", "y"),
        ),
        observes = true,
        step = { a -> "Tapping at (${a.int("x")}, ${a.int("y")})" },
        approval = { a, _ ->
            val screen = service.currentScreen()
            val e = screen.elementAt(screen.toReal(a.needInt("x")), screen.toReal(a.needInt("y")))
            if (e == null || a.bool("long")) null else Safety.tapApproval(e, screen.app)
        },
    ) { a, _ ->
        val screen = service.currentScreen()
        val x = screen.toReal(a.needInt("x"))
        val y = screen.toReal(a.needInt("y"))
        val size = service.screenSize()
        if (x !in 0 until size.x || y !in 0 until size.y) {
            throw ToolError("(${a.int("x")}, ${a.int("y")}) is off the screen, which is ${screen.virtualWidth}x${screen.virtualHeight}.")
        }
        if (!service.tapAt(x, y, a.bool("long"))) throw ToolError("Android didn't take the tap.")
        ToolResult.ok("Tapped (${a.int("x")}, ${a.int("y")}).")
    }

    val typeText = tool(
        name = "type_text",
        description = "Type into a text box: the given item, or the one with the keyboard's focus. Replaces " +
            "what's in it unless append=true. submit=true presses the keyboard's enter key afterwards (search, " +
            "go, send). Password boxes are off limits.",
        schema = S.obj(
            "text" to S.str("The text to type, exactly."),
            "item" to S.int("The text box's number. Leave out to type where the keyboard's focus is."),
            "append" to S.bool("Add to what's there instead of replacing it."),
            "submit" to S.bool("Press enter after typing."),
            required = listOf("text"),
        ),
        observes = true,
        step = { a -> "Typing ${quote(a.text("text"), 50)}" + if (a.bool("submit")) " and pressing enter" else "" },
        approval = { a, _ ->
            if (!a.bool("submit")) null else {
                val screen = service.currentScreen()
                val box = a.int("item")?.let { screen.element(it) } ?: screen.elements.firstOrNull { it.editable && "focused" in it.state }
                Safety.submitApproval(box, a.text("text").orEmpty(), screen.app, screen.packageName)
            }
        },
    ) { a, _ ->
        val text = a.text("text") ?: throw ToolError("Missing \"text\".")
        val node = a.int("item")?.let { n ->
            val (_, e) = element(n)
            if (!e.editable) {
                // Tapping a search icon or a box that isn't editable yet often brings up the real box.
                (e.node as? AndroidNode)?.info?.let { service.click(it, false) }
                delay(400)
                null
            } else (e.node as? AndroidNode)?.info
        } ?: service.focusedInput() ?: throw ToolError("There's no text box on the screen. Tap one first.")
        ToolResult.ok(service.type(node, text, append = a.bool("append"), submit = a.bool("submit")))
    }

    val pressEnter = tool(
        name = "press_enter",
        description = "Press the keyboard's enter key (search, go, send) in the focused text box.",
        schema = S.obj(),
        observes = true,
        step = { "Pressing enter" },
        approval = { _, _ ->
            val screen = service.currentScreen()
            val box = screen.elements.firstOrNull { it.editable && "focused" in it.state }
            Safety.submitApproval(box, box?.value ?: "the message", screen.app, screen.packageName)
        },
    ) { _, _ ->
        if (service.pressEnter()) ToolResult.ok("Pressed enter.")
        else ToolResult.error("Enter didn't do anything here. Tap the search or send button instead.")
    }

    val scroll = tool(
        name = "scroll",
        description = "Scroll to see more. direction=down shows what's further down (like swiping up with a " +
            "finger). Scrolls the given list, or the biggest one on the screen.",
        schema = S.obj(
            "direction" to S.str("Which way the content should move into view.", "down", "up", "left", "right"),
            "item" to S.int("A list's number, or an item inside it. Leave out for the main list."),
            required = listOf("direction"),
        ),
        observes = true,
        step = { a -> "Scrolling ${a.str("direction") ?: "down"}" },
    ) { a, _ ->
        val target = a.int("item")?.let { (element(it).second.node as? AndroidNode)?.info }
        if (service.scroll(a.str("direction") ?: "down", target)) ToolResult.ok("Scrolled ${a.str("direction") ?: "down"}.")
        else ToolResult.error("That didn't scroll.")
    }

    val swipe = tool(
        name = "swipe",
        description = "Swipe from one point to another (screen coordinates), for carousels, sliders, maps, " +
            "dismissing things or drawing. A slow swipe (1000 ms or more) drags.",
        schema = S.obj(
            "x1" to S.int("Start, across."),
            "y1" to S.int("Start, down."),
            "x2" to S.int("End, across."),
            "y2" to S.int("End, down."),
            "duration_ms" to S.int("How long the swipe takes, 100 to 3000 ms (default 350)."),
            required = listOf("x1", "y1", "x2", "y2"),
        ),
        observes = true,
        step = { "Swiping" },
    ) { a, _ ->
        val screen = service.currentScreen()
        val ok = service.swipe(
            screen.toReal(a.needInt("x1")), screen.toReal(a.needInt("y1")),
            screen.toReal(a.needInt("x2")), screen.toReal(a.needInt("y2")),
            (a.int("duration_ms") ?: 350).toLong(),
        )
        if (ok) ToolResult.ok("Swiped.") else ToolResult.error("Android didn't take the swipe.")
    }

    val pressKey = tool(
        name = "press_key",
        description = "Press a system button: back, home, recents (recent apps), notifications (pull down the " +
            "shade), quick_settings, close_notifications, lock_screen, screenshot (saves one to the gallery), " +
            "power_dialog, split_screen. Back also closes the keyboard.",
        schema = S.obj(
            "key" to S.str(
                "The button.", "back", "home", "recents", "notifications", "quick_settings", "close_notifications",
                "lock_screen", "screenshot", "power_dialog", "split_screen",
            ),
            required = listOf("key"),
        ),
        observes = true,
        step = { a ->
            when (a.str("key")) {
                "back" -> "Going back"
                "home" -> "Going home"
                "recents" -> "Opening recent apps"
                "notifications" -> "Opening notifications"
                "quick_settings" -> "Opening quick settings"
                "lock_screen" -> "Locking the phone"
                "screenshot" -> "Taking a screenshot"
                else -> "Pressing ${a.str("key")}"
            }
        },
    ) { a, _ ->
        val key = a.need("key")
        if (service.globalKey(key)) {
            delay(if (key == "home" || key == "recents") 500 else 250)
            ToolResult.ok("Pressed $key.")
        } else {
            ToolResult.error("This phone doesn't support $key.")
        }
    }

    fun launcherApps(): List<AppEntry> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
            .map { AppEntry(it.loadLabel(pm).toString(), it.activityInfo.packageName) }
            .filter { it.packageName != context.packageName }
            .distinctBy { it.packageName }
            .sortedBy { it.label.lowercase() }
    }

    val openApp = tool(
        name = "open_app",
        description = "Open an installed app by name (\"WhatsApp\", \"camera\", \"settings\", \"YouTube Music\") or " +
            "package name. Returns the app's first screen.",
        schema = S.obj("app" to S.str("The app's name or package name."), required = listOf("app")),
        observes = true,
        step = { a -> "Opening ${a.str("app")}" },
    ) { a, _ ->
        val query = a.need("app")
        val apps = launcherApps()
        val app = AppMatcher.best(query, apps) ?: run {
            val close = AppMatcher.rank(query, apps).take(6).joinToString { "${it.label} (${it.packageName})" }
            throw ToolError(
                if (close.isEmpty()) "No app called \"$query\" is installed. Use list_apps to see what is."
                else "No single app matches \"$query\". Closest: $close. Call open_app again with one of these.",
            )
        }
        val launch = context.packageManager.getLaunchIntentForPackage(app.packageName)
            ?: throw ToolError("${app.label} can't be opened from the launcher.")
        launch.addFlags(Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        val s = PilotAccessibilityService.instance
        if (s != null) s.launch(launch) else context.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        delay(400)
        val inFront = s?.awaitApp(app.packageName) ?: true
        ToolResult.ok(if (inFront) "Opened ${app.label}." else "Asked Android to open ${app.label}, but it isn't in front yet: it may still be loading, so wait and look again.")
    }

    val listApps = tool(
        name = "list_apps",
        description = "List the apps installed on the phone (name and package), optionally only those matching words.",
        schema = S.obj("query" to S.str("Words to filter by, such as \"bank\" or \"music\". Leave out for all.")),
        step = { "Listing apps" },
    ) { a, _ ->
        val apps = launcherApps()
        val q = a.str("query")
        val shown = if (q == null) apps else AppMatcher.rank(q, apps).ifEmpty { apps }
        ToolResult.ok(
            (if (q == null) "${apps.size} apps:\n" else "Apps matching \"$q\":\n") +
                shown.take(150).joinToString("\n") { "${it.label} (${it.packageName})" },
        )
    }

    fun all(): List<Tool> = listOf(tap, tapPoint, typeText, pressEnter, scroll, swipe, pressKey, openApp, listApps)
}
