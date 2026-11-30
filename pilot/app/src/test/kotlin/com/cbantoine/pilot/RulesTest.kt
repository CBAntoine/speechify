package com.cbantoine.pilot

import com.cbantoine.pilot.agent.AppEntry
import com.cbantoine.pilot.agent.AppMatcher
import com.cbantoine.pilot.agent.Args
import com.cbantoine.pilot.agent.Safety
import com.cbantoine.pilot.agent.YesNo
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Test

class RulesTest {
    @Test
    fun risky_taps_are_buttons_that_send_buy_delete_or_call() {
        listOf("Send", "Send money", "Buy now", "Place order", "Delete", "Pay \$12.99", "Call", "Uninstall", "Post", "Confirm")
            .forEach { assertWithMessage(it).that(Safety.riskyLabel(it)).isTrue() }
        listOf("Sent", "Settings", "Order history", "Messages", "Calls", "Search", "Facebook", "Mom · can you send me the address please?")
            .forEach { assertWithMessage(it).that(Safety.riskyLabel(it)).isFalse() }
    }

    @Test
    fun pressing_enter_in_a_chat_counts_as_sending() {
        assertThat(Safety.submitApproval(null, "On my way", "WhatsApp", "com.whatsapp")).isEqualTo("Send “On my way” in WhatsApp")
        assertThat(Safety.submitApproval(null, "pizza near me", "Chrome", "com.android.chrome")).isNull()
    }

    private val apps = listOf(
        AppEntry("WhatsApp", "com.whatsapp"),
        AppEntry("Settings", "com.android.settings"),
        AppEntry("Camera", "com.google.android.GoogleCamera"),
        AppEntry("Messages", "com.google.android.apps.messaging"),
        AppEntry("YouTube", "com.google.android.youtube"),
        AppEntry("YouTube Music", "com.google.android.apps.youtube.music"),
        AppEntry("Maps", "com.google.android.apps.maps"),
        AppEntry("Spotify", "com.spotify.music"),
        AppEntry("TD Bank", "com.td"),
        AppEntry("Uber Eats", "com.ubercab.eats"),
        AppEntry("Uber", "com.ubercab"),
    )

    @Test
    fun finds_the_app_people_mean() {
        fun best(q: String) = AppMatcher.best(q, apps)?.label
        assertThat(best("whatsapp")).isEqualTo("WhatsApp")
        assertThat(best("WhatsApp app")).isEqualTo("WhatsApp")
        assertThat(best("the camera")).isEqualTo("Camera")
        assertThat(best("texts")).isEqualTo("Messages")
        assertThat(best("youtube")).isEqualTo("YouTube")
        assertThat(best("youtube music")).isEqualTo("YouTube Music")
        assertThat(best("google maps")).isEqualTo("Maps")
        assertThat(best("spotfy")).isEqualTo("Spotify")
        assertThat(best("bank")).isEqualTo("TD Bank")
        assertThat(best("uber")).isEqualTo("Uber")
        assertThat(best("com.spotify.music")).isEqualTo("Spotify")
        assertThat(best("netflix")).isNull()
    }

    @Test
    fun reads_spoken_yes_and_no() {
        assertThat(YesNo.parse("yes please")).isTrue()
        assertThat(YesNo.parse("Sure, go ahead")).isTrue()
        assertThat(YesNo.parse("no problem")).isTrue()
        assertThat(YesNo.parse("No, don't send it")).isFalse()
        assertThat(YesNo.parse("nope")).isFalse()
        assertThat(YesNo.parse("wait")).isFalse()
        assertThat(YesNo.parse("what did you say")).isNull()
    }

    @Test
    fun reads_arguments_leniently() {
        val a = Args(mapOf("item" to "12", "n" to 3.0, "on" to "true", "days" to "mon, fri", "text" to "  hi  "))
        assertThat(a.int("item")).isEqualTo(12)
        assertThat(a.int("n")).isEqualTo(3)
        assertThat(a.bool("on")).isTrue()
        assertThat(a.list("days")).containsExactly("mon", "fri").inOrder()
        assertThat(a.str("text")).isEqualTo("hi")
        assertThat(a.text("text")).isEqualTo("  hi  ")
    }
}
