package com.cbantoine.pilot

import android.app.Application
import android.content.Context
import com.cbantoine.pilot.control.Controller

class PilotApp : Application() {
    lateinit var controller: Controller
        private set

    override fun onCreate() {
        super.onCreate()
        controller = Controller(this)
    }

    companion object {
        fun controller(context: Context): Controller = (context.applicationContext as PilotApp).controller
    }
}
