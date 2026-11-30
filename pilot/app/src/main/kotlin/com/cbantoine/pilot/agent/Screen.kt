package com.cbantoine.pilot.agent

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** A rectangle in real screen pixels. */
data class Box(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val width get() = right - left
    val height get() = bottom - top
    val cx get() = (left + right) / 2
    val cy get() = (top + bottom) / 2
    val area get() = width.toLong() * height.toLong()
    fun isEmpty() = width <= 0 || height <= 0
    fun contains(x: Int, y: Int) = x in left until right && y in top until bottom
    fun contains(o: Box) = o.left >= left && o.right <= right && o.top >= top && o.bottom <= bottom
    fun intersects(o: Box) = left < o.right && o.left < right && top < o.bottom && o.top < bottom
}

/** What Pilot needs to know about one view on the screen. Android's AccessibilityNodeInfo, or a fake in tests. */
interface UiNode {
    val className: String?
    val text: CharSequence?
    val description: CharSequence?
    val hint: CharSequence?
    val viewId: String?
    val bounds: Box
    val visible: Boolean
    val clickable: Boolean
    val longClickable: Boolean
    val editable: Boolean
    val password: Boolean
    val checkable: Boolean
    val checked: Boolean
    val scrollable: Boolean
    val focused: Boolean
    val selected: Boolean
    val enabled: Boolean
    val heading: Boolean
    val showingHint: Boolean
    /** The role apps and web pages give a view ("button", "link", "tab"…), if any. */
    val role: String?
    /** Android's own words for the state ("On", "50 percent"…), if any. */
    val stateText: CharSequence?
    /** A scrolling list that can show more further down (or right). */
    val canScrollForward: Boolean
    /** A scrolling list that can show more further up (or left). */
    val canScrollBackward: Boolean
    val childCount: Int
    fun child(index: Int): UiNode?
}

/** One window's content: the app itself, a dialog, the notification shade… */
class WindowContent(
    val root: UiNode,
    val title: String?,
    val packageName: String?,
    val appLabel: String?,
    val system: Boolean,
)

/** One numbered thing on the screen. */
class Element(
    val number: Int,
    val kind: String,
    val label: String,
    /** What's typed in a text box. */
    val value: String?,
    val state: List<String>,
    /** Real screen pixels. */
    val bounds: Box,
    val tappable: Boolean,
    val editable: Boolean,
    val scrollable: Boolean,
    val password: Boolean,
    val window: Int,
    val node: UiNode,
)

/**
 * The screen as Claude sees it: a numbered list of what's on it, in reading order, with each item's
 * centre in "screen coordinates". Those are the real pixels scaled down so the long edge is at most
 * [MAX_EDGE], the same size as the pictures look_at_screen sends, so a point read off a picture can be
 * tapped directly.
 */
class Screen(
    val app: String,
    val packageName: String,
    val width: Int,
    val height: Int,
    val scale: Double,
    val windowTitles: List<String?>,
    val elements: List<Element>,
    val keyboard: Boolean,
    val truncated: Boolean,
    val moreBelow: Boolean,
    /** Said first, before the list ("Pilot's own chat is in front…"). */
    val note: String? = null,
) {
    val virtualWidth get() = (width * scale).roundToInt()
    val virtualHeight get() = (height * scale).roundToInt()

    fun element(n: Int): Element? = elements.getOrNull(n - 1)

    /** Screen coordinates (as Claude sees them) to real pixels. */
    fun toReal(v: Int): Int = (v / scale).roundToInt()

    fun toVirtual(v: Int): Int = (v * scale).roundToInt()

    /** The smallest tappable item under a real point, if any. */
    fun elementAt(x: Int, y: Int): Element? =
        elements.filter { it.tappable && it.bounds.contains(x, y) }.minByOrNull { it.bounds.area }

    fun format(): String = buildString {
        append("<screen app=\"").append(attr(app)).append("\" package=\"").append(attr(packageName))
        append("\" size=\"").append(virtualWidth).append('x').append(virtualHeight).append("\">\n")
        if (note != null) append(note).append('\n')
        else if (elements.isEmpty()) append("(nothing readable on the screen: use look_at_screen to see it)\n")
        var window = -1
        for (e in elements) {
            if (windowTitles.size > 1 && e.window != window) {
                window = e.window
                val title = windowTitles.getOrNull(window)
                if (!title.isNullOrBlank()) append("— ").append(title).append(" —\n")
            }
            append(line(e)).append('\n')
        }
        if (keyboard) append("The keyboard is open.\n")
        if (truncated) append("(The screen has more items than this list shows: scroll, or use look_at_screen.)\n")
        else if (moreBelow) append("(There's more further down: scroll to see it.)\n")
        append("</screen>")
    }

    fun line(e: Element): String = buildString {
        append('[').append(e.number).append("] ").append(e.kind)
        if (e.label.isNotEmpty()) append(" \"").append(e.label.replace("\"", "'")).append('"')
        if (e.editable && !e.password) {
            if (e.value.isNullOrEmpty()) append(" (empty)") else append(" = \"").append(e.value.replace("\"", "'")).append('"')
        }
        if (e.password) append(" (hidden: the user types this themselves)")
        if (e.state.isNotEmpty()) append(" (").append(e.state.joinToString(", ")).append(')')
        append(" (").append(toVirtual(e.bounds.cx)).append(',').append(toVirtual(e.bounds.cy)).append(')')
    }

    private fun attr(s: String) = s.replace("\"", "'")

    companion object {
        const val MAX_EDGE = 1600
        fun scaleFor(width: Int, height: Int): Double = min(1.0, MAX_EDGE.toDouble() / max(1, max(width, height)))
    }
}

/** Turns the view tree of every window on the screen into a [Screen]. */
object ScreenBuilder {
    private const val MAX_ITEMS = 220
    private const val MAX_CHARS = 10_000
    private const val MAX_LABEL = 160

    fun build(windows: List<WindowContent>, width: Int, height: Int, keyboard: Boolean, note: String? = null): Screen {
        val walker = Walker(Box(0, 0, width, height))
        windows.forEachIndexed { i, w -> walker.walk(w.root, i, inside = false, depth = 0) }
        val main = windows.firstOrNull { !it.system } ?: windows.firstOrNull()
        val titles = windows.map { w -> w.title?.takeIf { it.isNotBlank() } ?: w.appLabel }
        return Screen(
            app = main?.appLabel ?: main?.packageName ?: "",
            packageName = main?.packageName ?: "",
            width = width,
            height = height,
            scale = Screen.scaleFor(width, height),
            windowTitles = titles,
            elements = walker.out.mapIndexed { i, e -> e.copy(i + 1) },
            keyboard = keyboard,
            truncated = walker.truncated,
            moreBelow = walker.scrollableDown,
            note = note,
        )
    }

    private fun Element.copy(number: Int) =
        Element(number, kind, label, value, state, bounds, tappable, editable, scrollable, password, window, node)

    private class Walker(val screen: Box) {
        val out = ArrayList<Element>()
        var chars = 0
        var truncated = false
        var scrollableDown = false
        private val screenArea = screen.area

        fun walk(node: UiNode, window: Int, inside: Boolean, depth: Int) {
            if (out.size >= MAX_ITEMS || chars >= MAX_CHARS) {
                truncated = true
                return
            }
            if (depth > 80 || !node.visible) return
            val b = node.bounds
            val actionable = actionable(node)
            // A clickable view covering most of the screen is a background, not an item.
            val background = actionable && !node.editable && b.area > screenArea * 0.45
            var claims = false
            if (!b.isEmpty() && b.intersects(screen)) {
                when {
                    node.scrollable && !node.editable -> add(node, window, ownLabel(node), tappable = actionable)
                    actionable && !background -> {
                        add(node, window, gatherLabel(node), tappable = true)
                        claims = true
                    }
                    background -> {
                        val own = ownLabel(node)
                        if (own.isNotEmpty()) add(node, window, own, tappable = true)
                    }
                    !inside -> {
                        val own = ownLabel(node)
                        if (own.isNotEmpty()) add(node, window, own, tappable = false)
                    }
                }
                if (node.scrollable && node.canScrollForward) scrollableDown = true
            }
            val childInside = inside || claims
            for (i in 0 until node.childCount) {
                val c = node.child(i) ?: continue
                walk(c, window, childInside, depth + 1)
            }
        }

        private fun add(node: UiNode, window: Int, label: String, tappable: Boolean) {
            val kind = kindOf(node, tappable)
            val b = clip(node.bounds)
            val prev = out.lastOrNull()
            // The same words again inside the item just listed (a button and its own label): keep one.
            if (prev != null && prev.window == window && prev.label == label && label.isNotEmpty() &&
                (prev.bounds.contains(b) || b.contains(prev.bounds) || prev.bounds.intersects(b))
            ) {
                if (!prev.tappable && tappable) out[out.size - 1] = element(node, window, label, kind, b, true)
                return
            }
            if (!tappable && !node.scrollable && label.isEmpty()) return
            val e = element(node, window, label, kind, b, tappable)
            out += e
            chars += label.length + (e.value?.length ?: 0) + 24
        }

        private fun element(node: UiNode, window: Int, label: String, kind: String, b: Box, tappable: Boolean): Element {
            val value = if (node.editable && !node.password && !node.showingHint) clean(node.text).ifEmpty { null } else null
            return Element(
                number = 0,
                kind = kind,
                label = label,
                value = value?.let { if (it.length > 400) it.take(399) + "…" else it },
                state = stateOf(node),
                bounds = b,
                tappable = tappable,
                editable = node.editable,
                scrollable = node.scrollable,
                password = node.password,
                window = window,
                node = node,
            )
        }

        private fun clip(b: Box) = Box(
            max(b.left, screen.left), max(b.top, screen.top),
            min(b.right, screen.right), min(b.bottom, screen.bottom),
        )

        /** A tappable item's own words, plus the words of what's inside it (a chat row: name · message · time). */
        private fun gatherLabel(node: UiNode): String {
            val parts = ArrayList<String>()
            val own = ownLabel(node)
            if (own.isNotEmpty()) parts += own
            if (!node.editable) gather(node, parts, intArrayOf(MAX_LABEL), 0)
            var label = parts.distinct().joinToString(" · ")
            if (label.isEmpty()) label = idLabel(node.viewId)
            return shorten(label)
        }

        private fun gather(n: UiNode, parts: MutableList<String>, budget: IntArray, depth: Int) {
            if (depth > 12) return
            for (i in 0 until n.childCount) {
                if (budget[0] <= 0) return
                val c = n.child(i) ?: continue
                if (!c.visible || actionable(c)) continue
                val l = ownLabel(c)
                if (l.isNotEmpty() && parts.none { it.contains(l) }) {
                    parts += l
                    budget[0] -= l.length
                }
                gather(c, parts, budget, depth + 1)
            }
        }
    }

    fun actionable(n: UiNode) = n.clickable || n.longClickable || n.editable || n.checkable

    fun ownLabel(n: UiNode): String {
        if (n.password) return shorten(clean(n.hint).ifEmpty { clean(n.description) })
        if (n.editable) {
            val name = clean(n.hint).ifEmpty { clean(n.description) }
            return shorten(name.ifEmpty { if (n.showingHint) clean(n.text) else idLabel(n.viewId) })
        }
        val text = clean(n.text)
        val desc = clean(n.description)
        val label = when {
            text.isEmpty() -> desc
            desc.isEmpty() -> text
            desc == text || desc.contains(text) -> desc
            text.contains(desc) -> text
            else -> "$desc · $text"
        }
        return shorten(label)
    }

    fun kindOf(n: UiNode, tappable: Boolean): String {
        val cls = n.className.orEmpty()
        val role = n.role.orEmpty().lowercase()
        return when {
            n.password -> "Password box"
            n.editable -> "Text box"
            role.contains("link") -> "Link"
            n.checkable -> when {
                cls.contains("Switch") || cls.contains("Toggle") || role.contains("switch") || role.contains("toggle") -> "Switch"
                cls.contains("Radio") || role.contains("radio") -> "Radio button"
                else -> "Checkbox"
            }
            role.contains("tab") || cls.endsWith("TabView") || cls.endsWith("Tab") -> "Tab"
            cls.endsWith("SeekBar") || role.contains("slider") || role.contains("seek") -> "Slider"
            cls.endsWith("Spinner") || role.contains("dropdown") || role.contains("drop down") || role.contains("combo") -> "Dropdown"
            n.scrollable -> "List"
            role.contains("button") || cls.endsWith("Button") -> "Button"
            n.heading || role.contains("heading") || role.contains("header") -> if (tappable) "Item" else "Heading"
            cls.endsWith("ImageView") || cls.endsWith("Image") || role.contains("image") -> if (tappable) "Button" else "Image"
            tappable -> "Item"
            else -> "Text"
        }
    }

    fun stateOf(n: UiNode): List<String> {
        val s = ArrayList<String>(3)
        val words = clean(n.stateText)
        if (n.checkable) s += if (words.isNotEmpty()) words.lowercase() else if (n.checked) "on" else "off"
        else if (words.isNotEmpty() && words.length <= 40) s += words.lowercase()
        if (n.selected) s += "selected"
        if (n.focused && n.editable) s += "focused"
        if (!n.enabled) s += "disabled"
        if (n.scrollable) {
            when {
                n.canScrollForward && n.canScrollBackward -> s += "scrolls: more above and below"
                n.canScrollForward -> s += "scrolls: more below"
                n.canScrollBackward -> s += "scrolls: more above"
            }
        }
        return s
    }

    /** "com.whatsapp:id/send_btn" → "id: send btn" for a button that has no words. */
    fun idLabel(id: String?): String {
        val name = id?.substringAfterLast('/')?.replace('_', ' ')?.trim().orEmpty()
        return if (name.isEmpty()) "" else "id: $name"
    }

    fun clean(s: CharSequence?): String = s?.toString()?.replace(Regex("\\s+"), " ")?.trim().orEmpty()

    private fun shorten(s: String) = if (s.length > MAX_LABEL) s.take(MAX_LABEL - 1) + "…" else s
}
