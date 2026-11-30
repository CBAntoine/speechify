package com.cbantoine.pilot

import com.cbantoine.pilot.agent.Box
import com.cbantoine.pilot.agent.ScreenBuilder
import com.cbantoine.pilot.agent.WindowContent
import com.google.common.truth.Truth.assertThat
import org.junit.Test

class ScreenBuilderTest {
    private val w = 1080
    private val h = 2400

    /** A WhatsApp-like chat: toolbar, messages, a box to type in, a send button. */
    private fun chat(): FakeNode = FakeNode(
        className = "android.widget.FrameLayout",
        bounds = Box(0, 0, w, h),
        children = listOf(
            FakeNode(className = "android.widget.ImageButton", description = "Navigate up", clickable = true, bounds = Box(0, 80, 140, 220)),
            FakeNode(className = "android.widget.TextView", text = "Mom", bounds = Box(160, 90, 600, 210)),
            FakeNode(
                className = "androidx.recyclerview.widget.RecyclerView",
                scrollable = true,
                canScrollBackward = true,
                bounds = Box(0, 240, w, 2100),
                children = listOf(
                    FakeNode(
                        className = "android.widget.LinearLayout",
                        clickable = true,
                        longClickable = true,
                        bounds = Box(40, 300, 900, 450),
                        children = listOf(
                            FakeNode(className = "android.widget.TextView", text = "Are you coming tonight?", bounds = Box(60, 310, 800, 400)),
                            FakeNode(className = "android.widget.TextView", text = "10:32", bounds = Box(800, 410, 880, 440)),
                        ),
                    ),
                ),
            ),
            FakeNode(
                className = "android.widget.EditText",
                text = "Message",
                hint = "Message",
                editable = true,
                clickable = true,
                focused = true,
                showingHint = true,
                bounds = Box(40, 2150, 900, 2300),
            ),
            FakeNode(className = "android.widget.ImageButton", description = "Send", clickable = true, bounds = Box(920, 2150, 1060, 2300)),
        ),
    )

    @Test
    fun listsWhatsOnScreenInReadingOrderWithScaledCentres() {
        val screen = ScreenBuilder.build(listOf(WindowContent(chat(), null, "com.whatsapp", "WhatsApp", false)), w, h, keyboard = true)
        val text = screen.format()
        assertThat(text).startsWith("<screen app=\"WhatsApp\" package=\"com.whatsapp\" size=\"720x1600\">")
        assertThat(text).contains("[1] Button \"Navigate up\" (47,100)")
        assertThat(text).contains("[2] Text \"Mom\"")
        assertThat(text).contains("List (scrolls: more above)")
        // The message row is one item made of its own texts, not three separate lines.
        assertThat(text).contains("Item \"Are you coming tonight? · 10:32\"")
        assertThat(text).doesNotContain("[5] Text \"Are you coming tonight?\"")
        assertThat(text).contains("Text box \"Message\" (empty) (focused)")
        assertThat(text).contains("Button \"Send\"")
        assertThat(text).contains("The keyboard is open.")
        assertThat(screen.elements.map { it.number }).isEqualTo((1..screen.elements.size).toList())
    }

    @Test
    fun mapsScreenCoordinatesBackToPixels() {
        val screen = ScreenBuilder.build(listOf(WindowContent(chat(), null, "com.whatsapp", "WhatsApp", false)), w, h, keyboard = false)
        val send = screen.elements.first { it.label == "Send" }
        val x = screen.toVirtual(send.bounds.cx)
        val y = screen.toVirtual(send.bounds.cy)
        assertThat(screen.elementAt(screen.toReal(x), screen.toReal(y))).isSameInstanceAs(send)
    }

    @Test
    fun neverShowsWhatsInAPasswordBox() {
        val root = FakeNode(
            bounds = Box(0, 0, w, h),
            children = listOf(
                FakeNode(className = "android.widget.EditText", text = "hunter2", hint = "Password", editable = true, password = true, bounds = Box(0, 500, w, 650)),
                FakeNode(className = "android.widget.EditText", text = "sam@example.com", hint = "Email", editable = true, bounds = Box(0, 300, w, 450)),
            ),
        )
        val text = ScreenBuilder.build(listOf(WindowContent(root, null, "com.bank", "Bank", false)), w, h, false).format()
        assertThat(text).doesNotContain("hunter2")
        assertThat(text).contains("Password box \"Password\" (hidden: the user types this themselves)")
        assertThat(text).contains("Text box \"Email\" = \"sam@example.com\"")
    }

    @Test
    fun skipsBackgroundsAndInvisibleViewsAndNamesButtonsWithoutWords() {
        val root = FakeNode(
            bounds = Box(0, 0, w, h),
            clickable = true, // a clickable backdrop covering the screen
            children = listOf(
                FakeNode(text = "Hidden", visible = false, bounds = Box(0, 0, 100, 100)),
                FakeNode(className = "android.widget.ImageView", clickable = true, viewId = "com.app:id/more_options", bounds = Box(900, 100, 1000, 200)),
                FakeNode(className = "android.widget.Switch", text = "Wi-Fi", checkable = true, checked = true, clickable = true, bounds = Box(0, 400, w, 520)),
            ),
        )
        val screen = ScreenBuilder.build(listOf(WindowContent(root, null, "com.app", "App", false)), w, h, false)
        val text = screen.format()
        assertThat(text).doesNotContain("Hidden")
        assertThat(text).contains("[1] Button \"id: more options\"")
        assertThat(text).contains("[2] Switch \"Wi-Fi\" (on)")
        assertThat(screen.elements).hasSize(2)
    }

    @Test
    fun putsADialogFirstAndLabelsEachWindow() {
        val dialog = FakeNode(
            bounds = Box(100, 900, 980, 1500),
            children = listOf(
                FakeNode(text = "Allow Pilot to send notifications?", bounds = Box(140, 950, 940, 1100)),
                FakeNode(className = "android.widget.Button", text = "Allow", clickable = true, bounds = Box(600, 1350, 900, 1450)),
            ),
        )
        val app = FakeNode(bounds = Box(0, 0, w, h), children = listOf(FakeNode(text = "Home", bounds = Box(0, 100, 500, 200))))
        val screen = ScreenBuilder.build(
            listOf(
                WindowContent(dialog, "Permission", "com.google.android.permissioncontroller", "Permissions", false),
                WindowContent(app, null, "com.app", "App", false),
            ),
            w, h, false,
        )
        val text = screen.format()
        assertThat(screen.element(2)?.label).isEqualTo("Allow")
        assertThat(text).contains("— Permission —")
        assertThat(text.indexOf("Allow Pilot")).isLessThan(text.indexOf("Home"))
    }
}
