package com.cbantoine.pilot

import com.anthropic.client.okhttp.AnthropicOkHttpClient
import com.cbantoine.pilot.agent.Agent
import com.cbantoine.pilot.agent.AgentConfig
import com.cbantoine.pilot.agent.AgentException
import com.cbantoine.pilot.agent.AgentHost
import com.cbantoine.pilot.agent.CoreTools
import com.cbantoine.pilot.agent.Models
import com.cbantoine.pilot.agent.S
import com.cbantoine.pilot.agent.Shot
import com.cbantoine.pilot.agent.Tool
import com.cbantoine.pilot.agent.ToolResult
import com.cbantoine.pilot.agent.tool
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.google.common.truth.Truth.assertThat
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.net.InetSocketAddress
import java.time.Duration
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The agent loop against a stand-in for Claude's Messages API on localhost: what Pilot sends (model,
 * tools, caching, betas, the conversation), how it runs tool calls, asks before risky ones, and stops.
 */
class AgentTest {
    private val json = ObjectMapper()
    private lateinit var server: HttpServer
    private val requests = CopyOnWriteArrayList<Pair<Map<String, String>, JsonNode>>()
    private var reply: (Int, JsonNode) -> Pair<Int, String> = { _, _ -> 500 to "{}" }

    @Before
    fun start() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { ex ->
            val body = json.readTree(ex.requestBody.readBytes())
            val headers = ex.requestHeaders.entries.associate { it.key.lowercase() to it.value.joinToString(",") }
            requests += headers to body
            val (status, out) = reply(requests.size, body)
            val bytes = out.toByteArray()
            ex.responseHeaders.add("content-type", "application/json")
            ex.sendResponseHeaders(status, bytes.size.toLong())
            ex.responseBody.use { it.write(bytes) }
        }
        server.start()
    }

    @After
    fun stop() = server.stop(0)

    private fun client() = AnthropicOkHttpClient.builder()
        .apiKey("test-key")
        .baseUrl("http://127.0.0.1:${server.address.port}")
        .maxRetries(0)
        .timeout(Duration.ofSeconds(20))
        .build()

    private fun toolUse(id: String, name: String, input: String) =
        """{"id":"msg_$id","type":"message","role":"assistant","model":"claude-opus-5-5","content":[""" +
            """{"type":"thinking","thinking":"","signature":"sig_$id"},""" +
            """{"type":"tool_use","id":"$id","name":"$name","input":$input}],""" +
            """"stop_reason":"tool_use","stop_sequence":null,"usage":{"input_tokens":1200,"output_tokens":40,"cache_read_input_tokens":900}}"""

    private fun text(t: String) =
        """{"id":"msg_end","type":"message","role":"assistant","model":"claude-opus-5-5","content":[{"type":"text","text":"$t"}],""" +
            """"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":1500,"output_tokens":12}}"""

    private class Host(var allow: Boolean = true) : AgentHost {
        val steps = CopyOnWriteArrayList<String>()
        val confirms = CopyOnWriteArrayList<String>()
        var confirmGate: CompletableDeferred<Boolean>? = null
        var screens = 0
        override fun onStep(text: String) { steps += text }
        override fun onStatus(text: String) {}
        override suspend fun confirm(summary: String): Boolean {
            confirms += summary
            return confirmGate?.await() ?: allow
        }
        override suspend fun ask(question: String, choices: List<String>): String? = "the first one"
        override suspend fun observe(): String {
            screens++
            return "<screen app=\"Settings\" package=\"com.android.settings\" size=\"720x1600\">\n[1] Text \"Settings\" (100,80)\n[2] Item \"Network & internet\" (360,300)\n</screen>"
        }
        override suspend fun screenshot(): Shot = Shot(byteArrayOf(1, 2, 3), 720, 1600)
        override fun context(): String = "Now: Monday 30 November 2026, 09:00"
        override fun remember(fact: String) = "Saved."
        override fun forget(words: String) = "Forgot."
    }

    private val ran = CopyOnWriteArrayList<String>()

    private val tapTool: Tool = tool(
        name = "tap",
        description = "Tap an item.",
        schema = S.obj("item" to S.int("Number."), required = listOf("item")),
        observes = true,
        step = { "Tapping [${it.int("item")}]" },
    ) { a, _ ->
        ran += "tap ${a.int("item")}"
        ToolResult.ok("Tapped [${a.int("item")}].")
    }

    private val smsTool: Tool = tool(
        name = "send_sms",
        description = "Send a text.",
        schema = S.obj("to" to S.str("Who."), "message" to S.str("What."), required = listOf("to", "message")),
        step = { "Texting ${it.str("to")}" },
        approval = { a, _ -> "Text ${a.str("to")}: ${a.text("message")}" },
    ) { a, _ ->
        ran += "sms ${a.str("to")}"
        ToolResult.ok("Sent.")
    }

    private fun agent(host: Host) = Agent(host, { confirm -> CoreTools.all(confirm) + listOf(tapTool, smsTool) }, { client() })

    @Test
    fun runsToolCallsAndSendsBackWhatHappenedWithTheNewScreen(): Unit = runBlocking {
        reply = { n, _ -> 200 to if (n == 1) toolUse("toolu_1", "tap", """{"item":2}""") else text("Network settings are open.") }
        val host = Host()
        val result = agent(host).run("open network settings", voice = true, config = AgentConfig())
        assertThat(result).isEqualTo("Network settings are open.")
        assertThat(ran).containsExactly("tap 2")
        assertThat(host.steps).containsExactly("Tapping [2]")

        val (headers, first) = requests[0]
        // Current SDKs send the API key as a bearer token.
        assertThat(headers["authorization"]).isEqualTo("Bearer test-key")
        assertThat(headers["anthropic-version"]).isNotEmpty()
        assertThat(headers["anthropic-beta"]).contains("context-management-2025-06-27")
        assertThat(headers["anthropic-beta"]).contains("server-side-fallback-2026-07-01")
        assertThat(first["model"].asText()).isEqualTo("claude-opus-5-5")
        assertThat(first["thinking"]["type"].asText()).isEqualTo("adaptive")
        assertThat(first["output_config"]["effort"].asText()).isEqualTo("medium")
        assertThat(first["fallbacks"].asText()).isEqualTo("default")
        assertThat(first["cache_control"]["type"].asText()).isEqualTo("ephemeral")
        assertThat(first["system"][0]["cache_control"]["type"].asText()).isEqualTo("ephemeral")
        assertThat(first["system"][0]["text"].asText()).contains("You are Pilot")
        val clear = first["context_management"]["edits"][0]
        assertThat(clear["type"].asText()).isEqualTo("clear_tool_uses_20250919")
        assertThat(clear["trigger"]["value"].asLong()).isEqualTo(80_000L)
        assertThat(clear["clear_at_least"]["value"].asLong()).isEqualTo(40_000L)
        val toolNames = first["tools"].map { it["name"].asText() }
        assertThat(toolNames).containsAtLeast("tap", "send_sms", "confirm_action", "ask_user", "look_at_screen")
        assertThat(first["tools"].first { it["name"].asText() == "tap" }["input_schema"]["required"][0].asText()).isEqualTo("item")
        val opening = first["messages"][0]["content"].let { if (it.isTextual) it.asText() else it[0]["text"].asText() }
        assertThat(opening).contains("<context>")
        assertThat(opening).contains("<screen app=\"Settings\"")
        assertThat(opening).contains("<command source=\"voice\">open network settings</command>")

        // The second request carries the whole conversation, thinking block included, and the tool's result.
        val second = requests[1].second["messages"]
        assertThat(second.size()).isEqualTo(3)
        assertThat(second[1]["role"].asText()).isEqualTo("assistant")
        assertThat(second[1]["content"][0]["type"].asText()).isEqualTo("thinking")
        assertThat(second[1]["content"][0]["signature"].asText()).isEqualTo("sig_toolu_1")
        val result1 = second[2]["content"][0]
        assertThat(result1["type"].asText()).isEqualTo("tool_result")
        assertThat(result1["tool_use_id"].asText()).isEqualTo("toolu_1")
        val resultText = result1["content"].let { if (it.isTextual) it.asText() else it[0]["text"].asText() }
        assertThat(resultText).startsWith("Tapped [2].")
        assertThat(resultText).contains("Network & internet")
        assertThat(host.screens).isEqualTo(2) // once at the start, once after the tap
    }

    @Test
    fun asksTheUserBeforeARiskyActionAndRespectsNo(): Unit = runBlocking {
        reply = { n, _ -> 200 to if (n == 1) toolUse("toolu_s", "send_sms", """{"to":"Mom","message":"On my way"}""") else text("OK, I didn't send it.") }
        val host = Host(allow = false)
        val result = agent(host).run("text mom on my way", voice = false, config = AgentConfig())
        assertThat(result).isEqualTo("OK, I didn't send it.")
        assertThat(host.confirms).containsExactly("Text Mom: On my way")
        assertThat(ran).isEmpty()
        val resultBlock = requests[1].second["messages"][2]["content"][0]
        assertThat(resultBlock["content"].let { if (it.isTextual) it.asText() else it[0]["text"].asText() }).contains("The user said no")
    }

    @Test
    fun anApprovedConfirmActionCoversTheNextStep(): Unit = runBlocking {
        reply = { n, _ ->
            200 to when (n) {
                1 -> toolUse("toolu_c", "confirm_action", """{"action":"Text Mom: On my way"}""")
                2 -> toolUse("toolu_s", "send_sms", """{"to":"Mom","message":"On my way"}""")
                else -> text("Sent.")
            }
        }
        val host = Host(allow = true)
        agent(host).run("text mom on my way", voice = false, config = AgentConfig())
        assertThat(host.confirms).containsExactly("Text Mom: On my way") // asked once, not twice
        assertThat(ran).containsExactly("sms Mom")
    }

    @Test
    fun withConfirmationsOffNothingIsAsked(): Unit = runBlocking {
        reply = { n, _ -> 200 to if (n == 1) toolUse("toolu_s", "send_sms", """{"to":"Mom","message":"hi"}""") else text("Sent.") }
        val host = Host(allow = false)
        agent(host).run("text mom hi", voice = false, config = AgentConfig(confirmRisky = false))
        assertThat(host.confirms).isEmpty()
        assertThat(ran).containsExactly("sms Mom")
        val tools = requests[0].second["tools"].map { it["name"].asText() }
        assertThat(tools).doesNotContain("confirm_action")
        assertThat(requests[0].second["system"][0]["text"].asText()).contains("turned confirmations off")
    }

    @Test
    fun stoppingMidStepLeavesAConversationClaudeCanContinue(): Unit = runBlocking {
        reply = { n, _ ->
            200 to when (n) {
                1 -> toolUse("toolu_s", "send_sms", """{"to":"Mom","message":"hi"}""")
                else -> text("Hello again.")
            }
        }
        val host = Host()
        host.confirmGate = CompletableDeferred()
        val agent = agent(host)
        val run = async { agent.run("text mom hi", voice = false, config = AgentConfig()) }
        withTimeout(10_000) { while (host.confirms.isEmpty()) kotlinx.coroutines.delay(20) }
        run.cancel()
        run.join()
        assertThat(ran).isEmpty()

        val next = agent.run("never mind, say hello", voice = false, config = AgentConfig())
        assertThat(next).isEqualTo("Hello again.")
        val messages = requests[1].second["messages"]
        // user command, assistant tool call, its "stopped" result, then the new command.
        assertThat(messages[1]["content"][1]["type"].asText()).isEqualTo("tool_use")
        assertThat(messages[2]["content"][0]["type"].asText()).isEqualTo("tool_result")
        assertThat(messages[2]["content"][0]["tool_use_id"].asText()).isEqualTo("toolu_s")
        val lastUserText = messages.last()["content"].let { if (it.isTextual) it.asText() else it[0]["text"].asText() }
        assertThat(lastUserText).contains("never mind, say hello")
    }

    @Test
    fun haikuGetsNoFallbacksAndPicturesGoBackAsImages(): Unit = runBlocking {
        reply = { n, _ -> 200 to if (n == 1) toolUse("toolu_l", "look_at_screen", "{}") else text("I see it.") }
        agent(Host()).run("what's on my screen", voice = false, config = AgentConfig(model = Models.HAIKU))
        val (headers, first) = requests[0]
        assertThat(first.has("fallbacks")).isFalse()
        assertThat(headers["anthropic-beta"]).doesNotContain("server-side-fallback")
        val block = requests[1].second["messages"][2]["content"][0]
        assertThat(block["content"][1]["type"].asText()).isEqualTo("image")
        assertThat(block["content"][1]["source"]["media_type"].asText()).isEqualTo("image/jpeg")
    }

    @Test
    fun aRejectedKeyBecomesAPlainMessageAndTheCommandIsDropped(): Unit = runBlocking {
        reply = { _, _ -> 401 to """{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}""" }
        val agent = agent(Host())
        val e = runCatching { agent.run("open settings", voice = false, config = AgentConfig()) }.exceptionOrNull()
        assertThat(e).isInstanceOf(AgentException::class.java)
        assertThat(e!!.message).contains("didn't accept your API key")
        assertThat(agent.size).isEqualTo(0)
    }
}
