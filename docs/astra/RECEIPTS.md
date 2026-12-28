# Recovering an interrupted card number

Implemented by **Codex (OpenAI)**. See also [circulation](CIRCULATION.md).

A player can close the installed game after the old registry issued a serial and before the phone saved the reply. Previously the next opening would retry the same UID. Astra uses the printed 90+ threshold. Some qualifying copies under the old rules now fall below it. For example, `nba:season:1960:hagancl01:ATL` qualified at level 2 under the previous rules. Comparing the checked-in eligibility tables found 2,491 NBA and 6,598 NFL edition IDs with at least one affected level. These are potential cases in the catalog. No live club count was collected.

## Recovery rules

| Situation | Behavior |
| --- | --- |
| Copy already has an issue | Keep it, including its namespace, regardless of grade. |
| Owned copy qualifies under today's rule | Use normal v2 numbering first. The existing ledger recognizes an earlier issue by namespace, sport, actor and copy UID. |
| Owned copy qualifies only under the old rule | Look for an existing receipt. A live match restores its original issue. A retired or absent result leaves the owned copy untouched. |
| Pre-Astra unnumbered sale or SBC qualifying under v1 | Check the ledger before retiring. Do the same for a new sale of an old-only copy. |
| A live issue is found for a removed copy | Attach the receipt to the existing saved retirement. The ordinary v2 queue retires it and waits for acknowledgment. This also covers a sale during a lookup. |
| Confirmed missing or already retired sale | Clear the matching unnumbered removal only. A lookup for an owned copy cannot clear a later sale. |
| Network error, partial data, conflicting UID, wrong scope or unsupported handler | Keep the pending data and retry. New issues do not wait on lookup backoff. |

No existing inventory UID, level, XP, active lineup, evolution, pack, coin or profile key is rewritten to identify the copy. No new storage key is needed. Profiles with a missing owned receipt and the existing retirement queue themselves supply the retry state. A server-confirmed miss on an owned copy is remembered in memory for the session. A later sale or a new session checks again. A receipt issued after an absence was confirmed on another device cannot be inferred from a deleted local record.

## Client and service

[Numbered sync](../../src/ut/numbered-sync.ts) runs when the selected sport has inventory or retirement work, connectivity and a visible page. Pending current issues and stamped retirements go first. Legacy eligibility is lazy and sport-specific. Soccer never used v1 numbering. GOAT and Spotlight continue to require the original pack receipt. Preview and artifact modes that disable registry sync stay disabled.

[The client](../../src/ut/registry.ts) signs a v2 `lookup` request with the existing identity. Each batch contains at most 25 UID, edition and level triples. Sale reasons and caller-supplied identities are excluded. [The handler](../../supabase/functions/card-registry/index.ts) uses the verified signature's actor. It only reads the matching rows of `ps_card_copies` with the related `ps_card_totals` via the [existing foreign key](../../supabase/migrations/20261030092417_live_card_circulation.sql). The service requires a complete PostgREST response including the exact result count. Missing rows must have an explicit `found: false` result for each requested pair in request order. The client checks actor, sport, namespace, UID, edition and receipt values before applying a batch.

The read path cannot issue or retire a number and cannot open a pack. Existing v1 and v2 copy and pack operations are unchanged. There are no SQL, database permission or schema changes. The updated Edge Function is required for recovery. A client reaching an older deployment keeps the pending record and can retry once the handler is available.

## Local verification

```sh
VITEST_MAX_WORKERS=1 node_modules/.bin/vitest run --maxWorkers=1 \
  src/ut/astra-soccer-registry.test.ts src/ut/circulation.test.ts \
  supabase/functions/card-registry/handler.test.ts
```

31 checks passed across those files. The client tests use fake timers and local responses. Handler tests use signed synthetic requests, a mock service database and checks on the outgoing GET, actor filters and result count. These checks do not contact production or apply a deployment.


## Registry v6 release

On 28 December 2026 Codex checked the Deno entry point and exercised it against an isolated PostgREST 18.0 instance backed by PostgreSQL 17 with the game's migrations. A test v1 client minted 25 synthetic copies. The signed lookup recovered all 25 original receipts in order. Changing the actor or namespace returned no matches. A mixed batch in a separate namespace returned the one matching receipt. Retiring one copy by sale and one by SBC, then replaying both, left 23 active and the same serial numbers. The empty namespace, empty result and a quoted UID were included.

Codex compared the eight deployed v5 sources to Git, then deployed v6 of `card-registry` with only `index.ts` changed. All eight deployed files matched the checkout after deployment. The original authentication settings apply. Only public aggregate reads were used for live gameplay checks. NBA, NFL and soccer each returned HTTP 200 with cumulative, active and revision maps. No live receipt lookup or issuance was performed in this check.
