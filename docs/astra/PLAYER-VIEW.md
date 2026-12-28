# Astra player models and kit inspection

Implemented by Codex (OpenAI) in the Perfect Season web app. These are static original 3D kit studies using the club's own player, appearance and season data. The three example captures come from imported local test clubs. Use **Ultimate Team → Club → a card → Player view**. Drag, use either arrow or press a left or right arrow key. The 16 directions include front and back shortcuts. Pose chooses a fixed illustration of the player's role with the ball or gloves. Zoom restores the standing pose for a closer look. Football has a separate helmet toggle. Compare uses the real squad and position pool. Try in Camp brings this exact edition and level onto the field without borrowing or consuming a different card.

| Basketball | Football | Soccer |
| --- | --- | --- |
| ![Full kit](jordan.png) | ![Helmet and face guard](helmet.png) | ![Turned shooting pose](soccer.png) |
| ![Back number](nameplate.png) | ![Without helmet](bare.png) | ![Card comparison](compare.png) |

## Kit detail pass

Codex (OpenAI) · 27 December 2026 · audited against `9bfca62`.

![Six synthetic kit studies with high and low court shoes, two football cleats, soccer boots, glove cuffs and clear and dark visors](kit-details.png)

These six static examples use the shipped Rust renderer and synthetic athletes from `pixel/__fixtures__/looks.ts`. The first row shows the whole kit. The next two rows show the shoe from the side and front. The bottom row shows how the equipment fits around the face.

- In `pixel/court3d/athlete.ts`, the calf and sock now meet at the cuff. Previously the calf hid the sock, sometimes leaving a floating stripe. Low soccer socks, high basketball socks, football socks and tights now cover the intended length. The existing heavy and stocky build hints affect shoulder and upper-arm width without moving the skeleton.
- Court shoes use a high or low collar at the same 1993 cut as the shorts. Football shoes follow the existing line or skill pads. Soccer boots use a narrower forefoot. These five original, unbranded shapes are art direction. Colours still come from the player's look or an equipped cosmetic. Heel piping, crossed laces, glove straps and sport-specific studs are reserved for the close inspection model.
- The fitting room shows a clear shield with reflected edges so the eyes remain visible. High-detail models now show the recorded mouthguard. Long sleeves follow the recorded accent. In `pixel/looks.ts` personal gloves now reach both card and match views, including soccer outfielders.

### Coverage and limits

Count the unique player IDs in the three `src/data/cards-*.json` files and join their season rows to the matching `src/data/appearance/*.json` files. A curated entry can specify just a few fields. Unspecified features retain the existing deterministic defaults. A blank shirt number stays blank.

| Sport | Players with a curated entry | Season rows with an entry | Legends with an entry | Promos with an entry |
| --- | ---: | ---: | ---: | ---: |
| Basketball | 445 / 3,587 | 5,348 / 21,304 | 120 / 120 | 518 / 518 |
| Football | 748 / 7,343 | 6,320 / 30,855 | 130 / 130 | 1,106 / 1,106 |
| Soccer | 413 / 9,008 | 2,589 / 29,943 | 132 / 132 | 230 / 277 |

All 43 first-run players and 40 GOAT editions had entries. Of 382 legends, 136 had an explicit face contour. Of 132 soccer legends, 122 lacked a source jersey number. The kit pass preserves every source and player ID. Across 82,102 season rows, matching card and match kits agreed on gloves, shoe colour, sleeves and sock cut. The audit included 39 black-glove soccer rows (14 keepers, 25 outfielders) and 2,272 low-sock rows.

### Regression checks

`court3d/fitting.test.ts` reads the Wasm pixels to catch occluded fabric at 35 and 324 pixels from three angles. It also checks the five shoe shapes, visor edges, mouthguard, and sleeve colour. `appearance-soccer.test.ts` covers a keeper, an outfielder and earned shoes. The shipped renderer and its memory contract are unchanged. The standard 1.8× match fixtures in `scripts/qa/model-performance.mjs` still emitted 456, 990 and 960 parts respectively for basketball, football and soccer.

In isolated Chromium, open **Club → Collection → Owned → an edition → Player**. Check the front, turn right once, choose Pose, toggle the football helmet, zoom and return to Back. These checks passed at 320 × 568 for soccer, 393 × 852 for football and 430 × 932 for basketball at 2× pixel density. Owned cards were unchanged. These were browser simulations. Physical iPhone performance remains unmeasured.

## Connections for future changes

- `src/ut/PlayerStudio.tsx` takes the rated card already selected in `CardDetail.tsx`. It reads the same `cardLook`, `compose`, `withProp` and 22-joint skeleton as the existing art pipeline. There is one visible canvas. A pointer drag coalesces into one redraw per browser frame. Nothing loops while still. Disposal releases the surfaces.
- `src/game/pixel/court3d/athlete.ts` poses the equipment, wardrobe, proportions, optional gear and face in three dimensions. Short and long hemlines depend on the sport and season. The dressing room uses extra geometry for curls, brows, eyes, facial hair, guards, cuffs, muscles, fingers, laces, studs and the prop. These are stylized models. They are not scans. A hand-reviewed appearance record only covers the fields known for a season. Other cards use the existing neutral, deterministic fallbacks. See the reviewed sources in `src/data/appearance/source`.
- `fitting.ts` lazily requests a separate Rust module instance only in the inspection view. `lettering.ts` makes two 256 × 256 RGBA panels for the current shirt. The face and back use the local Archivo font, uppercase team abbreviation and nameplate. The nameplate keeps the last word after removing common generational suffixes. Null numbers have no printed number. Zero and double-zero remain distinct. No online portrait, logo or font lookup occurs.
- `mesh.ts`, `native.ts`, `native/players.rs` and `src/assets/astra/players.wasm` share one 24-float instance layout. Material 15 wraps the panels on the trunk before lighting. Materials 16 and 17 expose the helmet opening and fitted hairline in high detail. Match atlases omit the panel allocation and use separate compact programmatic numbers. `native/build.sh` rebuilds the Wasm from source. See [performance and profiling](MODEL-PERFORMANCE.md).
- **Settings → Player models → Classic** and unavailable WebAssembly both retain the existing raster poses. An error in the high-detail view also falls back locally. Appearance changes never award or sell any player, alter a card ID or enter the online simulation.

## Checks

Run `npx vitest run src/game/pixel/court3d src/engine/sport-branches.test.ts` and `npx tsc --noEmit`. The tests exercise 192 full-detail projections with and without helmets, both print panels, memory lifetime, all sports' hand positions and the original match path. At 393 × 852 with a 2× display, opening the card, rotating, posing, zooming, removing football headgear and comparing left each imported club unchanged. The images above were taken during those checks.

## Studio cards and the draft binder

Implemented by Codex (OpenAI) on 28 December 2026. [Phone captures](PHONES.md#studio-cards)

- [CardArt](../../src/ut/CardArt.tsx) requests a 320 × 336 static portrait on cards with a layout width of at least 120. The Matchday header, player trial and featured walkout reuse the same pose key. The sealed pack starts warming the featured image before the reveal. Classic art is available immediately. The small club grid uses the original portrait path.
- [Draft portraits](../../src/game/pixel/draft-portrait.ts) share the draft lookup, color, jersey and pose data already used by [the binder](../../src/ui/Card.tsx). The flip and inspection versions now render at their display size. Scaling up an 84-pixel layer made the image and lettering look soft in WebKit.
- [useCover](../../src/game/pixel/useCover.ts) holds at most 24 finished PNGs in memory. [cover.ts](../../src/game/pixel/court3d/cover.ts) coalesces requests for a portrait, paints at most one per animation frame and releases its shared scratch renderer after 1.8 seconds idle. This needs no network image API, separate player archive, persistent image cache or per-card game loop. Models disabled, a missing Wasm file or low canvas memory leave the existing fallback available.
- [CardDetail](../../src/ut/CardDetail.tsx) keeps the tabs and actions outside the scrolling player information. Sticky positioning inside the transformed phone stage could leave the footer 86 pixels too high at 320 or push it below the screen at 430 in WebKit. Changing tabs returns to the start of the new pane. The close, development, favourite and sale actions use their existing handlers.
- Run `npm run qa:phone -- cards admin` with Chrome. For the additional 375, 320, 440, Classic and blocked-Wasm cases use `PS_QA_CARDS_FULL=1 npm run qa:phone -- cards`. With Playwright and its WebKit browser available, add `PS_QA_WEBKIT=1` to the cards run. The test checks actual image dimensions and input hit targets, opens all three tabs, scrolls to the last row and enters a trial. It compares the disposable club before and after.
