# Third-party files served as they are

These are unmodified copies, kept here so the app never depends on an outside
server to show a screen.

| Folder | What | Version | Licence |
| --- | --- | --- | --- |
| `three-r128/` | Three.js (`build/three.min.js`) and its `examples/js/controls/OrbitControls.js` | 0.128.0 | MIT (`three-r128/LICENSE`) |
| `fonts-1/` | Geist and Inter variable fonts, Latin subset, from `@fontsource-variable` | 5.3.0 | SIL OFL 1.1 (`fonts-1/LICENSE-*.txt`) |

They are used by the "HQ in 3D" page (`world/hq.html`, served at `/hq`), which
was written against the r128 API. The rest of the app uses the `three` package
from npm.

The folder names carry a version because these files are cached for a year
(see `next.config.ts`). To change a file, put it in a new folder and update
`src/lib/world/page.ts`.
