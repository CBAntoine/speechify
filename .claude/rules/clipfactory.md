---
paths:
  - "clipfactory/**"
---

# Clip Factory (`clipfactory/`)

- Next.js on port 3200 (bound to 127.0.0.1), Node 22.6 or newer. Run every command from `clipfactory/`. Next's guides are in `clipfactory/node_modules/next/dist/docs/`.
- Checks: `npm run typecheck` and `npm test` (captions, layout, moment picking, YouTube posting against stand-ins).
- The real pipeline needs tools that are not installed in a cloud session (FFmpeg models, WhisperX, yt-dlp and the rest; `npm run doctor` lists what is missing). Each step has a fallback when its tool is absent. Say whether you ran a real video through it or only the tests.
- It runs on the person's own computer and posts to their YouTube channel. Never upload or schedule a post as a test.
