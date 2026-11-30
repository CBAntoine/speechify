package com.cbantoine.pilot.agent

import com.anthropic.client.AnthropicClient
import com.anthropic.core.JsonValue
import com.anthropic.errors.AnthropicIoException
import com.anthropic.errors.AnthropicServiceException
import com.anthropic.errors.BadRequestException
import com.anthropic.errors.GatewayTimeoutException
import com.anthropic.errors.InternalServerException
import com.anthropic.errors.NotFoundException
import com.anthropic.errors.OverloadedException
import com.anthropic.errors.PaymentRequiredException
import com.anthropic.errors.PermissionDeniedException
import com.anthropic.errors.RateLimitException
import com.anthropic.errors.ServiceUnavailableException
import com.anthropic.errors.UnauthorizedException
import com.anthropic.models.beta.messages.BetaBase64ImageSource
import com.anthropic.models.beta.messages.BetaCacheControlEphemeral
import com.anthropic.models.beta.messages.BetaClearToolUses20250919Edit
import com.anthropic.models.beta.messages.BetaContentBlockParam
import com.anthropic.models.beta.messages.BetaContextManagementConfig
import com.anthropic.models.beta.messages.BetaFallbacksParam
import com.anthropic.models.beta.messages.BetaInputTokensClearAtLeast
import com.anthropic.models.beta.messages.BetaMessage
import com.anthropic.models.beta.messages.BetaMessageParam
import com.anthropic.models.beta.messages.BetaOutputConfig
import com.anthropic.models.beta.messages.BetaStopReason
import com.anthropic.models.beta.messages.BetaTextBlockParam
import com.anthropic.models.beta.messages.BetaThinkingConfigAdaptive
import com.anthropic.models.beta.messages.BetaTool
import com.anthropic.models.beta.messages.BetaToolResultBlockParam
import com.anthropic.models.beta.messages.BetaToolUseBlock
import com.anthropic.models.beta.messages.MessageCreateParams
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.future.await
import java.util.Base64

/** A failure to show the user, already in plain words. */
class AgentException(message: String, cause: Throwable? = null) : Exception(message, cause)

/**
 * Pilot's loop. Each command goes to Claude with the current screen; Claude answers with tool calls
 * (tap, type, open an app, send a text…); Pilot runs them, sends back what happened and the new screen,
 * and repeats until Claude replies in words.
 *
 * Follow-up commands continue the same conversation for a while ("now send it to Dad too"). The
 * history is only ever appended to, as Claude's preserved thinking requires; old screens are cleared
 * server-side by context editing once the conversation gets long.
 */
class Agent(
    private val host: AgentHost,
    private val toolsFor: (confirmations: Boolean) -> List<Tool>,
    private val clientFor: (AgentConfig) -> AnthropicClient,
    private val now: () -> Long = System::currentTimeMillis,
) {
    data class Usage(
        val requests: Int = 0,
        val input: Long = 0,
        val output: Long = 0,
        val cacheRead: Long = 0,
        val cacheWrite: Long = 0,
    )

    private val history = ArrayList<BetaMessageParam>()
    private var conversation: String? = null
    private var lastUsed = 0L
    private var pendingIds: List<String> = emptyList()
    private var stepCount = 0
    private var lastApprovalStep = -100

    /** Tokens used since the app started, for the settings screen. */
    @Volatile var usage = Usage()
        private set

    /** Messages in the current conversation. */
    val size: Int get() = history.size

    /** Starts a fresh conversation. */
    fun reset() {
        history.clear()
        pendingIds = emptyList()
        conversation = null
    }

    /** Runs one command to the end and returns Pilot's reply. Throws [AgentException] with a message for the user. */
    suspend fun run(command: String, voice: Boolean, config: AgentConfig): String {
        // The system prompt and tool list depend on these, and they can't change mid-conversation.
        val key = "${config.model}|${config.confirmRisky}"
        if (key != conversation || now() - lastUsed > IDLE_MS) reset()
        conversation = key

        val tools = toolsFor(config.confirmRisky)
        val byName = tools.associateBy { it.name }
        val betaTools = tools.map(::toBeta)
        val system = Prompt.system(config.confirmRisky)
        val ctx = ToolContext(host, config)
        val api = clientFor(config)
        var fast = config.fast && Models.supportsFast(config.model)

        val startSize = history.size
        var answered = false

        host.onStatus("Looking at the screen…")
        val screen = host.observe()
        history += BetaMessageParam.ofUser(
            buildString {
                append("<context>\n").append(host.context()).append("\n</context>\n")
                append(screen ?: SCREEN_OFF)
                append("\n<command source=\"").append(if (voice) "voice" else "text").append("\">")
                append(command.trim()).append("</command>")
            },
        )
        lastUsed = now()

        try {
            repeat(config.maxSteps) {
                currentCoroutineContext().ensureActive()
                host.onStatus("Thinking…")
                val response = try {
                    request(api, config, system, betaTools, fast)
                } catch (e: RateLimitException) {
                    if (!fast) throw e
                    fast = false // fast mode has its own, smaller rate limit: carry on at standard speed
                    request(api, config, system, betaTools, false)
                }
                count(response)
                lastUsed = now()
                if (response.content().isEmpty()) return "Done."
                history += response.toParam()
                answered = true

                val stop = response.stopReason().orElse(null)
                val uses = response.content().mapNotNull { it.toolUse().orElse(null) }
                if (stop == BetaStopReason.REFUSAL) {
                    return "I can't help with that one."
                }
                if (stop == BetaStopReason.MODEL_CONTEXT_WINDOW_EXCEEDED) {
                    reset()
                    return "This conversation got too long for me, so I've started a fresh one. Please ask again."
                }
                if (uses.isEmpty()) return textOf(response).ifBlank { "Done." }

                pendingIds = uses.map { it.id() }
                val results = runTools(uses, byName, ctx, cutOff = stop == BetaStopReason.MAX_TOKENS)
                history += BetaMessageParam.ofUserOfContentBlockParams(results)
                pendingIds = emptyList()
            }
            return "I stopped after ${config.maxSteps} steps without finishing. Tell me how to carry on, or try a smaller request."
        } catch (e: CancellationException) {
            if (!answered) truncate(startSize)
            throw e
        } catch (e: AgentException) {
            throw e
        } catch (e: Exception) {
            if (!answered) truncate(startSize)
            if (e is BadRequestException && !isCredit(e)) reset() // a malformed history can't recover; start clean
            throw AgentException(friendly(e, config), e)
        } finally {
            if (pendingIds.isNotEmpty()) {
                // Every tool call needs a result before the conversation can go on.
                val stopped = ToolResult.ok("Stopped by the user before this ran.")
                history += BetaMessageParam.ofUserOfContentBlockParams(
                    pendingIds.map { BetaContentBlockParam.ofToolResult(toolResult(it, stopped)) },
                )
                pendingIds = emptyList()
            }
        }
    }

    private fun truncate(size: Int) {
        while (history.size > size) history.removeAt(history.size - 1)
    }

    private suspend fun runTools(
        uses: List<BetaToolUseBlock>,
        byName: Map<String, Tool>,
        ctx: ToolContext,
        cutOff: Boolean,
    ): List<BetaContentBlockParam> {
        val outcomes = ArrayList<Pair<String, ToolResult>>(uses.size)
        var observeAt = -1
        for ((i, use) in uses.withIndex()) {
            currentCoroutineContext().ensureActive()
            stepCount++
            val tool = byName[use.name()]
            val result = when {
                cutOff -> ToolResult.error("Your message was cut off before this call was complete. Try again in smaller steps.")
                tool == null -> ToolResult.error("There's no tool called ${use.name()}.")
                else -> runOne(tool, Args(inputOf(use)), ctx)
            }
            outcomes += use.id() to result
            if (tool?.observes == true && !cutOff) observeAt = i
        }
        // One look at the screen after the last action that changes it, rather than one per action.
        val screen = if (observeAt >= 0) host.observe() else null
        return outcomes.mapIndexed { i, (id, r) ->
            val text = if (i == observeAt && screen != null) r.text + "\n\n" + screen else r.text
            BetaContentBlockParam.ofToolResult(toolResult(id, ToolResult(text, r.image, r.isError)))
        }
    }

    private suspend fun runOne(tool: Tool, args: Args, ctx: ToolContext): ToolResult {
        val label = runCatching { tool.step(args) }.getOrDefault(tool.name)
        host.onStatus("$label…")
        return try {
            if (ctx.config.confirmRisky && tool.name != CoreTools.CONFIRM && stepCount - lastApprovalStep > APPROVAL_COVERS) {
                val ask = tool.approval(args, ctx)
                if (ask != null) {
                    if (!host.confirm(ask)) {
                        host.onStep("You said no: $ask")
                        return ToolResult.ok("The user said no to this ($ask). Don't do it. Stop, or ask what they'd like instead.")
                    }
                    lastApprovalStep = stepCount
                }
            }
            val r = tool.run(args, ctx)
            if (tool.name == CoreTools.CONFIRM && r.text == "approved") lastApprovalStep = stepCount
            host.onStep(if (r.isError) "$label: ${r.text.lineSequence().first().take(100)}" else label)
            r
        } catch (e: CancellationException) {
            throw e
        } catch (e: ToolError) {
            host.onStep("$label: ${e.message}")
            ToolResult.error(e.message ?: "That didn't work.")
        } catch (e: SecurityException) {
            host.onStep("$label: not allowed")
            ToolResult.error(
                "Android didn't allow that (${e.message}). A permission is probably off: tell the user to turn it on in Pilot's Setup screen.",
            )
        } catch (e: Exception) {
            host.onStep("$label: failed")
            ToolResult.error("That failed: ${e.message ?: e.javaClass.simpleName}")
        }
    }

    private suspend fun request(
        api: AnthropicClient,
        config: AgentConfig,
        system: String,
        tools: List<BetaTool>,
        fast: Boolean,
    ): BetaMessage {
        val params = MessageCreateParams.builder()
            .model(config.model)
            .maxTokens(MAX_TOKENS)
            .systemOfBetaTextBlockParams(
                listOf(BetaTextBlockParam.builder().text(system).cacheControl(BetaCacheControlEphemeral.builder().build()).build()),
            )
            .messages(history.toList())
            .thinking(BetaThinkingConfigAdaptive.builder().build())
            .outputConfig(BetaOutputConfig.builder().effort(BetaOutputConfig.Effort.of(config.effort)).build())
            // Caches the conversation so far: each step pays full price only for what's new.
            .cacheControl(BetaCacheControlEphemeral.builder().build())
            // Old screens are the bulk of a long conversation: clear the oldest once it gets big. A clear
            // rewrites the cached conversation, so clear rarely and in one large batch.
            .contextManagement(
                BetaContextManagementConfig.builder()
                    .addEdit(
                        BetaClearToolUses20250919Edit.builder()
                            .inputTokensTrigger(CLEAR_AT_TOKENS)
                            .clearAtLeast(BetaInputTokensClearAtLeast.builder().value(CLEAR_AT_LEAST_TOKENS).build())
                            .toolUsesKeep(KEEP_TOOL_USES)
                            .build(),
                    )
                    .build(),
            )
            .addBeta(CONTEXT_BETA)
        tools.forEach { params.addTool(it) }
        if (Models.supportsFallback(config.model)) {
            // If a safety classifier declines, the API retries on a suitable model instead of stopping.
            params.addBeta(FALLBACK_BETA)
            params.fallbacks(BetaFallbacksParam.ofDefault())
        }
        if (fast) params.speed(MessageCreateParams.Speed.FAST)
        return api.async().beta().messages().create(params.build()).await()
    }

    private fun count(m: BetaMessage) {
        val u = m.usage()
        val prev = usage
        usage = Usage(
            requests = prev.requests + 1,
            input = prev.input + u.inputTokens(),
            output = prev.output + u.outputTokens(),
            cacheRead = prev.cacheRead + u.cacheReadInputTokens().orElse(0L),
            cacheWrite = prev.cacheWrite + u.cacheCreationInputTokens().orElse(0L),
        )
    }

    companion object {
        const val MAX_TOKENS = 16_000L
        const val IDLE_MS = 10 * 60_000L
        const val CLEAR_AT_TOKENS = 80_000L
        const val CLEAR_AT_LEAST_TOKENS = 40_000L
        const val KEEP_TOOL_USES = 6L
        /** After the user approves a step, the next taps that belong to it don't ask again. */
        const val APPROVAL_COVERS = 2
        const val CONTEXT_BETA = "context-management-2025-06-27"
        const val FALLBACK_BETA = "server-side-fallback-2026-07-01"

        private const val SCREEN_OFF =
            "<screen>Screen control is off, so you can't see or use the screen. Use the direct tools, or ask " +
                "the user to switch Pilot on in Settings → Accessibility (Pilot's Setup screen has a button).</screen>"

        fun toBeta(t: Tool): BetaTool {
            @Suppress("UNCHECKED_CAST")
            val props = (t.schema["properties"] as? Map<String, Any?>).orEmpty()
            @Suppress("UNCHECKED_CAST")
            val required = (t.schema["required"] as? List<String>).orEmpty()
            val p = BetaTool.InputSchema.Properties.builder()
            props.forEach { (k, v) -> p.putAdditionalProperty(k, JsonValue.from(v)) }
            val schema = BetaTool.InputSchema.builder().properties(p.build())
            if (required.isNotEmpty()) schema.required(required)
            return BetaTool.builder().name(t.name).description(t.description).inputSchema(schema.build()).build()
        }

        fun toolResult(id: String, r: ToolResult): BetaToolResultBlockParam {
            val b = BetaToolResultBlockParam.builder().toolUseId(id)
            val image = r.image
            if (image != null) {
                b.contentOfBlocks(
                    listOf(
                        BetaToolResultBlockParam.Content.Block.ofText(r.text),
                        BetaToolResultBlockParam.Content.Block.ofImage(
                            BetaBase64ImageSource.builder()
                                .data(Base64.getEncoder().encodeToString(image.jpeg))
                                .mediaType(BetaBase64ImageSource.MediaType.IMAGE_JPEG)
                                .build(),
                        ),
                    ),
                )
            } else {
                b.content(r.text)
            }
            if (r.isError) b.isError(true)
            return b.build()
        }

        @Suppress("UNCHECKED_CAST")
        fun inputOf(use: BetaToolUseBlock): Map<String, Any?> =
            runCatching { use.input(Map::class.java) as Map<String, Any?> }.getOrNull() ?: emptyMap()

        fun textOf(m: BetaMessage): String =
            m.content().mapNotNull { it.text().orElse(null)?.text() }.joinToString("\n").trim()

        private fun isCredit(e: Exception) = (e.message ?: "").contains("credit balance", ignoreCase = true)

        fun friendly(e: Exception, config: AgentConfig): String = when (e) {
            is UnauthorizedException -> "Claude didn't accept your API key. Check it in Pilot's settings."
            is PermissionDeniedException -> "Your API key isn't allowed to use ${Models.label(config.model)}. Pick another model in settings."
            is NotFoundException -> "Claude doesn't offer ${config.model} to your key. Pick another model in settings."
            is RateLimitException -> "Your Claude account is at its rate limit. Try again in a minute."
            is PaymentRequiredException -> "Your Anthropic account is out of credit. Add some at console.anthropic.com."
            is BadRequestException ->
                if (isCredit(e)) "Your Anthropic account is out of credit. Add some at console.anthropic.com, then try again."
                else "Claude couldn't take that request (${e.message?.take(160)}). I've started a fresh conversation, so please try again."
            is OverloadedException, is InternalServerException, is ServiceUnavailableException, is GatewayTimeoutException ->
                "Claude is overloaded right now. Try again in a moment."
            is AnthropicIoException -> "I couldn't reach Claude. Check your internet connection."
            is AnthropicServiceException -> "Claude returned an error: ${e.message?.take(160)}"
            else -> "Something went wrong: ${e.message ?: e.javaClass.simpleName}"
        }
    }
}
