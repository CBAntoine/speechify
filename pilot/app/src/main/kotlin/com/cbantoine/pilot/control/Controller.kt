package com.cbantoine.pilot.control

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.anthropic.client.AnthropicClient
import com.anthropic.client.okhttp.AnthropicOkHttpClient
import com.cbantoine.pilot.BuildConfig
import com.cbantoine.pilot.R
import com.cbantoine.pilot.agent.Agent
import com.cbantoine.pilot.agent.AgentConfig
import com.cbantoine.pilot.agent.AgentException
import com.cbantoine.pilot.agent.AgentHost
import com.cbantoine.pilot.agent.CoreTools
import com.cbantoine.pilot.agent.Shot
import com.cbantoine.pilot.agent.Tool
import com.cbantoine.pilot.phone.CommsTools
import com.cbantoine.pilot.phone.DeviceTools
import com.cbantoine.pilot.phone.PilotAccessibilityService
import com.cbantoine.pilot.phone.ScreenTools
import com.cbantoine.pilot.ui.MainActivity
import com.cbantoine.pilot.ui.SheetActivity
import com.cbantoine.pilot.voice.Speech
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Duration
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

/** One line in Pilot's chat. */
data class ChatItem(val id: Long, val kind: Kind, val text: String, val time: Long) {
    enum class Kind { USER, PILOT, STEP, ERROR, INFO }
}

/** A question waiting for the user: approve an action, or answer something. */
class PendingPrompt(val id: Long, val kind: Kind, val text: String, val choices: List<String>, val voice: Boolean) {
    enum class Kind { CONFIRM, ASK }

    internal val answer = CompletableDeferred<String?>()
}

/**
 * Runs Pilot: takes commands from the chat, the voice sheet, the tile and the assistant button, runs
 * the agent, keeps the chat log, puts up questions for the user, and speaks replies.
 */
class Controller(private val app: Context) : AgentHost {
    val store = Store(app)
    val speech = Speech(app)
    private val screenTools = ScreenTools(app)
    private val comms = CommsTools(app)
    private val device = DeviceTools(app, screenTools)
    val agent = Agent(this, ::toolsFor, ::client)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var job: Job? = null
    private val ids = AtomicLong(System.currentTimeMillis())
    private val chatFile = File(app.filesDir, "chat.json")

    private val _chat = MutableStateFlow(loadChat())
    val chat: StateFlow<List<ChatItem>> = _chat
    private val _running = MutableStateFlow(false)
    val running: StateFlow<Boolean> = _running
    private val _status = MutableStateFlow("")
    val status: StateFlow<String> = _status
    private val _prompt = MutableStateFlow<PendingPrompt?>(null)
    val prompt: StateFlow<PendingPrompt?> = _prompt
    /** Bumped when a permission or service changes, so the setup screen re-checks. */
    private val _setup = MutableStateFlow(0)
    val setup: StateFlow<Int> = _setup

    @Volatile private var voiceRun = false
    @Volatile private var visibleScreens = 0

    fun toolsFor(confirmations: Boolean): List<Tool> =
        CoreTools.all(confirmations) + screenTools.all() + comms.all() + device.all()

    // ── Claude ────────────────────────────────────────────────────────────────────────────────────

    private var cached: Pair<String, AnthropicClient>? = null

    @Synchronized
    fun client(@Suppress("UNUSED_PARAMETER") config: AgentConfig? = null): AnthropicClient {
        val key = store.apiKey() ?: throw AgentException("Add your Claude API key in Pilot's settings first.")
        val base = if (BuildConfig.BUILD_TYPE == "e2e") store.testBaseUrl else null
        val id = "$key|$base"
        cached?.let { if (it.first == id) return it.second }
        val builder = AnthropicOkHttpClient.builder()
            .apiKey(key)
            .timeout(Duration.ofMinutes(5))
            .maxRetries(2)
        if (base != null) builder.baseUrl(base)
        val c = builder.build()
        cached?.second?.let { old -> runCatching { old.close() } }
        cached = id to c
        return c
    }

    /** Checks the API key against the chosen model without spending tokens (the Models API is free). */
    suspend fun testKey(): String = withContext(Dispatchers.IO) {
        try {
            client().models().retrieve(store.model)
            "Your key works with ${com.cbantoine.pilot.agent.Models.label(store.model)}."
        } catch (e: AgentException) {
            e.message ?: "Add a key first."
        } catch (e: Exception) {
            Agent.friendly(e, store.config())
        }
    }

    // ── Running commands ──────────────────────────────────────────────────────────────────────────

    /** Runs a command; a new one stops whatever was running. */
    fun submit(text: String, voice: Boolean) {
        val command = text.trim()
        if (command.isEmpty()) return
        val previous = job
        job = scope.launch {
            previous?.cancelAndJoin()
            run(command, voice)
        }
    }

    fun stop() {
        job?.cancel()
        _prompt.value?.answer?.complete(null)
        speech.stop()
    }

    fun newConversation() {
        stop()
        agent.reset()
        add(ChatItem.Kind.INFO, "New conversation.")
    }

    fun clearChat() {
        _chat.value = emptyList()
        saveChat()
    }

    private suspend fun run(command: String, voice: Boolean) {
        add(ChatItem.Kind.USER, command)
        if (store.apiKey() == null) {
            val msg = "Add your Claude API key first: open Pilot and tap Settings."
            add(ChatItem.Kind.ERROR, msg)
            if (voice) speech.say(msg)
            return
        }
        voiceRun = voice
        _running.value = true
        working(true)
        try {
            // From the voice sheet: give the app underneath a moment to come back to the front.
            if (voice) delay(400)
            val reply = agent.run(command, voice, store.config())
            Log.i(TAG, "Reply: " + reply.replace("\n", " ⏎ "))
            add(ChatItem.Kind.PILOT, reply)
            done(reply, voice)
        } catch (e: CancellationException) {
            add(ChatItem.Kind.INFO, "Stopped.")
            PilotAccessibilityService.instance?.overlay?.hide()
            throw e
        } catch (e: AgentException) {
            val msg = e.message ?: "Something went wrong."
            Log.w(TAG, "Command failed: $msg", e.cause)
            add(ChatItem.Kind.ERROR, msg)
            done(msg, voice)
        } catch (e: Exception) {
            Log.e(TAG, "Command crashed", e)
            val msg = "Something went wrong: ${e.message ?: e.javaClass.simpleName}"
            add(ChatItem.Kind.ERROR, msg)
            done(msg, voice)
        } finally {
            _running.value = false
            _status.value = ""
            _prompt.value = null
            working(false)
        }
    }

    private fun done(text: String, voice: Boolean) {
        PilotAccessibilityService.instance?.overlay?.flash(text, if (text.length > 80) 8000 else 5000)
        if (shouldSpeak(voice)) {
            speech.say(text) {
                if (voice && store.keepListening && visibleScreens == 0) SheetActivity.listen(app)
            }
        }
    }

    private fun shouldSpeak(voice: Boolean) = when (store.speak) {
        "always" -> true
        "never" -> false
        else -> voice
    }

    // ── AgentHost ─────────────────────────────────────────────────────────────────────────────────

    override fun onStep(text: String) {
        Log.i(TAG, "Step: $text")
        add(ChatItem.Kind.STEP, text)
    }

    override fun onStatus(text: String) {
        _status.value = text
        PilotAccessibilityService.instance?.overlay?.show(text)
        updateWorking(text)
    }

    override suspend fun confirm(summary: String): Boolean =
        YesAnswers.isYes(waitFor(PendingPrompt.Kind.CONFIRM, summary, emptyList()))

    override suspend fun ask(question: String, choices: List<String>): String? =
        waitFor(PendingPrompt.Kind.ASK, question, choices)

    private suspend fun waitFor(kind: PendingPrompt.Kind, text: String, choices: List<String>): String? {
        val p = PendingPrompt(ids.incrementAndGet(), kind, text, choices, voiceRun)
        _prompt.value = p
        Log.i(TAG, "Waiting for the user: $kind $text")
        PilotAccessibilityService.instance?.overlay?.show(if (kind == PendingPrompt.Kind.CONFIRM) "Waiting for your OK…" else "Waiting for your answer…")
        // The sheet listens for a spoken yes or no, so voice commands always get it; typed ones
        // answer on the chat screen when it's open.
        if (visibleScreens == 0 || voiceRun) SheetActivity.prompt(app)
        if (shouldSpeak(voiceRun)) speech.say(if (kind == PendingPrompt.Kind.CONFIRM) "$text. Should I go ahead?" else text)
        return try {
            val answer = withTimeoutOrNull(PROMPT_TIMEOUT_MS) { p.answer.await() }
            add(ChatItem.Kind.INFO, describeAnswer(kind, text, answer))
            answer
        } finally {
            if (_prompt.value === p) _prompt.value = null
        }
    }

    private fun describeAnswer(kind: PendingPrompt.Kind, text: String, answer: String?): String = when {
        kind == PendingPrompt.Kind.CONFIRM -> if (YesAnswers.isYes(answer)) "You allowed: $text" else "You said no: $text"
        answer == null -> "No answer to: $text"
        else -> "You answered: $answer"
    }

    /** Called by the chat screen and the sheet. */
    fun answer(p: PendingPrompt, value: String?) {
        p.answer.complete(value)
    }

    override suspend fun observe(): String? {
        val s = PilotAccessibilityService.instance ?: return null
        s.awaitIdle()
        return withContext(Dispatchers.Default) { runCatching { s.readScreen().format() }.getOrNull() }
    }

    override suspend fun screenshot(): Shot? = PilotAccessibilityService.instance?.screenshot()

    override fun context(): String = buildString {
        val now = ZonedDateTime.now()
        append("Now: ").append(now.format(DateTimeFormatter.ofPattern("EEEE d MMMM yyyy, HH:mm", Locale.ENGLISH)))
        append(" (").append(now.zone.id).append(")\n")
        append("Phone: ").append(Build.MANUFACTURER).append(' ').append(Build.MODEL)
        append(", Android ").append(Build.VERSION.RELEASE)
        val summary = runCatching { device.summary() }.getOrDefault("")
        if (summary.isNotEmpty()) append(" · ").append(summary)
        append('\n')
        if (PilotAccessibilityService.instance == null) append("Screen control: off\n")
        val facts = store.memories()
        if (facts.isNotEmpty()) {
            append("Things the user asked you to remember:\n")
            facts.forEach { append("- ").append(it).append('\n') }
        }
    }.trimEnd()

    override fun remember(fact: String): String = store.remember(fact).also { bumpSetup() }

    override fun forget(words: String): String = store.forget(words).also { bumpSetup() }

    // ── Screens and setup ─────────────────────────────────────────────────────────────────────────

    fun screenShown() {
        visibleScreens++
    }

    fun screenHidden() {
        visibleScreens = (visibleScreens - 1).coerceAtLeast(0)
    }

    fun refreshSetup() = bumpSetup()

    private fun bumpSetup() {
        _setup.value = _setup.value + 1
    }

    // ── Chat log ──────────────────────────────────────────────────────────────────────────────────

    private fun add(kind: ChatItem.Kind, text: String) {
        val item = ChatItem(ids.incrementAndGet(), kind, text, System.currentTimeMillis())
        _chat.value = (_chat.value + item).takeLast(MAX_CHAT)
        saveChat()
    }

    private fun loadChat(): List<ChatItem> = runCatching {
        val a = JSONArray(chatFile.readText())
        List(a.length()) { i ->
            val o = a.getJSONObject(i)
            ChatItem(o.getLong("id"), ChatItem.Kind.valueOf(o.getString("kind")), o.getString("text"), o.getLong("time"))
        }
    }.getOrDefault(emptyList())

    private fun saveChat() {
        val snapshot = _chat.value
        scope.launch(Dispatchers.IO) {
            runCatching {
                val a = JSONArray()
                snapshot.forEach { a.put(JSONObject().put("id", it.id).put("kind", it.kind.name).put("text", it.text).put("time", it.time)) }
                val tmp = File(chatFile.path + ".tmp")
                tmp.writeText(a.toString())
                tmp.renameTo(chatFile)
            }
        }
    }

    // ── "Pilot is working" notification, with Stop ────────────────────────────────────────────────

    private val notifications get() = app.getSystemService(NotificationManager::class.java)

    private fun canNotify() = Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(app, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun working(on: Boolean) {
        if (!on) {
            notifications.cancel(NOTIFICATION_ID)
            return
        }
        updateWorking("Working…")
    }

    private fun updateWorking(text: String) {
        if (!_running.value || !canNotify()) return
        if (Build.VERSION.SDK_INT >= 26 && notifications.getNotificationChannel(CHANNEL) == null) {
            notifications.createNotificationChannel(NotificationChannel(CHANNEL, "Pilot at work", NotificationManager.IMPORTANCE_LOW))
        }
        val open = PendingIntent.getActivity(app, 0, Intent(app, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getBroadcast(
            app, 1, Intent(app, StopReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(app, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_pilot)
            .setContentTitle("Pilot is working")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setContentIntent(open)
            .addAction(R.drawable.ic_stop, "Stop", stop)
            .build()
        runCatching { notifications.notify(NOTIFICATION_ID, n) }
    }

    companion object {
        private const val TAG = "Pilot"
        private const val CHANNEL = "working"
        private const val NOTIFICATION_ID = 7
        private const val MAX_CHAT = 400
        private const val PROMPT_TIMEOUT_MS = 3 * 60_000L
    }
}

/** What counts as "yes" from the buttons ("yes") or a spoken answer. */
object YesAnswers {
    fun isYes(answer: String?) = answer != null && (answer == "yes" || com.cbantoine.pilot.agent.YesNo.parse(answer) == true)
}
