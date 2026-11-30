package com.cbantoine.pilot.ui

import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.cbantoine.pilot.BuildConfig
import com.cbantoine.pilot.PilotApp
import com.cbantoine.pilot.R
import com.cbantoine.pilot.agent.Models
import com.cbantoine.pilot.control.ChatItem
import com.cbantoine.pilot.control.Controller
import com.cbantoine.pilot.control.PendingPrompt
import com.cbantoine.pilot.phone.Access
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val controller by lazy { PilotApp.controller(this) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent { PilotTheme { PilotScreen(controller) } }
    }

    override fun onStart() {
        super.onStart()
        controller.screenShown()
    }

    override fun onResume() {
        super.onResume()
        controller.refreshSetup()
    }

    override fun onStop() {
        super.onStop()
        controller.screenHidden()
    }
}

private enum class Page { CHAT, SETUP, SETTINGS }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PilotScreen(controller: Controller) {
    val context = LocalContext.current
    val setupTick by controller.setup.collectAsState()
    val items = remember(setupTick) { Access.items(context) }
    val missingRequired = items.any { it.required && !it.granted }
    var page by remember { mutableStateOf(if (!controller.store.setupSeen || missingRequired) Page.SETUP else Page.CHAT) }
    BackHandler(enabled = page != Page.CHAT) { page = Page.CHAT }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        when (page) {
                            Page.CHAT -> "Pilot"
                            Page.SETUP -> "Set up Pilot"
                            Page.SETTINGS -> "Settings"
                        },
                    )
                },
                navigationIcon = {
                    if (page != Page.CHAT) {
                        IconButton(onClick = { page = Page.CHAT }) { Icon(painterResource(R.drawable.ic_back), contentDescription = "Back") }
                    }
                },
                actions = {
                    if (page == Page.CHAT) {
                        IconButton(onClick = { controller.newConversation() }) {
                            Icon(painterResource(R.drawable.ic_refresh), contentDescription = "New conversation")
                        }
                        IconButton(onClick = { page = Page.SETUP }) {
                            BadgedBox(badge = { if (missingRequired) Badge() }) {
                                Icon(painterResource(R.drawable.ic_tune), contentDescription = "Setup")
                            }
                        }
                        IconButton(onClick = { page = Page.SETTINGS }) {
                            Icon(painterResource(R.drawable.ic_settings), contentDescription = "Settings")
                        }
                    }
                },
            )
        },
    ) { padding ->
        Box(Modifier.padding(padding).fillMaxSize()) {
            when (page) {
                Page.CHAT -> ChatPage(controller)
                Page.SETUP -> SetupPage(controller, items) {
                    controller.store.setupSeen = true
                    page = Page.CHAT
                }
                Page.SETTINGS -> SettingsPage(controller)
            }
        }
    }
}

// ── Chat ──────────────────────────────────────────────────────────────────────────────────────────

@Composable
private fun ChatPage(controller: Controller) {
    val context = LocalContext.current
    val chat by controller.chat.collectAsState()
    val running by controller.running.collectAsState()
    val status by controller.status.collectAsState()
    val prompt by controller.prompt.collectAsState()
    val list = rememberLazyListState()
    LaunchedEffect(chat.size, prompt) { if (chat.isNotEmpty()) list.animateScrollToItem(chat.size - 1) }

    Column(Modifier.fillMaxSize().imePadding()) {
        Box(Modifier.weight(1f)) {
            if (chat.isEmpty()) {
                Hints(Modifier.align(Alignment.Center)) { controller.submit(it, voice = false) }
            }
            LazyColumn(state = list, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(chat, key = { it.id }) { ChatLine(it) }
            }
        }
        prompt?.let { PromptCard(controller, it) }
        if (running) {
            Text(
                status.ifEmpty { "Working…" },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp),
            )
        }
        Composer(
            running = running,
            onSend = { controller.submit(it, voice = false) },
            onMic = { SheetActivity.listen(context) },
            onStop = { controller.stop() },
        )
    }
}

@Composable
private fun Hints(modifier: Modifier, onPick: (String) -> Unit) {
    Column(modifier.padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("What should I do?", style = MaterialTheme.typography.headlineSmall)
        Spacer(Modifier.height(8.dp))
        Text(
            "Type or tap the mic. I can use any app on your phone the way you would.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(16.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
            listOf(
                "Read my notifications",
                "Set an alarm for 7am",
                "Turn the brightness down",
                "Open YouTube and search for lo-fi music",
                "What's on my calendar today?",
            ).forEach { AssistChip(onClick = { onPick(it) }, label = { Text(it) }) }
        }
    }
}

@Composable
private fun ChatLine(item: ChatItem) {
    when (item.kind) {
        ChatItem.Kind.USER -> Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            Bubble(item.text, MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.onPrimaryContainer)
        }
        ChatItem.Kind.PILOT -> Row(Modifier.fillMaxWidth()) {
            Bubble(item.text, MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurfaceVariant)
        }
        ChatItem.Kind.ERROR -> Row(Modifier.fillMaxWidth()) {
            Bubble(item.text, MaterialTheme.colorScheme.errorContainer, MaterialTheme.colorScheme.onErrorContainer)
        }
        ChatItem.Kind.STEP -> Text(
            "•  " + item.text,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 12.dp),
        )
        ChatItem.Kind.INFO -> Text(
            item.text,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.outline,
            modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun Bubble(text: String, bg: androidx.compose.ui.graphics.Color, fg: androidx.compose.ui.graphics.Color) {
    Surface(color = bg, shape = RoundedCornerShape(18.dp), modifier = Modifier.widthIn(max = 320.dp)) {
        Text(text, color = fg, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp))
    }
}

@Composable
private fun PromptCard(controller: Controller, p: PendingPrompt) {
    var answer by remember(p.id) { mutableStateOf("") }
    Card(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
    ) {
        Column(Modifier.padding(16.dp)) {
            Text(
                if (p.kind == PendingPrompt.Kind.CONFIRM) "Pilot needs your OK" else "Pilot is asking",
                style = MaterialTheme.typography.labelLarge,
            )
            Spacer(Modifier.height(4.dp))
            Text(p.text, style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(12.dp))
            if (p.kind == PendingPrompt.Kind.CONFIRM) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedButton(onClick = { controller.answer(p, "no") }) { Text("No, don't") }
                    Button(onClick = { controller.answer(p, "yes") }) { Text("Yes, go ahead") }
                }
            } else {
                if (p.choices.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        p.choices.forEach { c -> AssistChip(onClick = { controller.answer(p, c) }, label = { Text(c) }) }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = answer,
                        onValueChange = { answer = it },
                        modifier = Modifier.weight(1f),
                        placeholder = { Text("Your answer") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                        keyboardActions = KeyboardActions(onSend = { if (answer.isNotBlank()) controller.answer(p, answer) }),
                    )
                    TextButton(onClick = { controller.answer(p, answer.ifBlank { null }) }) { Text(if (answer.isBlank()) "Skip" else "Send") }
                }
            }
        }
    }
}

@Composable
private fun Composer(running: Boolean, onSend: (String) -> Unit, onMic: () -> Unit, onStop: () -> Unit) {
    var text by remember { mutableStateOf("") }
    Surface(tonalElevation = 3.dp) {
        Row(
            Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                modifier = Modifier.weight(1f),
                placeholder = { Text("Tell Pilot what to do") },
                maxLines = 4,
                shape = RoundedCornerShape(24.dp),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = {
                    if (text.isNotBlank()) {
                        onSend(text)
                        text = ""
                    }
                }),
            )
            Spacer(Modifier.size(8.dp))
            when {
                running && text.isBlank() -> FilledIconButton(onClick = onStop, modifier = Modifier.size(52.dp)) {
                    Icon(painterResource(R.drawable.ic_stop), contentDescription = "Stop")
                }
                text.isNotBlank() -> FilledIconButton(
                    onClick = {
                        onSend(text)
                        text = ""
                    },
                    modifier = Modifier.size(52.dp),
                ) { Icon(painterResource(R.drawable.ic_send), contentDescription = "Send") }
                else -> FilledIconButton(onClick = onMic, modifier = Modifier.size(52.dp), shape = CircleShape) {
                    Icon(painterResource(R.drawable.ic_mic), contentDescription = "Talk")
                }
            }
        }
    }
}

// ── Setup ─────────────────────────────────────────────────────────────────────────────────────────

@Composable
private fun SetupPage(controller: Controller, items: List<Access.Item>, onDone: () -> Unit) {
    val context = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { controller.refreshSetup() }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Text(
            "Pilot does what you ask by using your phone for you. Give it as much access as you like: the two marked " +
                "Required are all it needs to start, and each of the others unlocks more.",
            style = MaterialTheme.typography.bodyMedium,
        )
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(onClick = { ask.launch(Access.allRuntime(context).toTypedArray()) }) { Text("Allow all permissions") }
            OutlinedButton(onClick = onDone) { Text("Done") }
        }
        Spacer(Modifier.height(16.dp))
        items.forEach { item ->
            SetupRow(controller, item) {
                when (item.kind) {
                    Access.Kind.RUNTIME -> ask.launch(item.permissions.toTypedArray())
                    Access.Kind.SPECIAL -> item.settings?.let { runCatching { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
                    Access.Kind.KEY -> {}
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun SetupRow(controller: Controller, item: Access.Item, onGrant: () -> Unit) {
    val context = LocalContext.current
    Card(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(item.title, style = MaterialTheme.typography.titleMedium)
                        if (item.required) {
                            Spacer(Modifier.size(8.dp))
                            Text("Required", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                    Text(item.why, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Spacer(Modifier.size(8.dp))
                if (item.granted) {
                    Icon(painterResource(R.drawable.ic_check), contentDescription = "Done", tint = MaterialTheme.colorScheme.primary)
                } else if (item.kind != Access.Kind.KEY) {
                    FilledTonalButton(onClick = onGrant) { Text("Turn on") }
                }
            }
            if (item.kind == Access.Kind.KEY) {
                Spacer(Modifier.height(8.dp))
                KeyField(controller)
            }
            if (item.id == "screen" && !item.granted && Build.VERSION.SDK_INT >= 33) {
                Spacer(Modifier.height(8.dp))
                Text(
                    "If Pilot is greyed out in that list (Android does this for apps installed from a file): open App info, " +
                        "tap ⋮ in the top corner, choose Allow restricted settings, then come back and tap Turn on again.",
                    style = MaterialTheme.typography.bodySmall,
                )
                TextButton(onClick = { runCatching { context.startActivity(Access.appInfo(context).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }) {
                    Text("Open App info")
                }
            }
        }
    }
}

@Composable
private fun KeyField(controller: Controller) {
    val scope = rememberCoroutineScope()
    var saved by remember { mutableStateOf(controller.store.apiKey()) }
    var editing by remember { mutableStateOf(saved == null) }
    var key by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<String?>(null) }
    if (!editing && saved != null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Saved: ••••${saved!!.takeLast(4)}", modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            TextButton(onClick = { scope.launch { result = "Checking…"; result = controller.testKey() } }) { Text("Test") }
            TextButton(onClick = { editing = true; key = "" }) { Text("Change") }
        }
    } else {
        OutlinedTextField(
            value = key,
            onValueChange = { key = it.trim() },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("API key (sk-ant-…)") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
        )
        Row {
            TextButton(
                enabled = key.length > 20,
                onClick = {
                    controller.store.setApiKey(key)
                    saved = controller.store.apiKey()
                    editing = false
                    controller.refreshSetup()
                    scope.launch { result = "Checking…"; result = controller.testKey() }
                },
            ) { Text("Save") }
            if (saved != null) TextButton(onClick = { editing = false }) { Text("Cancel") }
        }
        Text(
            "Create one at console.anthropic.com → API keys. It's stored encrypted on this phone and only sent to Anthropic.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    result?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary) }
}

// ── Settings ──────────────────────────────────────────────────────────────────────────────────────

@Composable
private fun SettingsPage(controller: Controller) {
    var tick by remember { mutableIntStateOf(0) }
    val refresh: () -> Unit = { tick++ }
    androidx.compose.runtime.key(tick) { SettingsContent(controller, refresh) }
}

@Composable
private fun SettingsContent(controller: Controller, refresh: () -> Unit) {
    val store = controller.store
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Section("Claude API key") { KeyField(controller) }

        Section("Model") {
            Models.all.forEach { m ->
                Choice(selected = store.model == m, title = Models.label(m), detail = Models.blurb(m)) { store.model = m; refresh() }
            }
        }

        Section("Thinking") {
            listOf(
                "low" to ("Quick" to "Fewer, faster steps. Good for simple commands."),
                "medium" to ("Balanced" to "The default."),
                "high" to ("Thorough" to "Slower and costs more, for long or fiddly tasks."),
            ).forEach { (value, text) ->
                Choice(selected = store.effort == value, title = text.first, detail = text.second) { store.effort = value; refresh() }
            }
            Toggle(
                "Fast mode",
                "Claude Opus only: answers up to 2.5× faster, at twice the price.",
                store.fast,
                enabled = Models.supportsFast(store.model),
            ) { store.fast = it; refresh() }
        }

        Section("Safety") {
            Toggle(
                "Ask before risky actions",
                "Pilot asks you first before it sends, posts, buys, pays, deletes or calls anything. Turn off to let it act on its own.",
                store.confirmRisky,
            ) { store.confirmRisky = it; refresh() }
        }

        Section("Voice") {
            listOf("voice" to "After voice commands", "always" to "Always", "never" to "Never").forEach { (value, title) ->
                Choice(selected = store.speak == value, title = "Speak replies: $title", detail = null) { store.speak = value; refresh() }
            }
            Toggle(
                "Keep listening",
                "After answering a voice command out loud, listen for the next one.",
                store.keepListening,
            ) { store.keepListening = it; refresh() }
        }

        Section("What Pilot remembers about you") {
            val facts = store.memories()
            if (facts.isEmpty()) {
                Text("Nothing yet. Say \"remember that my wife is Sarah\" and Pilot keeps it for later.", style = MaterialTheme.typography.bodySmall)
            }
            facts.forEachIndexed { i, f ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(f, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    IconButton(onClick = { store.removeMemory(i); refresh() }) {
                        Icon(painterResource(R.drawable.ic_close), contentDescription = "Forget")
                    }
                }
            }
            if (facts.isNotEmpty()) TextButton(onClick = { store.clearMemories(); refresh() }) { Text("Forget everything") }
        }

        Section("Usage since Pilot started") {
            val u = controller.agent.usage
            Text(
                "${u.requests} requests to Claude · ${"%,d".format(u.input + u.cacheRead + u.cacheWrite)} tokens in " +
                    "(${"%,d".format(u.cacheRead)} from cache) · ${"%,d".format(u.output)} out",
                style = MaterialTheme.typography.bodyMedium,
            )
            Text(
                "A few cents per task with Opus is typical; Haiku is around 40 times cheaper. Exact costs are on console.anthropic.com.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        Section("Chat") {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = { controller.newConversation() }) { Text("New conversation") }
                OutlinedButton(onClick = { controller.clearChat() }) { Text("Clear chat") }
            }
        }

        Text(
            "Pilot ${BuildConfig.VERSION_NAME}",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.outline,
            modifier = Modifier.padding(vertical = 16.dp),
        )
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 16.dp, bottom = 6.dp))
    content()
    Spacer(Modifier.height(8.dp))
    HorizontalDivider()
}

@Composable
private fun Choice(selected: Boolean, title: String, detail: String?, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().selectable(selected = selected, onClick = onClick).padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = onClick)
        Column(Modifier.padding(start = 8.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            if (!detail.isNullOrEmpty()) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun Toggle(title: String, detail: String, value: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(enabled = enabled) { onChange(!value) }.padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = value && enabled, onCheckedChange = onChange, enabled = enabled)
    }
}
