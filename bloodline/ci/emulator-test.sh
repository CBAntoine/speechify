#!/usr/bin/env bash
# Runs Bloodline's e2e build in an Android emulator against live Solana data: a real scan of new
# launches, a full check of the real USDC (which must not come out fake), the bot's background
# service starting, a positions check, a scorecard, and a screenshot of each screen.
#
#   bash bloodline/ci/emulator-test.sh <bloodline-e2e.apk> <output dir>
set -uo pipefail

APK="$1"
OUT="$2"
PKG=com.cbantoine.bloodline
USDC=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
mkdir -p "$OUT"

fail() {
  echo "::error::$*"
  adb exec-out screencap -p > "$OUT/failure.png" 2>/dev/null || true
  adb logcat -d -v time > "$OUT/logcat-full.txt" 2>/dev/null || true
  exit 1
}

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

echo "── Install Bloodline (runtime permissions granted)"
adb install -r -g "$APK" || fail "install failed"

adb logcat -c
adb logcat -v time BloodlineE2E:I AndroidRuntime:E '*:S' > "$OUT/logcat.txt" &
LOGCAT=$!
trap 'kill $LOGCAT 2>/dev/null || true' EXIT

adb shell am start -W -n "$PKG/.ui.MainActivity" > /dev/null
sleep 4
adb exec-out screencap -p > "$OUT/01-first-launch.png"

broadcast() { adb shell am broadcast -n "$PKG/.E2eReceiver" -a "$@" > /dev/null; }
open_tab() { adb shell am start -n "$PKG/.ui.MainActivity" --es tab "$1" > /dev/null; sleep 3; }

# Waits for a line in the test log matching $1, for up to $2 seconds.
wait_log() {
  for i in $(seq 1 "$2"); do
    if grep -qE "$1" "$OUT/logcat.txt"; then return 0; fi
    sleep 1
  done
  return 1
}

echo "── 1. A real scan of new Solana launches"
broadcast scan
wait_log "BloodlineE2E.*scan (ok|failed)" 480 || fail "the scan didn't finish"
grep -E "BloodlineE2E.*scan" "$OUT/logcat.txt" | tail -1
grep -qE "scan ok classified=[1-9]" "$OUT/logcat.txt" || fail "the scan classified nothing: $(grep -E 'BloodlineE2E.*scan' "$OUT/logcat.txt" | tail -1)"
open_tab tokens
adb exec-out screencap -p > "$OUT/02-tokens.png"

echo "── 2. The real USDC must come out clean (verified, so its issuer's freeze authority is fine)"
broadcast check --es mint "$USDC"
wait_log "BloodlineE2E.*check (ok|failed)" 240 || fail "the check didn't finish"
grep -E "BloodlineE2E.*check" "$OUT/logcat.txt" | tail -1
grep -qE "check ok symbol=USDC verdict=SAFE" "$OUT/logcat.txt" || fail "USDC wasn't rated clean: $(grep -E 'BloodlineE2E.*check' "$OUT/logcat.txt" | tail -1)"
adb shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "$USDC" -n "$PKG/.ui.MainActivity" > /dev/null
sleep 15
adb exec-out screencap -p > "$OUT/03-usdc-report.png"

echo "── 3. Start the bot: its background service has to come up and stay up"
broadcast start
wait_log "BloodlineE2E.*start ok" 30 || fail "start didn't answer"
sleep 20
adb shell dumpsys activity services "$PKG" | grep -q "BotService" || fail "the bot's service isn't running"
adb shell dumpsys alarm | grep -q "$PKG" || fail "no alarm booked for the next tick"

echo "── 4. A positions check and a scorecard"
broadcast tick
wait_log "BloodlineE2E.*tick (ok|failed)" 240 || fail "the positions check didn't finish"
grep -E "BloodlineE2E.*tick" "$OUT/logcat.txt" | tail -1
broadcast scorecard
wait_log "BloodlineE2E.*scorecard (ok|failed)" 60 || fail "no scorecard"
grep -E "BloodlineE2E.*scorecard" "$OUT/logcat.txt" | tail -1
open_tab scorecard
adb exec-out screencap -p > "$OUT/04-scorecard.png"
open_tab trades
adb exec-out screencap -p > "$OUT/05-trades.png"
open_tab home
adb exec-out screencap -p > "$OUT/06-bot.png"
open_tab more
adb exec-out screencap -p > "$OUT/07-more.png"

if grep -qE "BloodlineE2E.*failed|FATAL EXCEPTION" "$OUT/logcat.txt"; then fail "something failed or crashed during the run"; fi
adb logcat -d -v time > "$OUT/logcat-full.txt" 2>/dev/null || true
echo "All emulator checks passed."
