package com.cbantoine.pilot.agent

/** The arguments Claude passed to a tool, read leniently: a number may arrive as "3", a list as "a, b". */
class Args(val raw: Map<String, Any?>) {
    fun str(name: String): String? = when (val v = raw[name]) {
        is String -> v.trim().ifEmpty { null }
        is Number, is Boolean -> v.toString()
        else -> null
    }

    /** The exact text, spaces included (for typing). */
    fun text(name: String): String? = when (val v = raw[name]) {
        is String -> v.ifEmpty { null }
        is Number, is Boolean -> v.toString()
        else -> null
    }

    fun need(name: String): String = str(name) ?: throw ToolError("Missing \"$name\".")

    fun int(name: String): Int? = when (val v = raw[name]) {
        is Number -> v.toInt()
        is String -> v.trim().trim('[', ']', '#').toDoubleOrNull()?.toInt()
        else -> null
    }

    fun needInt(name: String): Int = int(name) ?: throw ToolError("Missing the number \"$name\".")

    fun bool(name: String, default: Boolean = false): Boolean = when (val v = raw[name]) {
        is Boolean -> v
        is String -> v.trim().lowercase() in setOf("true", "yes", "1", "on")
        is Number -> v.toInt() != 0
        else -> default
    }

    fun list(name: String): List<String> = when (val v = raw[name]) {
        is List<*> -> v.mapNotNull { it?.toString()?.trim()?.ifEmpty { null } }
        is String -> v.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        else -> emptyList()
    }
}

/** A problem worth telling Claude about in plain words ("That box is a password box"). */
class ToolError(message: String) : Exception(message)

/** A JPEG picture of the screen, in the same coordinates as the screen list. */
class Shot(val jpeg: ByteArray, val width: Int, val height: Int)

class ToolResult(val text: String, val image: Shot? = null, val isError: Boolean = false) {
    companion object {
        fun ok(text: String) = ToolResult(text)
        fun error(text: String) = ToolResult(text, isError = true)
    }
}

class ToolContext(val host: AgentHost, val config: AgentConfig)

/** One thing Claude can do on the phone. */
interface Tool {
    val name: String
    val description: String

    /** JSON schema of the input object. */
    val schema: Map<String, Any>

    /** Whether the screen as it is afterwards should go back to Claude with the result. */
    val observes: Boolean get() = false

    /** A line for the user to approve before this call runs ("Text Mom: …"), or null if none is needed. */
    suspend fun approval(args: Args, ctx: ToolContext): String? = null

    suspend fun run(args: Args, ctx: ToolContext): ToolResult

    /** A short line for the step log, such as "Opening WhatsApp". */
    fun step(args: Args): String
}

/** A tool made of lambdas, which keeps the many small phone tools short. */
class SimpleTool(
    override val name: String,
    override val description: String,
    override val schema: Map<String, Any>,
    override val observes: Boolean = false,
    private val stepText: (Args) -> String,
    private val approve: (suspend (Args, ToolContext) -> String?)? = null,
    private val body: suspend (Args, ToolContext) -> ToolResult,
) : Tool {
    override suspend fun approval(args: Args, ctx: ToolContext): String? = approve?.invoke(args, ctx)
    override suspend fun run(args: Args, ctx: ToolContext): ToolResult = body(args, ctx)
    override fun step(args: Args): String = stepText(args)
}

fun tool(
    name: String,
    description: String,
    schema: Map<String, Any>,
    observes: Boolean = false,
    step: (Args) -> String,
    approval: (suspend (Args, ToolContext) -> String?)? = null,
    run: suspend (Args, ToolContext) -> ToolResult,
): Tool = SimpleTool(name, description, schema, observes, step, approval, run)

/** JSON schema helpers. */
object S {
    fun obj(vararg props: Pair<String, Map<String, Any>>, required: List<String> = emptyList()): Map<String, Any> =
        buildMap {
            put("type", "object")
            put("properties", linkedMapOf(*props))
            if (required.isNotEmpty()) put("required", required)
        }

    fun str(description: String, vararg enum: String): Map<String, Any> = buildMap {
        put("type", "string")
        put("description", description)
        if (enum.isNotEmpty()) put("enum", enum.toList())
    }

    fun int(description: String): Map<String, Any> = mapOf("type" to "integer", "description" to description)

    fun num(description: String): Map<String, Any> = mapOf("type" to "number", "description" to description)

    fun bool(description: String): Map<String, Any> = mapOf("type" to "boolean", "description" to description)

    fun strList(description: String): Map<String, Any> =
        mapOf("type" to "array", "items" to mapOf("type" to "string"), "description" to description)
}

/** Quotes a label for the step log and prompts, shortened. */
fun quote(s: String?, max: Int = 60): String {
    val t = (s ?: "").replace(Regex("\\s+"), " ").trim()
    return "“" + (if (t.length > max) t.take(max - 1) + "…" else t) + "”"
}
