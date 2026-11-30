package com.cbantoine.pilot.agent

/** Reads a spoken answer to "Should I go ahead?". Null when it's neither a clear yes nor a clear no. */
object YesNo {
    private val no = Regex(
        "\\b(no|nope|nah|don'?t|do not|stop|cancel|wait|hold on|never|negative|abort|not now|leave it)\\b",
        RegexOption.IGNORE_CASE,
    )
    private val yes = Regex(
        "\\b(yes|yeah|yep|yup|sure|ok|okay|go ahead|go for it|do it|send it|confirm|confirmed|allow|correct|" +
            "please do|affirmative|absolutely|of course|right|fine|proceed|carry on|that's right|call (him|her|them))\\b",
        RegexOption.IGNORE_CASE,
    )

    private val alsoYes = Regex("\\b(no problem|no worries|not a problem|why not|don'?t see why not)\\b", RegexOption.IGNORE_CASE)

    fun parse(text: String): Boolean? {
        val t = alsoYes.replace(text.trim(), "yes")
        if (t.isEmpty()) return null
        // "No, don't" wins over a stray "ok"; "yes" with nothing negative is a yes.
        return when {
            no.containsMatchIn(t) -> false
            yes.containsMatchIn(t) -> true
            else -> null
        }
    }
}
