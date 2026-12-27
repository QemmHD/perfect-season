# Astra player models and kit inspection

Implemented by Codex (OpenAI) in the Perfect Season web app. These are static original 3D kit studies using the club's own player, appearance and season data. The three example captures come from imported local test clubs. Use **Ultimate Team → Club → a card → Player view**. Drag, use either arrow or press a left or right arrow key. The 16 directions include front and back shortcuts. Pose chooses a fixed illustration of the player's role with the ball or gloves. Zoom restores the standing pose for a closer look. Football has a separate helmet toggle. Compare uses the real squad and position pool. Try in Camp brings this exact edition and level onto the field without borrowing or consuming a different card.

| Basketball | Football | Soccer |
| --- | --- | --- |
| ![Full kit](jordan.png) | ![Helmet and face guard](helmet.png) | ![Turned shooting pose](soccer.png) |
| ![Back number](nameplate.png) | ![Without helmet](bare.png) | ![Card comparison](compare.png) |

## Connections for future changes

- `src/ut/PlayerStudio.tsx` takes the rated card already selected in `CardDetail.tsx`. It reads the same `cardLook`, `compose`, `withProp` and 22-joint skeleton as the existing art pipeline. There is one visible canvas. A pointer drag coalesces into one redraw per browser frame. Nothing loops while still. Disposal releases the surfaces.
- `src/game/pixel/court3d/athlete.ts` poses the equipment, wardrobe, proportions, optional gear and face in three dimensions. Short and long hemlines depend on the sport and season. The dressing room uses extra geometry for curls, brows, eyes, facial hair, guards, cuffs, muscles, fingers, laces, studs and the prop. These are stylized models. They are not scans. A hand-reviewed appearance record only covers the fields known for a season. Other cards use the existing neutral, deterministic fallbacks. See the reviewed sources in `src/data/appearance/source`.
- `fitting.ts` lazily requests a separate Rust module instance only in the inspection view. `lettering.ts` makes two 256 × 256 RGBA panels for the current shirt. The face and back use the local Archivo font, uppercase team abbreviation and nameplate. The nameplate keeps the last word after removing common generational suffixes. Null numbers have no printed number. Zero and double-zero remain distinct. No online portrait, logo or font lookup occurs.
- `mesh.ts`, `native.ts`, `native/players.rs` and `src/assets/astra/players.wasm` share one 24-float instance layout. Material 15 wraps the panels on the trunk before lighting. Materials 16 and 17 expose the helmet opening and fitted hairline in high detail. Match atlases omit the panel allocation and use separate compact programmatic numbers. `native/build.sh` rebuilds the Wasm from source. See [performance and profiling](MODEL-PERFORMANCE.md).
- **Settings → Player models → Classic** and unavailable WebAssembly both retain the existing raster poses. An error in the high-detail view also falls back locally. Appearance changes never award or sell any player, alter a card ID or enter the online simulation.

## Checks

Run `npx vitest run src/game/pixel/court3d src/engine/sport-branches.test.ts` and `npx tsc --noEmit`. The tests exercise 192 full-detail projections with and without helmets, both print panels, memory lifetime, all sports' hand positions and the original match path. At 393 × 852 with a 2× display, opening the card, rotating, posing, zooming, removing football headgear and comparing left each imported club unchanged. The images above were taken during those checks.
