package com.cbantoine.bloodline

import android.app.Application
import com.cbantoine.bloodline.bot.Notify

class BloodlineApp : Application() {
    lateinit var bot: Bot
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        Notify.channels(this)
        bot = Bot(this)
    }

    companion object {
        lateinit var instance: BloodlineApp
            private set
        val bot: Bot get() = instance.bot
    }
}
