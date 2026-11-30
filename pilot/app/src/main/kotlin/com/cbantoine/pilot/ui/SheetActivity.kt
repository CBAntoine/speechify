package com.cbantoine.pilot.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import com.cbantoine.pilot.PilotApp
import com.cbantoine.pilot.R
import com.cbantoine.pilot.agent.YesNo
import com.cbantoine.pilot.control.PendingPrompt
import com.cbantoine.pilot.phone.PilotAccessibilityService
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * The sheet that slides up over whatever app is open: Pilot listening for a command, or asking for an
 * OK or an answer while it works. Opened by the Quick Settings tile, the accessibility button, the
 * assistant gesture, the app shortcut, a headset button, and by Pilot itself when it has a question.
 */
class SheetActivity : ComponentActivity() {
    companion object {
        const val ACTION_LISTEN = "com.cbantoine.pilot.LISTEN"
        const val ACTION_PROMPT = "com.cbantoine.pilot.PROMPT"

        fun listenIntent(context: Context): Intent =
            Intent(context, SheetActivity::class.java).setAction(ACTION_LISTEN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

        fun listen(context: Context) = open(context, listenIntent(context))

        fun prompt(context: Context) = open(
            context,
            Intent(context, SheetActivity::class.java).setAction(ACTION_PROMPT).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )

        /** Opens over whatever app is in front. From the accessibility service, Android allows that from the background. */
        private fun open(context: Context, intent: Intent) = runCatching {
            val service = PilotAccessibilityService.instance
            if (service != null) service.launch(intent) else context.startActivity(intent)
        }
    }

    private enum class Mode { LISTEN, PROMPT }

    private val controller by lazy { PilotApp.controller(this) }
    private var mode by mutableStateOf(Mode.LISTEN)
    private var listening by mutableStateOf(false)
    private var heard by mutableStateOf("")
    private var note by mutableStateOf<String?>(null)
    private var typing by mutableStateOf(false)
    private var level by mutableFloatStateOf(0f)
    private var recognizer: SpeechRecognizer? = null
    private var askingPermission = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { PilotTheme { Sheet() } }
        handle(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    override fun onStart() {
        super.onStart()
        controller.screenShown()
    }

    override fun onStop() {
        super.onStop()
        controller.screenHidden()
        stopListening()
        // A command sheet left behind (the user switched apps) has nothing more to do.
        if (mode == Mode.LISTEN && !isChangingConfigurations && !askingPermission) finish()
    }

    override fun onDestroy() {
        recognizer?.destroy()
        recognizer = null
        super.onDestroy()
    }

    private fun handle(intent: Intent?) {
        heard = ""
        note = null
        mode = if (intent?.action == ACTION_PROMPT) Mode.PROMPT else Mode.LISTEN
        if (mode == Mode.LISTEN) {
            controller.speech.stop()
            startListening()
        } else {
            val p = controller.prompt.value ?: return finish()
            typing = p.kind == PendingPrompt.Kind.ASK && !p.voice
            if (p.voice) {
                // Listen for the answer once Pilot has finished asking out loud.
                lifecycleScope.launch {
                    controller.speech.speaking.first { !it }
                    if (controller.prompt.value === p) startListening()
                }
            }
        }
        lifecycleScope.launch {
            controller.prompt.collect { p -> if (mode == Mode.PROMPT && p == null) finish() }
        }
    }

    // ── Listening ─────────────────────────────────────────────────────────────────────────────────

    private fun startListening() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            askingPermission = true
            askMic.launch(Manifest.permission.RECORD_AUDIO)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            note = "Speech recognition isn't available on this phone, so type instead."
            typing = true
            return
        }
        recognizer?.destroy()
        val r = SpeechRecognizer.createSpeechRecognizer(this)
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                listening = true
                note = null
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {
                level = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
            }

            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {
                listening = false
                level = 0f
            }

            override fun onError(error: Int) {
                listening = false
                level = 0f
                note = when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "I didn't catch that. Tap the mic to try again."
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Pilot needs the microphone permission."
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Speech recognition needs a connection. Type instead."
                    else -> "The microphone didn't work ($error). Tap it to try again, or type."
                }
            }

            override fun onResults(results: Bundle?) {
                listening = false
                level = 0f
                val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                if (text.isBlank()) note = "I didn't catch that. Tap the mic to try again." else deliver(text, spoken = true)
            }

            override fun onPartialResults(partialResults: Bundle?) {
                partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { heard = it }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
        recognizer = r
        heard = ""
        listening = true
        r.startListening(intent)
    }

    private fun stopListening() {
        recognizer?.cancel()
        listening = false
        level = 0f
    }

    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        askingPermission = false
        if (granted) {
            startListening()
        } else {
            note = "Without the microphone, type instead."
            typing = true
        }
    }

    private fun deliver(text: String, spoken: Boolean) {
        heard = text
        when (mode) {
            Mode.LISTEN -> {
                controller.submit(text, voice = spoken)
                finish()
            }
            Mode.PROMPT -> {
                val p = controller.prompt.value ?: return finish()
                if (p.kind == PendingPrompt.Kind.CONFIRM) {
                    when (YesNo.parse(text)) {
                        true -> answer(p, "yes")
                        false -> answer(p, "no")
                        null -> note = "Say yes or no, or tap a button."
                    }
                } else {
                    answer(p, text)
                }
            }
        }
    }

    private fun answer(p: PendingPrompt, value: String?) {
        stopListening()
        controller.answer(p, value)
        finish()
    }

    // ── UI ────────────────────────────────────────────────────────────────────────────────────────

    @Composable
    private fun Sheet() {
        val prompt by controller.prompt.collectAsState()
        Box(
            Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.32f))
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                    if (mode == Mode.LISTEN) finish()
                },
            contentAlignment = Alignment.BottomCenter,
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {},
                shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
                tonalElevation = 6.dp,
                shadowElevation = 12.dp,
            ) {
                Column(
                    Modifier
                        .navigationBarsPadding()
                        .imePadding()
                        .padding(horizontal = 24.dp, vertical = 20.dp),
                ) {
                    val p = prompt
                    if (mode == Mode.PROMPT && p != null) PromptContent(p) else ListenContent()
                }
            }
        }
    }

    @Composable
    private fun ListenContent() {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (listening) "Listening…" else "Tell Pilot what to do",
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = { finish() }) { Icon(painterResource(R.drawable.ic_close), contentDescription = "Close") }
        }
        Spacer(Modifier.height(8.dp))
        Text(
            heard.ifEmpty { if (listening) "Say something like \"text Mom I'm on my way\" or \"turn on Do Not Disturb\"." else "" },
            style = MaterialTheme.typography.bodyLarge,
            color = if (heard.isEmpty()) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
        )
        note?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(16.dp))
        if (typing) TypeBox("Type a command") { deliver(it, spoken = false) }
        Spacer(Modifier.height(12.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { typing = !typing; if (typing) stopListening() }) {
                Icon(painterResource(R.drawable.ic_keyboard), contentDescription = "Type instead")
            }
            Spacer(Modifier.width(24.dp))
            MicButton()
            Spacer(Modifier.width(72.dp))
        }
    }

    @Composable
    private fun MicButton() {
        val pulse by animateFloatAsState(if (listening) 1f + level * 0.35f else 1f, label = "mic")
        FilledIconButton(
            onClick = { if (listening) stopListening() else startListening() },
            modifier = Modifier.size(72.dp).scale(pulse),
            shape = CircleShape,
        ) {
            Icon(painterResource(if (listening) R.drawable.ic_stop else R.drawable.ic_mic), contentDescription = if (listening) "Stop listening" else "Talk", modifier = Modifier.size(32.dp))
        }
    }

    @Composable
    private fun PromptContent(p: PendingPrompt) {
        val confirm = p.kind == PendingPrompt.Kind.CONFIRM
        Text(
            if (confirm) "Pilot needs your OK" else "Pilot is asking",
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.primary,
        )
        Spacer(Modifier.height(6.dp))
        Text(p.text, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Medium)
        if (heard.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text("“$heard”", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        note?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
        }
        Spacer(Modifier.height(16.dp))
        if (confirm) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(onClick = { answer(p, "no") }, modifier = Modifier.weight(1f)) { Text("No, don't") }
                Button(onClick = { answer(p, "yes") }, modifier = Modifier.weight(1f)) { Text("Yes, go ahead") }
            }
        } else {
            if (p.choices.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    p.choices.forEach { c -> AssistChip(onClick = { answer(p, c) }, label = { Text(c) }) }
                }
                Spacer(Modifier.height(8.dp))
            }
            if (typing) TypeBox("Your answer") { answer(p, it) }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(onClick = { answer(p, null) }) { Text("Skip") }
                Spacer(Modifier.weight(1f))
                IconButton(onClick = { typing = !typing; if (typing) stopListening() }) {
                    Icon(painterResource(R.drawable.ic_keyboard), contentDescription = "Type the answer")
                }
                FilledIconButton(onClick = { if (listening) stopListening() else startListening() }) {
                    Icon(painterResource(if (listening) R.drawable.ic_stop else R.drawable.ic_mic), contentDescription = "Answer by voice")
                }
            }
        }
        if (confirm && listening) {
            Spacer(Modifier.height(8.dp))
            Text("Listening for yes or no…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }

    @Composable
    private fun TypeBox(hint: String, onSend: (String) -> Unit) {
        var text by remember { mutableStateOf("") }
        LaunchedEffect(Unit) { stopListening() }
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                placeholder = { Text(hint) },
                modifier = Modifier.weight(1f),
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = { if (text.isNotBlank()) onSend(text) }),
            )
            IconButton(onClick = { if (text.isNotBlank()) onSend(text) }) {
                Icon(painterResource(R.drawable.ic_send), contentDescription = "Send")
            }
        }
    }
}
