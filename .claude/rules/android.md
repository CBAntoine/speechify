---
paths:
  - "pilot/**"
  - "dashcam/**"
---

# Android apps (`pilot/`, `dashcam/`)

- Gradle projects. A cloud session has no Android SDK or emulator, so you cannot build or run them here. Say so in the hand-off instead of implying the change was tried.
- `pilot/`: pushing a change starts "Pilot for Android" in GitHub Actions (build, unit tests, an emulator run against a stand-in for Claude's API). That run is the check. Read its result with `gh api repos/<owner>/<repo>/actions/runs?branch=<branch>` before calling the work done. On the default branch it also replaces the published `Pilot.apk`.
- `dashcam/`: no workflow builds it. The local command is `./gradlew testDebugUnitTest lintDebug assembleRelease`; if you can't run it, the change is unverified.
- Neither has been proven on a real phone by a passing emulator run. Camera, accessibility service, background limits and battery behaviour differ on real devices.
