---
paths:
  - "src/**"
  - "scripts/**"
  - "data/**"
  - "public/**"
  - "next.config.ts"
  - "tsconfig.json"
  - "package.json"
---

# The website (repository root)

- Next.js 16 and React 19. Next's own guides are in `node_modules/next/dist/docs/`; read the relevant one before using an API you haven't used in this version.
- Checks: `npm run typecheck` and `npm test` (the tests cover `scripts/`: the news pipeline, routing and signing). A change to pages or components also needs `npm run build`, because that is what the deploy runs.
- `data/news.json` and the community pins in `data/locations.json` are rewritten every morning by `.github/workflows/daily-intel.yml`. Change how they are produced in `scripts/`, not the files themselves.
- The site runs without any keys: every paid feature in `.env.example` is off until its variable is set. Don't make a feature require a key to render.
- The map stands in for the game world with real-world Florida. Never copy Rockstar's in-game map, art or text.
- The voice guide's tools are in `src/components/voice/voice-tools.ts`. If you change a tool there, the ElevenLabs agent's copy of that tool has to change with it, and its five agent tests should be run again.
