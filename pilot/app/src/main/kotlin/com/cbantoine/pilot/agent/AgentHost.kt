package com.cbantoine.pilot.agent

/** What the agent needs from the app around it: the screen, the user, and somewhere to report progress. */
interface AgentHost {
    /** A finished step, for the chat log ("Opened WhatsApp"). */
    fun onStep(text: String)

    /** What Pilot is doing right now, for the status pill ("Thinking…", "Tapping Send…"). */
    fun onStatus(text: String)

    /** Asks the user to approve one action. False if they say no or don't answer. */
    suspend fun confirm(summary: String): Boolean

    /** Asks the user a question and waits for the answer, or null if none came. */
    suspend fun ask(question: String, choices: List<String>): String?

    /** Waits for the screen to settle and describes it, or null when screen control is off. */
    suspend fun observe(): String?

    /** A picture of the screen, or null when that isn't possible. */
    suspend fun screenshot(): Shot?

    /** The <context> block that starts each command: time, phone state, remembered facts. */
    fun context(): String

    /** Saves a fact about the user for later conversations. */
    fun remember(fact: String): String

    /** Removes saved facts that contain these words. */
    fun forget(words: String): String
}

data class AgentConfig(
    val model: String = Models.DEFAULT,
    /** low, medium or high. */
    val effort: String = "medium",
    /** Ask before sending, buying, deleting or calling. */
    val confirmRisky: Boolean = true,
    val maxSteps: Int = 40,
    /** Fast mode (Opus only): quicker answers at a higher price. */
    val fast: Boolean = false,
)

object Models {
    const val OPUS = "claude-opus-5-5"
    const val SONNET = "claude-sonnet-5-5"
    const val HAIKU = "claude-haiku-5-5"
    const val DEFAULT = OPUS

    val all = listOf(OPUS, SONNET, HAIKU)

    fun label(model: String) = when (model) {
        OPUS -> "Claude Opus 5.5"
        SONNET -> "Claude Sonnet 5.5"
        HAIKU -> "Claude Haiku 5.5"
        else -> model
    }

    fun blurb(model: String) = when (model) {
        OPUS -> "Best at finding its way around apps. About \$4 / \$20 per million tokens in / out."
        SONNET -> "Nearly as capable, about half the price (\$2 / \$10)."
        HAIKU -> "Fastest and by far the cheapest (\$0.10 / \$0.50), but slips more on long tasks."
        else -> ""
    }

    /** Server-side refusal fallbacks are offered on Opus and Sonnet, not Haiku. */
    fun supportsFallback(model: String) = model == OPUS || model == SONNET

    fun supportsFast(model: String) = model == OPUS
}
