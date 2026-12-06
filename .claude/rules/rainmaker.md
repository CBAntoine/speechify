---
paths:
  - "rainmaker/**"
---

# Rainmaker (`rainmaker/`)

- Next.js on port 3100, Node 22.6 or newer. Run every command from `rainmaker/`. Next's guides are in `rainmaker/node_modules/next/dist/docs/`.
- Checks: `npm run typecheck`, `npm test` (about 90 tests, a few seconds), and `npm run build` for anything a page renders.
- With no keys it runs in demo mode on fictional sample businesses. A test passing in demo mode does not show that Claude, ElevenLabs, Stripe, PayPal, Resend or Google Places work live: say which of those your change touches and that it wasn't tried live.
- Keys are saved through Settings → API keys and stored encrypted, apart from the CRM data. Never log a key, return one from a route, or put one in a fixture.
- Check `OPEN-LOOPS.md` first: Rainmaker has had long-running branches that were far ahead of the default branch.
