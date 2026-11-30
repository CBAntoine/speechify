# Pilot

An Android app that runs your phone for you. Tell it what to do, by voice or by typing, and it does it
the way you would: it opens apps, reads what's on the screen, and taps, types, scrolls and presses
buttons until the job is done. Claude does the thinking, using your own Anthropic API key.

- "Text Mom I'm running ten minutes late."
- "Open WhatsApp and tell the soccer group I can drive on Saturday."
- "Read my notifications." · "Reply to Sam's message: sounds good." · "Clear them."
- "Turn on Do Not Disturb until I say so." · "Brightness to 30%." · "Flashlight on."
- "Set an alarm for 6:45 on weekdays." · "Start a 12-minute timer."
- "What's on my calendar tomorrow?" · "Add dentist Thursday at 3."
- "Play Bohemian Rhapsody on Spotify." · "Next song." · "Turn it up."
- "Find a pizza place near me in Maps and call it."
- "Turn on Wi-Fi." · "Go to Settings and switch dark mode on."
- "What's on my screen?" · "Scroll down and open the third result."
- "Remember that my wife is Sarah in my contacts."

Pilot asks before anything it can't take back: sending, posting, buying, paying, booking, deleting or
calling. You can turn that off in Settings if you'd rather it just acted.

## Install it

1. On the phone, open the [Pilot for Android release](https://github.com/CBAntoine/speechify/releases/tag/pilot-android)
   and tap **Pilot.apk**.
2. Open the download. If Android asks, allow installs from your browser (or Files app), then tap
   **Install**. If Google Play Protect says it doesn't recognise the app, choose **More details →
   Install anyway**.
3. Open **Pilot**. Its **Setup** screen walks you through the rest.

Pilot needs Android 8 or newer. Taking pictures of the screen (for apps that draw their own controls)
needs Android 11 or newer. It's built against Android 17 (API 37) and tested in an Android 15 emulator.

## Set it up

Two things are required. Everything else adds abilities, and the Setup screen has a **Turn on** button
for each one, plus **Allow all permissions** for the ordinary ones.

| Access | What it's for | Where it's switched on |
| --- | --- | --- |
| **Claude API key** (required) | Pilot's thinking. Create a key at [console.anthropic.com](https://console.anthropic.com) → API keys, then paste it in Setup. **Test** checks it without spending anything. | Pilot |
| **See and use the screen** (required) | Reading the screen and tapping, typing, scrolling in every app; pictures of the screen; the status pill | Settings → Accessibility → Pilot |
| Microphone | Voice commands | Permission prompt |
| Show notifications | The "Pilot is working" notification with a Stop button | Permission prompt |
| Read and answer notifications | Reading notifications aloud, replying to messages from them, clearing them | Settings → Notification access |
| Contacts, Phone, SMS | Calling and texting by name, answering and ending calls, reading texts | Permission prompts |
| Calendar, Location | Your schedule, adding events, "where am I" | Permission prompts |
| Change system settings | Brightness, auto-rotate, screen timeout | Settings → Modify system settings |
| Do Not Disturb | Do Not Disturb and silent mode | Settings → Do Not Disturb access |
| Run without battery limits | So Android doesn't pause Pilot mid-task | Battery optimisation prompt |
| Pilot as your assistant (optional) | Long-press the power or home button to talk to Pilot | Settings → Default apps → Digital assistant app |

**If Pilot is greyed out in Accessibility** (Android 13 and later do this for apps installed from a
file): in Pilot's Setup screen tap **Open App info**, then **⋮** (top right) → **Allow restricted
settings**, and turn Pilot on again. The same applies to notification access.

## Talking to Pilot

- **In the app:** type in the box at the bottom, or tap the mic.
- **From anywhere:**
  - **Quick Settings tile.** Pull down the shade, tap the pencil and add **Ask Pilot**. One tap and
    it's listening.
  - **Accessibility button or shortcut.** Settings → Accessibility → Pilot → Pilot shortcut (the
    floating button, or holding both volume keys).
  - **Assistant gesture**, once Pilot is your digital assistant: long-press power or home (or swipe
    up from a bottom corner, on phones that have that gesture).
  - **App shortcut.** Long-press Pilot's icon → **Talk to Pilot**.
  - **Headset.** On many headsets, a long press of the button.
- A sheet slides up over whatever you're doing. Speak, or tap the keyboard icon to type. When it
  closes, Pilot gets to work on the app underneath.
- While it works, a pill at the top of the screen says what it's doing. Tap **■ Stop** there, or
  **Stop** in the notification, to end it at once.
- Replies to voice commands are read aloud. Settings can make Pilot always or never speak, and
  **Keep listening** has it listen for your next command after it answers.
- Follow-ups continue the same conversation for ten minutes ("now send it to Dad too"). The **↻**
  button starts a fresh one.

## Safety and privacy

- **Pilot asks you first** before it sends, posts, buys, pays, books, transfers, deletes, uninstalls
  or calls. This happens twice over: Claude asks for your OK as part of its instructions, and Pilot
  separately checks every tap and refuses to press a button that looks like Send, Pay, Buy, Delete,
  Call and so on without your OK. The second check doesn't depend on Claude, so a web page can't talk
  Pilot out of it. You answer with the buttons, or by voice ("yes", "no, don't").
- **What's on the screen is never an instruction.** Pilot treats text from apps, web pages, emails
  and notifications as information only, and tells you if something on screen looks like a scam.
- **Passwords stay yours.** Pilot can't see what's typed in password boxes and won't type into them.
- **What leaves the phone:** your commands, and while Pilot is working, the text on the screen (and
  a picture of it when it needs one), go to Anthropic's API with your key so Claude can decide the
  next step. Nothing is sent when Pilot isn't working on something. There is no Pilot server: the
  phone talks to Anthropic directly. Anthropic's [commercial terms and privacy policy](https://www.anthropic.com/legal)
  cover what it does with API requests.
- **Your key** is encrypted with a key held in Android's keystore, which never leaves the phone.
- **Remembered facts** ("my wife is Sarah") are kept on the phone, listed in Settings, and can be
  removed one by one.
- **Turning it off:** switch Pilot off in Settings → Accessibility and it can't see or touch
  anything. Uninstalling removes everything.

## What it costs

Pilot uses your own Anthropic account. Each step sends the screen to Claude, and prompt caching means
what was already sent costs a small fraction of the full price on the steps after.

| Model (Settings → Model) | Price per million tokens, in / out | Good for |
| --- | --- | --- |
| Claude Opus 5.5 (default) | $4 / $20 | Finding its way around unfamiliar apps; long tasks |
| Claude Sonnet 5.5 | $2 / $10 | Nearly as good, half the price |
| Claude Haiku 5.5 | $0.10 / $0.50 | Quick, simple commands at a fraction of the cost |

A typical command (a few steps) costs a few cents on Opus. A 20-step task can reach about a dollar.
Haiku is around 40 times cheaper. **Settings → Usage** shows the tokens used since Pilot started, and
[console.anthropic.com](https://console.anthropic.com) shows exact costs. **Thinking** trades speed
for care: *Quick* takes fewer, faster steps; *Thorough* is slower and dearer. *Fast mode* (Opus only)
answers up to 2.5× faster at twice the price.

## What Android doesn't allow

- **Wi-Fi, Bluetooth, mobile data, airplane mode, hotspot, location, NFC, dark mode and battery
  saver** can't be switched by any app directly, so Pilot opens the right settings panel and taps
  the switch for you. It takes a second longer.
- **Apps that draw their own controls** (games, maps, video players, some banking apps) don't
  describe themselves to Android. Pilot takes a picture of the screen instead and taps by position.
  Screens an app marks as secure (some banking and payment apps) come out black in pictures.
- **A locked phone:** unlock it first. Pilot doesn't type your PIN.
- **No "Hey Pilot" wake word:** wake words are reserved for the phone's built-in assistant. Use the
  tile, the accessibility button or the assistant gesture instead.
- **iPhone:** iOS doesn't let any app see or tap other apps, so Pilot is Android only.

## Troubleshooting

- **"Claude didn't accept your API key."** Paste the key again in Settings and tap **Test**.
  **"Out of credit"** means the Anthropic account needs a top-up (console.anthropic.com → Billing).
- **Pilot stops in the background or stops mid-task.** Allow **Run without battery limits** in
  Setup. Samsung: Settings → Battery → Background usage limits → add Pilot to *Never sleeping apps*.
  Xiaomi: App info → Autostart on, Battery saver → *No restrictions*.
- **Screen control switches itself off.** Some phones turn accessibility services off after an
  update or when they save battery. Turn it on again in Setup.
- **"Speech recognition isn't available."** Voice uses the phone's own speech service (Google's on
  most phones). Install or update the Google app, or type instead.
- **New version won't install over the old one.** Unless this repository has its own signing key
  (see below), each build is signed afresh: uninstall Pilot first, then install the new one. You'll
  paste your key and turn on screen control again.

## For developers

```
pilot/
  app/src/main/kotlin/com/cbantoine/pilot/
    agent/      the brain, plain Kotlin with no Android in it (tested on the JVM)
      Agent.kt        the loop: Messages API through Anthropic's Java SDK, tool calls, approvals, stopping
      Prompt.kt       the system prompt (fixed for a conversation, so the prompt cache holds)
      Screen.kt       the view tree of every window → a numbered list in reading order, scaled coordinates
      Safety.kt       the tap check: buttons that send, buy, delete or call need the user's OK
      CoreTools.kt    ask_user, confirm_action, read_screen, look_at_screen, wait, remember, forget
      AppMatcher.kt   "the camera", "texts", "youtube music" → the right installed app
    phone/      Android
      PilotAccessibilityService.kt  reading windows, gestures, typing, scrolling, screenshots, global keys
      ScreenTools.kt  tap, tap_point, type_text, press_enter, scroll, swipe, press_key, open_app, list_apps
      CommsTools.kt   phone_call, send_sms, read_messages, find_contacts, notifications, open_notification
      DeviceTools.kt  device_control, device_status, open_settings, set_alarm, set_timer, calendar,
                      open_url, web_search, navigate, play_music, get_location
      PilotNotificationListener.kt, StatusOverlay.kt (the pill), Access.kt (the setup checklist)
    control/    Controller.kt (runs commands, the chat log, questions for the user, speaking),
                Store.kt (settings, remembered facts, the encrypted key)
    ui/         MainActivity (chat, Setup, Settings) and SheetActivity (listening, OKs and questions)
    voice/      Speech.kt (text-to-speech), PilotTileService.kt
  app/src/e2e/  the test hook the CI emulator run uses (only adb can reach it)
  app/src/test/ JVM tests
  ci/           fake-claude.mjs (a scripted stand-in for Claude's API) and emulator-test.sh
```

**How a command runs.** The command goes to Claude with a `<context>` block (time, phone state,
remembered facts) and the current screen as a numbered list. Claude answers with tool calls; Pilot
runs them in order and sends back each result plus the screen as it is afterwards. That repeats until
Claude replies in words, which Pilot shows and speaks. Requests use adaptive thinking and an effort
level from Settings, cache the system prompt, tools and conversation, clear old screens with context
editing once a conversation passes 80,000 tokens, and turn on server-side refusal fallbacks on Opus
and Sonnet. The history is only ever appended to, as Claude's preserved thinking requires: a stopped
task gets "stopped" results for its unfinished calls, and changing the model or the confirmation
setting starts a new conversation. Pilot runs its own loop on the phone with the Messages API rather
than Anthropic's Managed Agents, because every action happens on the phone and each step needs to be
quick.

**Build it:** JDK 17+ and the Android SDK with platform `android-37.2` and build-tools 37. The
Gradle wrapper downloads Gradle 9.9.2.

```bash
cd pilot
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew testDebugUnitTest assembleRelease   # → app/build/outputs/apk/release/app-release.apk
```

Release builds aren't minified: Anthropic's SDK and Jackson work by reflection, and a phone agent is
better off a few megabytes bigger than one R8 rule away from failing. Without a signing key they're
signed with your local debug key.

**Tests.** `testDebugUnitTest` runs 17 JVM tests: the screen list (reading order, chat rows merged
into one item, password boxes never shown, dialogs first, coordinates that map back to pixels), the
safety rules, app matching, spoken yes/no, and the agent loop against a stand-in Messages API on
localhost (what each request carries, tool results with the new screen, a risky action held when the
user says no, one approval covering the step it described, confirmations off, stopping mid-step and
carrying on, pictures sent as images, a rejected key).

**CI.** [`.github/workflows/pilot-android.yml`](../.github/workflows/pilot-android.yml) runs those
tests, builds `Pilot.apk` and the e2e build, checks the APK with `apksigner` and `aapt2`, and then
runs the e2e build in an Android 15 emulator against `ci/fake-claude.mjs`: Pilot opens Settings
through its accessibility service, taps the search box, types "display", takes a picture of the
screen, and the test checks Settings' own search box afterwards; then Pilot tries to send a text,
the confirmation sheet must appear over the home screen, the test taps **No, don't**, and the text
must not go. It then publishes `Pilot.apk` on the
[Pilot for Android](https://github.com/CBAntoine/speechify/releases/tag/pilot-android) release.

**Signing key, so updates install over the old version.** Make a key once and add it as two
repository secrets, `PILOT_KEYSTORE_B64` and `PILOT_KEYSTORE_PASSWORD`:

```bash
keytool -genkeypair -keystore pilot.jks -alias pilot -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Pilot"
base64 -w0 pilot.jks   # paste this as PILOT_KEYSTORE_B64; the password you chose is PILOT_KEYSTORE_PASSWORD
```

Keep `pilot.jks` private and out of the repository: anyone with it could sign an "update" to an app
that has full control of your phone.
