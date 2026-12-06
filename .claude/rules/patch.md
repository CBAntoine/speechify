---
paths:
  - "patch/**"
---

# Patch (`patch/`)

- Plain Node (20.12 or newer), no build step. `npm run demo` runs it against a simulated home, which is the only network a cloud session has.
- Check: `npm test` (112 tests, about 5 minutes, they run one at a time). Run it before you finish, not after every edit.
- Pushing any change under `patch/` starts the "Patch for Android" build in GitHub Actions, and on the default branch that build replaces the published `Patch.apk`. Don't edit files here for anything except a real change to Patch.
- Patch controls real devices and scans a real network on the person's computer. Anything that changes a device (firmware, locks, router ports) asks first; keep that.
- TV apps for Patch have their own skill: `patch-tv-app`.
