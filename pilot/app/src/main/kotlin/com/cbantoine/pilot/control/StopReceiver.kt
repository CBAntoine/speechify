package com.cbantoine.pilot.control

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.cbantoine.pilot.PilotApp

/** The Stop button on the "Pilot is working" notification. */
class StopReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        PilotApp.controller(context).stop()
    }
}
