package com.cbantoine.pilot

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.cbantoine.pilot.phone.PilotAccessibilityService

/**
 * The CI test's way in (e2e build only; the DUMP permission means only adb can send to it):
 *   am broadcast -n com.cbantoine.pilot/.E2eReceiver -a configure --es base_url http://10.0.2.2:8765 --es api_key test
 *   am broadcast -n com.cbantoine.pilot/.E2eReceiver -a run --es text "open settings"
 *   am broadcast -n com.cbantoine.pilot/.E2eReceiver -a answer --es answer yes
 */
class E2eReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val c = PilotApp.controller(context)
        when (intent.action) {
            "configure" -> {
                intent.getStringExtra("base_url")?.let { c.store.testBaseUrl = it }
                intent.getStringExtra("api_key")?.let { c.store.setApiKey(it) }
                intent.getStringExtra("model")?.let { c.store.model = it }
                if (intent.hasExtra("confirm")) c.store.confirmRisky = intent.getStringExtra("confirm") != "false"
                c.store.speak = "never"
                c.store.setupSeen = true
                c.newConversation()
                Log.i(TAG, "configured; screen control " + if (PilotAccessibilityService.instance != null) "on" else "off")
            }
            "run" -> {
                val text = intent.getStringExtra("text") ?: return
                c.submit(text, voice = intent.getStringExtra("voice") == "true")
                Log.i(TAG, "running: $text")
            }
            "answer" -> {
                val p = c.prompt.value
                if (p == null) Log.i(TAG, "no prompt to answer") else c.answer(p, intent.getStringExtra("answer"))
            }
            "stop" -> c.stop()
            // What Pilot sees right now, on one line, for the test log.
            "screen" -> Log.i(TAG, "screen: " + (PilotAccessibilityService.instance?.readScreen()?.format()?.replace("\n", " ⏎ ") ?: "screen control is off"))
        }
    }

    companion object {
        private const val TAG = "PilotE2E"
    }
}
