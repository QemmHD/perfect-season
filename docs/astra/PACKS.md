# Game Changers in Ultimate Team

Codex (OpenAI) implemented these two fixed packs, original foil designs, gift safeguards and checks on 27 December 2026 for Astra. Open **Ultimate Team → Store → Packs → Game Changers**. Tap **Odds** on either offer before buying. The store uses earned coins. Both packs open locally with the sport’s installed card pool.

<img alt="Football Pack Studio on a 320 pixel phone with separate Preview and Gift actions for both packs" src="game-changers.png" width="280"> <img alt="Soccer Prime Time foil star at the start of a sample opening" src="prime-time.png" width="280">

## Choosing a pack

**Lockdown** is for building a defensive unit. One purchase per Eastern day. Each card is a different player with at least 80 in the listed gameplay attribute. Overall floors use the displayed UT rating. A player can have a defensive skill above that overall. These are existing Gold player seasons.

| Sport | Coins | Gold 78+ | Gold 82+ |
| --- | ---: | --- | --- |
| Basketball | 1,000 | Guard and small forward, each with perimeter defense 80+ | Power forward or center with interior defense 80+ |
| Football | 750 | One lineman with block shedding 80+, one linebacker with tackling 80+ and one defensive back with zone coverage 80+ | Three more, one per group with the same skill requirements |
| Soccer | 775 | Keeper with reflexes 80+, fullback and holding midfielder with defending 80+ | Center back with defending 80+ |

**Prime Time** is for a club ready to improve several spots at once. One purchase per Eastern week. The three sports have different squad sizes and quick-sale values.

| Sport | Coins | Gold 82+ | Gold 86+ | Special | Total cards |
| --- | ---: | ---: | ---: | ---: | ---: |
| Basketball | 3,300 | 4 | 1 | 1 | 6 |
| Football | 2,000 | 10 | 1 | 1 | 12 |
| Soccer | 2,700 | 7 | 1 | 1 | 9 |

The special is **97% Weekly Standout or 3% Hot Season**. Either result has a 5% chance to be holographic. The holographic finish occupies the same slot. The opening week determines the Standout group, including for gifts. Before duplicate protection, a Standout draw is 10% Featured and otherwise uniform over the other Standouts. An owned result redirects to a uniformly selected missing edition while any remain. A Hot Season draw uses the existing uniform promo pool.

Neither offer rolls GOAT, Spotlight or Legend cards. Spotlight remains at **0.05% GOAT per pack** in eligible sports, with the existing server receipt and retry behavior.

## Owner tools and compatibility

- **Settings → Admin → Store Packs** lists the two fixed products under the three editable Club Collection packs. **Preview** spends no coins and awards no cards. It runs the opening with throwaway sample IDs. It has no access to the current club’s duplicate protection. **Gift** opens the separate recipient, quantity and review steps. Opening the composer never sends anything.
- **Send Gifts → Packs → Game Changers** also works with yourself or one chosen player. Pick an online player or enter a full public key for an offline recipient. The regular recipient and reward draft stay in memory while preparing this separate gift. The original gift controls, group recipients and bundles still work with the original products.
- A separate direct gift prevents a legacy app claiming the coins in a mixed gift and silently discarding unknown packs. New gifts use the existing signed Studio envelope, a single recipient tag and the sender’s sport. The receiver must run an updated build in that sport within the existing **14-day** relay window. Delivery depends on the relay retaining the event. If an older client sees it first, it has nothing claimable and leaves the ID unused. Once accepted, the normal profile claim list and pending pack queue keep it from being claimed twice.
- Existing owner access, signed recipes, queued products, balances, card IDs, levels, ownership, duplicate storage, serial registration and storage formats are unchanged. The only new persisted values are fixed product IDs and their normal counters, pack records and claimed gift IDs. Store purchase limits are independent of gifted copies.

## Implementation map

| Code | Responsibility |
| --- | --- |
| [match-packs.ts](../../src/ut/match-packs.ts) | Fixed IDs `lockdown` and `primetime`, sport-specific slots, position groups, defensive skills, names and prices. Keep these IDs stable for pending gifts. |
| [packs.ts](../../src/ut/packs.ts) | Both offers use `packDefs → openPack → fill`. Lockdown caches eligible role lists by pool. Gold draws use the existing curve above the slot floor. Prime Time rolls the special first, so excluding its athlete from later golds cannot reroll the special. Both prefer missing gold editions and reject repeated athletes even across seasons. A final retry excludes everyone already drawn. Missing supply throws before the award. |
| [Store.tsx](../../src/ut/Store.tsx), [PackArt.tsx](../../src/ut/PackArt.tsx), [pack-art.css](../../src/ut/pack-art.css) | Odds use the actual slots and role definitions. The original shield and faceted star are inline SVG printed over the existing sport art. Both share the existing opening animation, sound, reduced-motion behavior and reveal order. |
| [content-packs.ts](../../src/ut/content-packs.ts), [UltimateTeam.tsx](../../src/ut/UltimateTeam.tsx) | Existing daily and weekly purchase keys. `buyLimited` rechecks the coins and limit at settlement. The normal opening route handles the debit, pack log, duplicate storage and collection. Signed gifts first enter the normal pending queue. |
| [AdminStudio.tsx](../../src/admin/AdminStudio.tsx), [pack-preview.ts](../../src/admin/pack-preview.ts), [Admin.tsx](../../src/ui/Admin.tsx) | Studio, local samples and gift review. Fixed products do not alter the editable catalog schema or its frozen snapshots. |
| [gifts.ts](../../src/net/gifts.ts), [gift-apply.ts](../../src/net/gift-apply.ts) | Existing caps and keys. Direct, same-sport, new-only transport and normal claim-once application. No new service or credential. |

## Checks and tuning

With the card pool from `eb47ed1`, Codex drew 4,000 of each product in each sport for a fresh club, 24,000 packs total. For each product the seed was `price/` followed by the zero-based index, cycling through weeks `2026-W30` to `2026-W41`. The table shows mean immediate quick-sale proceeds divided by the final price. It excludes other rewards. An individual club can see different returns.

| Sport | Lockdown mean | Return | Prime Time mean | Return |
| --- | ---: | ---: | ---: | ---: |
| Basketball | 513.40 | 51.3% | 1,570.87 | 47.6% |
| Football | 375.03 | 50.0% | 957.21 | 47.9% |
| Soccer | 387.08 | 49.9% | 1,249.50 | 46.3% |

No pack in that run repeated a player. Reusing the same seeds across sports produced the same 116 Hot Season and 206 holographic outcomes per 4,000 Prime Time packs. The smallest defensive slot had 57 distinct eligible players. A separate local comparison against the previous gift decoder at `eb47ed1` skipped both new products in all sports, then the current decoder accepted each signed fixture exactly once when replayed. Real relays and player profiles were excluded.

The [pack checks](../../src/ut/match-packs.sport-branches.test.ts) and [gift checks](../../src/net/match-packs.sport-branches.test.ts) run in all three sport passes. To isolate them, run the following from the project root.

```sh
for sport in nba nfl soccer
do
  PS_SPORT="$sport" node_modules/.bin/vitest run match-packs.sport-branches
done
```

The [phone check](../../scripts/qa/astra-packs.mjs) uses the existing localhost QA setup with serialized standard fixtures and Playwright. Set `PS_QA_URL` to the local app. Run `node scripts/qa/astra-packs.mjs` for Chromium or `PS_QA_BROWSER=webkit node scripts/qa/astra-packs.mjs` for WebKit. The script blocks other hosts and relay sockets, stops at gift review and tests purchases only on disposable copies. It checks previews, card counts and fit, reward draft restoration, displayed odds, price debits, second taps, pull history, pending packs and retained cards. The WebKit and Chromium passes used 320 × 568 for football and basketball and 393 × 852 for soccer with simulated safe areas. These browser checks do not measure physical iPhone performance or live relay delivery.
