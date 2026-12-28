# Numbering and circulation

Implementation and live backend update by **Codex (OpenAI)**, 27 December 2026.

## Meaning on the card

A stamp of **12/32** means the twelfth issue of that exact edition with 32 copies currently in circulation. A later issue increases the total. A sale or SBC that consumes a copy lowers the total once the server acknowledges its retirement. The left side never moves. The same card can later read **12/8**. The number on the right is a live population, with no lifetime cap. Moving a card to duplicate storage, changing a lineup or comparing players leaves the total unchanged.

This release uses the **printed overall of 90 or above**, including a level that first reaches 90. A positional match grade does not change eligibility. Previously issued numbers survive grade changes. Seasons, special editions and eligible foils have separate edition IDs. The first device to register an eligible pre-update copy gets the next number. Ties in one inventory use the existing stored order. A locally acquired or removed copy while offline cannot update other phones until it syncs. Initial ordering is first accepted server contact and does not reconstruct historical pull order. A GOAT or Spotlight pack uses its original receipt path.

## Where the data goes

| Code | Responsibility |
| --- | --- |
| [App](../../src/App.tsx) and [numbered-sync](../../src/ut/numbered-sync.ts) | Start after loading a sport. Collect pending retirements and eligible unnumbered copies. Group by namespace and send up to 25 changes per call. Apply replies by copy and edition ID to current state, including if a sale was made in flight. |
| [registry](../../src/ut/registry.ts) | Sign a request using the existing game identity and verify matching replies. Prices, voucher validation and GOAT odds remain in the pack path. |
| [circulation](../../src/ut/circulation.ts) | Subscribe for displayed editions and read aggregate counts, in groups of 40. A monotonic version protects against old responses. Recheck visible counts on network return, focus and at 30-second intervals. |
| [eligibility](../../supabase/functions/card-registry/eligibility.ts) | The same normalizer handles both sides. Weekly and repeating program keys share an eligibility rule, never a single issue sequence. |
| [registry function](../../supabase/functions/card-registry/index.ts) | The existing Supabase function verifies signed requests for all three sports. It checks namespace and edition and calls the restricted database functions. |
| [migration](../../supabase/migrations/20261227190451_astra_card_eligibility.sql) | Adds soccer eligibility to totals and copies. Sort edition locks consistently and preserve order within a batch. Only the service role may call the mint functions. |

The counts are shared metadata. They cannot restore a deleted local profile. No new login, identity, backup file or account reset is required. Existing cloud saves, Nostr matchmaking, leaderboards and gift delivery keep their respective stores. As before, a valid initial ordinary import is an attestation by the existing client identity. The issue service does not prove a pre-update acquisition from an independent transaction history.

## Deployment and rollback

The game remains on GitHub Pages. The existing registry project is `ryqaibujweiwwvdtswxj`. The database change is recorded remotely at **20261227202729** under the name `astra_card_eligibility`. The equivalent committed migration was prepared at **20261227190451**. Do **not** apply it twice. Match the recorded name and SQL before any future migration-history reconciliation. Registry v5 added soccer and printed-grade eligibility. The deployed **card-registry v6** includes a [signed read of interrupted receipts](RECEIPTS.md) and keeps the v1 and v2 formats. **player-save v2** was unchanged. There are no service credentials in the game.

For a Pages rollback use the pre-Astra source tree in [the restore branch](https://github.com/QemmHD/perfect-season/tree/backup/pre-astra-2026-12-27) as a reference. Preserve the expanded reader for post-release data, including the new packs, receipts and season fields. A client fix with current readers avoids stripping newer inventory in a legacy save. Keep registry v6 and its ledger in service. Never reset sequences, overwrite receipts, delete issued copies or recreate player accounts as part of an app rollback.

## Reproduce locally

Run `npm run data:astra-registry -- --check --exhaustive` from the project root. [build_astra_registry.ts](../../scripts/build_astra_registry.ts) checks the three `src/data/astra/eligibility-*.json` tables against `supabase/functions/card-registry/thresholds.json`. The linked tests are [queue and reply integrity](../../src/ut/astra-soccer-registry.test.ts), [active counts](../../src/ut/circulation.test.ts), [handler](../../supabase/functions/card-registry/handler.test.ts) and [transactional SQL](../../supabase/tests/astra_registry.sql). Run SQL tests only on an isolated database with the migrations applied.

The exhaustive pass checked 476,630 card/level combinations including variants. A local PostgreSQL test with 40 synthetic identities and 1,000 issues ended with 501 active after retirements. The deployment check compared remote sources, read aggregate consistency and checked the public count path. No live test cards were issued or sold. Use a separate origin and disposable local storage for testing. A relay namespace on its own does not isolate the phone’s profile keys.
