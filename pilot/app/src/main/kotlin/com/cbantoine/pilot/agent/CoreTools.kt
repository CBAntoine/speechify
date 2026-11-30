package com.cbantoine.pilot.agent

import kotlinx.coroutines.delay

/** Tools that need nothing but the host: asking, confirming, looking, waiting, remembering. */
object CoreTools {
    const val CONFIRM = "confirm_action"

    val askUser = tool(
        name = "ask_user",
        description = "Ask the user a question and wait for their answer (spoken or typed). Use it when the " +
            "command is ambiguous in a way that matters, such as which of several contacts or which account. " +
            "Offer choices when there are only a few.",
        schema = S.obj(
            "question" to S.str("The question, short and plain; it may be read aloud."),
            "choices" to S.strList("Up to 5 short answers the user can pick from, if it's a choice."),
            required = listOf("question"),
        ),
        step = { "Asked: ${it.str("question")}" },
    ) { args, ctx ->
        val answer = ctx.host.ask(args.need("question"), args.list("choices").take(5))
        if (answer.isNullOrBlank()) ToolResult.ok("The user didn't answer. Stop here and say you'll wait for them.")
        else ToolResult.ok("The user answered: $answer")
    }

    val confirmAction = tool(
        name = CONFIRM,
        description = "Ask the user to approve one consequential step before you do it: sending a message or " +
            "email, posting, buying, paying, booking, transferring money, calling, deleting, uninstalling, or " +
            "changing account or security settings. Describe exactly what will happen, e.g. 'Send \"On my way\" " +
            "to Mom on WhatsApp' or 'Buy the USB-C cable for \$12.99 with the saved Visa'. Returns approved or declined.",
        schema = S.obj(
            "action" to S.str("Exactly what will happen, in one line."),
            required = listOf("action"),
        ),
        step = { "Asked to: ${it.str("action")}" },
    ) { args, ctx ->
        if (ctx.host.confirm(args.need("action"))) ToolResult.ok("approved")
        else ToolResult.ok("declined: the user said no. Don't do it. Stop, or ask what they'd like instead.")
    }

    val readScreen = tool(
        name = "read_screen",
        description = "Read the screen again as a numbered list. Actions already return the new screen, so use " +
            "this only after waiting for something, or when you're unsure what's showing.",
        schema = S.obj(),
        observes = true,
        step = { "Looked at the screen" },
    ) { _, _ -> ToolResult.ok("Here's the screen.") }

    val lookAtScreen = tool(
        name = "look_at_screen",
        description = "Get a picture of the screen. Use it when the list doesn't show what you need: maps, " +
            "photos, games, video, drawn controls, or to check how something looks. The picture's pixel " +
            "coordinates are the screen coordinates tap_point and swipe use.",
        schema = S.obj(),
        step = { "Looked at a picture of the screen" },
    ) { _, ctx ->
        val shot = ctx.host.screenshot()
            ?: return@tool ToolResult.error("Pictures of the screen need Android 11 or newer and screen control on.")
        ToolResult(text = "The screen is ${shot.width}x${shot.height} in screen coordinates.", image = shot)
    }

    val wait = tool(
        name = "wait",
        description = "Wait for the screen to finish loading or for something to happen, then see the screen again.",
        schema = S.obj("seconds" to S.num("How long to wait, 1 to 10 seconds."), required = listOf("seconds")),
        observes = true,
        step = { "Waited ${it.int("seconds") ?: 2} s" },
    ) { args, _ ->
        val s = (args.int("seconds") ?: 2).coerceIn(1, 10)
        delay(s * 1000L)
        ToolResult.ok("Waited $s seconds.")
    }

    val remember = tool(
        name = "remember",
        description = "Save a fact about the user for future conversations, such as 'Mom is Linda Smith in " +
            "contacts', 'home address is 12 Main St', 'prefers WhatsApp for messages'. Saved facts come back " +
            "in the context block of every command.",
        schema = S.obj("fact" to S.str("The fact, as one short sentence."), required = listOf("fact")),
        step = { "Remembered: ${it.str("fact")}" },
    ) { args, ctx -> ToolResult.ok(ctx.host.remember(args.need("fact"))) }

    val forget = tool(
        name = "forget",
        description = "Remove saved facts that contain these words, when the user asks you to forget something " +
            "or a fact has changed.",
        schema = S.obj("words" to S.str("Words from the fact to remove."), required = listOf("words")),
        step = { "Forgot: ${it.str("words")}" },
    ) { args, ctx -> ToolResult.ok(ctx.host.forget(args.need("words"))) }

    fun all(confirmations: Boolean): List<Tool> =
        listOfNotNull(askUser, if (confirmations) confirmAction else null, readScreen, lookAtScreen, wait, remember, forget)
}
