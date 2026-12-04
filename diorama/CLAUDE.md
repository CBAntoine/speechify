# Diorama

A vertical CRM with a live 3D business view and an ElevenLabs front desk. Multi-tenant: each business (an "org") picks a vertical at signup (dental clinic, pressure washing, general contractor), and the vertical sets its words, pipeline, 3D scene, voice agent and landing page.

@AGENTS.md

## How to work with me
- I'm a solo developer. Build the simplest thing that works: plain functions and plain objects. No wrapper classes, plugin systems, event buses, repositories or config frameworks.
- Fewer files, fewer dependencies. Don't add a library for something that takes 20 lines.
- One phase at a time. At the end of each phase, stop and report: the files you created; how the pieces connect, in plain language; how to run and test it; what would break at larger scale or in production, and what I'd change then. Wait for me before the next phase.
- In Phase 0, copy this section into CLAUDE.md so every session follows it.
- Mobile-first UI. I test on my phone.
- Never trust an org id from the client. Resolve the org on the server from the session, an ElevenLabs agent id or a secret.
- Don't write ElevenLabs code from memory. Their agent product is now called ElevenAgents. When Phase 3 starts, run `npx -y @elevenlabs/cli@latest onboard init`, follow what it prints, and check the current docs for every endpoint and payload before coding against it.

## Phases
0. Scaffold: schema and RLS, magic-link auth, orgs and members, vertical files, seeded demo day. (Done.)
1. CRM screens: Board, Contacts, Today, Settings.
2. 3D overview and /dev/simulate.
3. Front desk agent (phone number and website widget, webhooks, call log).
4. Owner voice mode.
5. Billing with Stripe.
6. Marketing pages and free tools.

## Where things are
- `verticals/`: one plain object per vertical. `index.ts` keys them by id and holds the types. To add a vertical, copy a file, edit the values and add it to the index. Each org keeps its own copy in `orgs.config`, so edits to a file only reach new orgs.
- `supabase/migrations/`: the schema, RLS policies and the `create_org` function. Never edit a migration that has been run; add a new file.
- `lib/supabase.ts`: Supabase clients. `requireOrg()` gives a page the signed-in user and their current org, chosen from their memberships on the server. `supabaseAdmin()` skips RLS: scripts and webhooks only.
- `lib/seed.ts`: turns a vertical's `demo` day into rows. Used by onboarding and `scripts/seed.ts`.
- `lib/time.ts`: time zone helpers. Store UTC; show times in `org.timezone`.
- `app/`: pages and server actions. `proxy.ts` only refreshes the Supabase session cookie.
- `tests/`: `verticals.test.ts` runs offline; `rls.test.ts` runs against the Supabase project in `.env.local`.

## Rules for this codebase
- Every table has `org_id`, RLS enabled, and a policy using `private.my_org_ids()`. Add each new table to `tests/rls.test.ts`.
- Pages call `requireOrg()` and still filter queries with `.eq('org_id', org.id)`. RLS is the backstop, not the filter.
- Signed-in pages use the user's client so RLS applies. Webhooks find the org from the ElevenLabs agent id or a secret, then use `supabaseAdmin()`. Never take an org id from a request.
- UI text comes from `org.config.terms` and the stage labels, never hard-coded words like "patient" or "deal".
- `lib/`, `verticals/`, `scripts/` and `tests/` also run under plain Node, so they import each other with relative paths ending in `.ts` and use `import type` for types.
- Before committing: `npm run typecheck` and `npm test`. After changing a migration or a policy: `npm run test:rls`.
