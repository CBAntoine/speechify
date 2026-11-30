package com.cbantoine.pilot.voice

import android.content.Context
import android.media.AudioAttributes
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Pilot's voice: the phone's own text-to-speech engine. */
class Speech(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var failed = false
    private val queued = ArrayList<Pair<String, (() -> Unit)?>>()
    private val after = ConcurrentHashMap<String, () -> Unit>()

    private val _speaking = MutableStateFlow(false)
    val speaking: StateFlow<Boolean> = _speaking

    /** Says [text], replacing anything being said; runs [then] on the main thread when it's done. */
    fun say(text: String, then: (() -> Unit)? = null) {
        // Speaking from now on, so nobody starts listening in the gap before the voice begins.
        if (!failed) _speaking.value = true
        main.post {
            if (failed) {
                _speaking.value = false
                then?.invoke()
                return@post
            }
            val engine = tts ?: TextToSpeech(context) { status -> main.post { onInit(status) } }.also { tts = it }
            if (!ready) {
                queued += text to then
                return@post
            }
            speakNow(engine, text, then)
        }
    }

    fun stop() = main.post {
        tts?.stop()
        _speaking.value = false
        val pending = after.values.toList()
        after.clear()
        pending.forEach { it() }
    }

    private fun onInit(status: Int) {
        val engine = tts ?: return
        if (status != TextToSpeech.SUCCESS) {
            failed = true
            _speaking.value = false
            queued.forEach { it.second?.invoke() }
            queued.clear()
            return
        }
        ready = true
        engine.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {
                _speaking.value = true
            }

            override fun onDone(utteranceId: String?) = finished(utteranceId)

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = finished(utteranceId)

            override fun onError(utteranceId: String?, errorCode: Int) = finished(utteranceId)
        })
        val waiting = queued.toList()
        queued.clear()
        // Only the last queued line matters: each one replaces the one before.
        waiting.dropLast(1).forEach { it.second?.invoke() }
        waiting.lastOrNull()?.let { speakNow(engine, it.first, it.second) }
    }

    private fun finished(id: String?) {
        main.post {
            _speaking.value = false
            id?.let { after.remove(it)?.invoke() }
        }
    }

    private fun speakNow(engine: TextToSpeech, text: String, then: (() -> Unit)?) {
        val id = UUID.randomUUID().toString()
        // A new line cuts off the one being said: let whoever waited on it carry on.
        val cut = after.values.toList()
        after.clear()
        cut.forEach { it() }
        if (then != null) after[id] = then
        _speaking.value = true
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
    }
}
