# Astra on the Home Screen

Implemented and checked by **Codex (OpenAI)**. This covers the production Pages build. The single-file artifact uses its existing paths without the service worker.

## What players can expect

Keep the existing Home Screen app and open it online to pick up a release. Its install URL, scope, manifest, launch images, storage keys and account format stay the same. There is no reset, sign-in requirement or exported save file in this change. The worker handles static game assets only. The profile and the existing sync logic stay separate. Removing the app or clearing site data can erase local progress. Browser cache storage can also be evicted.

- After a complete install, all three draft rosters can launch even when a sport has never been opened. The page parses the selected sport. The installed app starts from its matching cached page without waiting up to 3.5 seconds on the network.
- Open Ultimate Team online once in each sport you want offline. After the archive has loaded, a later release carries that sport forward. A first visit to a new club still needs a connection for its archive. Online opponents, leaderboards, gifts, sync and serial numbers still need network access.
- The existing splash and iOS status area stay in place. The minimum spin is 700 ms on a new visit and 300 ms under an installed worker. Reduced motion removes the minimum. Font readiness has a one-second cap. End-to-end launch time also depends on device, storage and connectivity.
- If a script or roster fails before React can mount, the entry page offers **TRY AGAIN**. It also offers the button after 12 seconds with an empty root. A slow launch can still finish and hide it. Retrying reloads the page without touching the profile. The audio unlock handler in `src/lib/sound.ts` ignores this button so a failed module import cannot start the full sample queue just before the reload.

## Release behavior

`vite.config.ts` sorts Rollup modules into the install list, three on-demand card groups, and online-only static lookup tables. The draft game, data, real draft attributes, local fonts and other static dependencies are installed together. The NBA group includes its season references. NFL also includes combine data. `src/ut/cards.ts` calls `keepArchive` after a successful load, so first-use downloads that preceded worker control can be retained too.

`pwa/sw.js` scopes caches by deployment path and build. It recognizes legacy caches by their versioned names and matching entry URL. A cached card file identifies an opened club, since earlier workers sometimes included references for unused sports. Unchanged content-hashed files can be reused across builds. The worker checks the HTML release marker, refuses redirects and error pages for assets, and limits transfers to five at once. A failed install discards its candidate cache and leaves the previous active worker available. Once Astra controls the page, a new cached entry becomes available only after its required files arrive. On the first migration the legacy worker still controls its network-first navigation, so complete releases should be published together.

Static fetches match exact file URLs. The worker ignores non-GET requests, range requests, third-party URLs, queries on assets, version checks and API calls. Versioned navigation is limited to the app root or its index page, preserving sport links. Cleanup keeps up to one prior scoped set of changed immutable assets for already-open pages. It drops the old shell and leaves unrelated scope caches alone.

The HTML now carries the build ID. Changing the release timestamp alone no longer changes the JavaScript import graph. `src/lib/update.ts` checks the network version on the existing launch/resume path, asks the active controller which release it serves, and signals readiness only on an exact match. The existing menu gate in `src/App.tsx` still avoids interrupting a match or modal. A slow or failed install can finish on a later launch or resume. The update toast checks that the running version changed.

## Reproduce locally

Use the same Playwright setup as the other scripts in `scripts/qa`. The worker test starts its own disposable localhost server under `/perfect-season/`. A regular production build works. The separate module-isolation test needs the private Vite manifest.

```sh
node_modules/.bin/vite build --manifest
PS_QA_BUILD_ROOT=dist node scripts/qa/pwa.mjs

# Optional, with a production build of the previous release in another directory
PS_QA_BUILD_ROOT=dist PS_QA_PREVIOUS_ROOT=/absolute/path/to/previous/dist node scripts/qa/pwa.mjs

# For the startup test, keep this local preview running in a second terminal
node_modules/.bin/vite preview --port 4173
PS_QA_BUILD_ROOT=dist PS_QA_URL=http://localhost:4173/ node scripts/qa/startup.mjs
```

The previous release directory needs its entire production output, including `sw.js` and `version.json`. Use a distinct release ID for each build. The upgrade test starts with the earlier worker already controlling its page, opens each club, then relaunches at the same local origin with isolated fixture profiles. If a legacy install was interrupted before its worker cached a club, that archive still requires an online visit. It blocks external destinations and WebSockets. Do not point it at live accounts.

## Measurements

Local production builds. Sizes sum the listed files excluding HTTP headers. Gzip figures estimate each response at level 5. Actual network transfer varies with compression, the HTTP cache, menus visited and previously opened clubs.

| Build | Required files | Decoded bytes | Estimated gzip bytes |
| --- | ---: | ---: | ---: |
| Main `2598bf3`, Vite 5 | 97 | 11,888,335 | 3,536,457 |
| Earlier Astra `c4b7a74`, Vite 7 | 135 | 16,787,148 | 5,936,557 |
| Astra `3e6eb0f` with this change, Vite 7.3.8 | 134 | 14,192,405 | 5,798,643 |

The required list shrank by 2,594,743 decoded bytes from the earlier Astra build while adding first-use offline soccer support. It is still larger than main. An already active three-club phone may need a substantial one-time update. The local main-to-Astra upgrade served about 27 MB decoded for the three clubs together. The on-demand archives in this build were 4.06 MB for NBA, 5.61 MB for NFL and 3.69 MB for soccer. The five static registry tables total 0.78 MB and load when needed.

Two production builds with different version IDs and identical game files had byte-identical asset directories. Only the HTML, worker and version descriptor changed. The simulated metadata-only update requested zero hashed game assets, including with all three club archives already in use.

## Checks and limits

- Chromium, 390 × 844, touch and standalone flag. Fresh installs, offline first sport switches and individual club revisits, plus the locally built main release updated to Astra. The saved snapshots matched across NBA, NFL and soccer for player names, coins, XP, all 131 fixture cards, duplicate storage, lineups, six pending packs and records.
- A synthetic release while in Ultimate Team left the active screen in place. A new menu release applied with one reload. A deliberately incomplete update left the last installed game and clubs available offline. A separate missing soccer roster on a fresh visit displayed **TRY AGAIN** and recovered when the roster became available.
- Startup checks verified all three selections and unused draft data stayed out of the page's startup requests. The separate NBA and NFL attribute files contained real data on first offline load. Admin remained lazy. Targeted TypeScript checks and 55 tests across six profile, recovery, sync and sport-branch files passed.
- WebKit at 320 × 568 with standalone mode simulated. The three Ultimate Team hubs were visible online and then offline with the same ratings and chemistry. A deliberately unavailable soccer roster showed the 48 px retry button, which returned to onboarding after the roster became available. The WebKit check confirmed that this tap no longer starts any sample downloads.
- These are isolated browser checks. They do not establish behavior on every physical iPhone, the live GitHub Pages deployment, or a device whose site storage has been deleted or evicted.
