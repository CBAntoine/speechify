# Diorama

A CRM for small businesses that shows the business as a live 3D scene, with an ElevenLabs front desk that answers the phone. Each business picks a vertical at signup (dental clinic, pressure washing or general contractor), and the vertical sets the CRM's words, pipeline, 3D scene and voice agent.

**Status: Phase 0.** You can sign in with a magic link, create a business, pick its vertical and see a sample day. The CRM screens, the 3D view and the voice front desk come in later phases.

## Set up Supabase (once)

1. Create a project at [supabase.com](https://supabase.com) in the **Canada (Central)** region.
2. Create the tables: **SQL Editor → New query**, paste all of `supabase/migrations/20261204000000_init.sql`, then **Run**.
3. **Authentication → URL Configuration**
   - Site URL: your Netlify address once you have one (`https://<your-site>.netlify.app`). Until then, `http://localhost:3300`.
   - Redirect URLs: add `http://localhost:3300/**`, `http://192.168.*.*:3300/**` (your phone on Wi-Fi) and `https://<your-site>.netlify.app/**`.
4. **Authentication → Emails → Templates.** In both **Confirm sign up** (sent the first time) and **Magic link** (sent after that), replace the link with:

   ```html
   <a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email">Sign in to Diorama</a>
   ```

   The default link only works in the browser that asked for it. This one works wherever you open the email, and it goes back to the address you signed in from (laptop, phone or Netlify). The app already sets `RedirectTo` to `/auth/confirm`, so don't add that path to the template.
5. Until you add your own SMTP server (**Authentication → Emails → SMTP Settings**; Resend works), Supabase only emails people on your Supabase team, and only a few emails an hour. Sign up with the email address you use for Supabase.

## Run it

```bash
cd diorama
cp .env.example .env.local   # fill in the three values; each has a comment saying where to find it
npm install
npm run dev                  # http://localhost:3300
```

Enter your email, open the link, pick a business type and keep **Fill it with a sample day** ticked. You land on today's schedule, the calls since yesterday and a count per stage, all in that vertical's words.

## On your phone

- **Same Wi-Fi:** with `npm run dev` running, open the Network address it prints (like `http://192.168.1.20:3300`) on your phone. Ask for the sign-in link from the phone, so the link comes back to that address.
- **Netlify:** add a new project from this GitHub repo with **Base directory** `diorama` and the branch that has this code. Netlify detects Next.js and fills in the rest. Add the three variables from `.env.local` under **Project configuration → Environment variables**, deploy, then set the Supabase Site URL to the Netlify address.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3300. |
| `npm run build`, `npm start` | Production build, and serve it on port 3300. |
| `npm run typecheck` | TypeScript check. |
| `npm test` | Checks the vertical files and the sample days they produce. Works offline. |
| `npm run test:rls` | In your Supabase project: creates two throwaway users with a business each, proves neither can read, change or add the other's rows in any table through the browser's key, then deletes them. |
| `npm run seed` | Lists businesses. `npm run seed -- <slug>` wipes that business's contacts, deals, calls and activities and refills it with its vertical's sample day, timed around now. |

## How it fits together

- **Sign-in.** `app/page.tsx` asks Supabase to email a link. The link opens `app/auth/confirm/route.ts`, which trades it for a session cookie. `proxy.ts` keeps the cookie fresh.
- **Onboarding.** `app/onboarding/page.tsx` posts to `createOrg` in `app/actions.ts`. It calls the `create_org` database function, which creates the business and your owner membership together and stores a copy of the vertical file as the business's `config`. Then `lib/seed.ts` inserts the sample day as you, so row-level security checks every row.
- **Dashboard.** `requireOrg()` in `lib/supabase.ts` finds your business from your session on the server. The page reads today's bookings, recent calls and stage counts.
- **Security.** Every table has `org_id`. Row-level security shows you only rows of businesses you belong to. Composite foreign keys stop a row from pointing at another business's contact or deal. Owners can change their business's name, config, time zone and transfer number, but not its plan, minutes or phone and agent wiring.

## Adding a vertical

Copy `verticals/dental.ts`, change the values (words, stages, services, hours, scene, agent, marketing lines and the sample day), add it to `verticals/index.ts` and run `npm test`.
