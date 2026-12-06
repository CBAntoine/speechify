---
paths:
  - "mainstreet/**"
---

# Mainstreet (`mainstreet/`)

- Node 22.13 or newer running TypeScript directly, so imports end in `.ts`. That is why the folder is excluded from the root `tsconfig.json`; keep it excluded.
- Checks: `npm run typecheck` (server and `web/`) and `npm test` (about 2 minutes). `npm run demo` runs the whole crew on invented businesses.
- The crew contacts real businesses when it has keys. In tests and demos nothing may leave the machine: no email, no payment, no site launch. The Checker's compliance rules are part of the product, so don't weaken one to make a test pass.
- `npm run voice:sync` changes the live Atlas agent in ElevenLabs. Run it only when the person asked for the voice agent to change.
