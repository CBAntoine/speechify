#!/usr/bin/env bash
# Runs Pilot's e2e build in an Android emulator against the stand-in for Claude (ci/fake-claude.mjs):
# real screen control through Pilot's accessibility service, real Settings app, real confirmation sheet.
#
#   bash pilot/ci/emulator-test.sh <pilot-e2e.apk> <output dir>
set -uo pipefail

APK="$1"
OUT="$2"
HERE="$(cd "$(dirname "$0")" && pwd)"
PKG=com.cbantoine.pilot
mkdir -p "$OUT"

# adb shell joins its arguments into one line for the phone's shell, which splits it at spaces again:
# quote each argument for that shell, so "e2e settings search" arrives as one value.
broadcast() {
  local cmd="am broadcast -n $PKG/.E2eReceiver -a"
  local a
  for a in "$@"; do cmd+=" '${a//\'/\'\\\'\'}'"; done
  adb shell "$cmd" > /dev/null
}

fail() {
  echo "::error::$*"
  echo "── Pilot's log (last 60 lines)"
  tail -60 "$OUT/logcat.txt" 2>/dev/null | cut -c1-3000 || true
  echo "── What the stand-in for Claude did"
  cut -c1-3000 "$OUT/fake-claude.log" 2>/dev/null | tail -40 || true
  broadcast screen 2>/dev/null || true
  sleep 2
  echo "── What Pilot sees now"
  grep "PilotE2E.*screen:" "$OUT/logcat.txt" 2>/dev/null | tail -1 | cut -c1-6000 || true
  adb exec-out screencap -p > "$OUT/failure.png" 2>/dev/null || true
  adb exec-out uiautomator dump /dev/tty > "$OUT/failure-ui.xml" 2>/dev/null || true
  adb logcat -d -v time > "$OUT/logcat-full.txt" 2>/dev/null || true
  exit 1
}

node "$HERE/fake-claude.mjs" 8765 "$OUT/fake-claude.jsonl" > "$OUT/fake-claude.log" 2>&1 &
FAKE=$!
trap 'kill $FAKE 2>/dev/null || true' EXIT

adb wait-for-device
for i in $(seq 1 120); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && break
  sleep 2
done
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard || true
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0

echo "── Install Pilot (all runtime permissions granted)"
adb install -r -g "$APK" || fail "install failed"
adb shell appops set $PKG WRITE_SETTINGS allow || true

echo "── Turn on screen control and notification access"
adb shell settings put secure enabled_accessibility_services "$PKG/$PKG.phone.PilotAccessibilityService"
adb shell settings put secure accessibility_enabled 1
adb shell cmd notification allow_listener "$PKG/$PKG.phone.PilotNotificationListener" || true

adb shell am start -W -n "$PKG/.ui.MainActivity" > /dev/null
sleep 3
adb exec-out screencap -p > "$OUT/01-pilot.png"

adb logcat -c
adb logcat -v time Pilot:I PilotE2E:I AndroidRuntime:E '*:S' > "$OUT/logcat.txt" &
LOGCAT=$!
trap 'kill $FAKE $LOGCAT 2>/dev/null || true' EXIT


# Waits for a line in Pilot's log that matches $1, for up to $2 seconds.
wait_log() {
  for i in $(seq 1 "$2"); do
    if grep -qE "$1" "$OUT/logcat.txt"; then return 0; fi
    sleep 1
  done
  return 1
}

# Screen control comes on a moment after the setting changes: wait for it.
for i in $(seq 1 20); do
  broadcast configure --es base_url http://10.0.2.2:8765 --es api_key test-key --es confirm true
  wait_log "PilotE2E.*configured" 10 || fail "the test hook didn't answer"
  grep -q "configured; screen control on" "$OUT/logcat.txt" && break
  sleep 2
done
grep -q "configured; screen control on" "$OUT/logcat.txt" || fail "screen control never came on"
echo "   Screen control is on."
adb shell input keyevent KEYCODE_HOME
sleep 2

echo "── 1. Open Settings, search it, look at the screen"
broadcast run --es text "e2e settings search"
wait_log "Reply: " 180 || fail "no reply to the Settings task"
grep -E "Reply: " "$OUT/logcat.txt" | tail -1
grep -qE "Reply: SETTINGS-OK" "$OUT/logcat.txt" || fail "the Settings task didn't finish: $(grep -E 'Reply: ' "$OUT/logcat.txt" | tail -1)"
adb exec-out screencap -p > "$OUT/02-settings-search.png"
adb exec-out uiautomator dump /dev/tty > "$OUT/02-settings-search.xml" 2>/dev/null || true
grep -qi 'text="display"' "$OUT/02-settings-search.xml" || fail "the Settings search box doesn't say display"
echo "   Settings is searching for \"display\", typed by Pilot."

echo "── 2. A risky action waits for the user's OK, and No means no"
adb shell input keyevent KEYCODE_HOME
sleep 1
broadcast run --es text "e2e confirm test"
shown=""
for i in $(seq 1 60); do
  if adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity|ResumedActivity" | grep -q "SheetActivity"; then shown=1; break; fi
  sleep 1
done
[ -n "$shown" ] || fail "the confirmation sheet never came up"
sleep 2
adb exec-out screencap -p > "$OUT/03-confirm-sheet.png"
adb exec-out uiautomator dump /dev/tty > "$OUT/03-confirm-sheet.xml" 2>/dev/null || true
grep -q "Text 5551234" "$OUT/03-confirm-sheet.xml" || fail "the sheet doesn't say what Pilot wants to do"
bounds=$(grep -oE 'text="No, don[^"]*"[^>]*bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' "$OUT/03-confirm-sheet.xml" | grep -oE 'bounds="[^"]*"' | head -1)
[ -n "$bounds" ] || fail "no \"No, don't\" button on the sheet"
read -r x1 y1 x2 y2 <<< "$(echo "$bounds" | grep -oE '[0-9]+' | tr '\n' ' ')"
adb shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
wait_log "Reply: CONFIRM" 60 || fail "no reply after saying no"
grep -E "Reply: CONFIRM" "$OUT/logcat.txt" | tail -1
grep -qE "Reply: CONFIRM-OK" "$OUT/logcat.txt" || fail "the text wasn't held: $(grep -E 'Reply: CONFIRM' "$OUT/logcat.txt" | tail -1)"
echo "   Pilot asked first, and didn't send when told no."

if grep -q "FATAL EXCEPTION" "$OUT/logcat.txt"; then fail "Pilot crashed during the test"; fi
echo "── Every step passed. Requests Claude's stand-in received: $(wc -l < "$OUT/fake-claude.jsonl")"
