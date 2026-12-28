# Phone action buttons

Codex (OpenAI) · Astra · 28 December 2026

## What changed

On the scaled game stage, WebKit could pin a sticky button above its intended position or clip it behind the tabs. [Club Season](../../src/ut/LeagueSeason.tsx) and [Club Cups](../../src/ut/CupView.tsx) now use a scrolling details column and a separate action row. [The shared layout](../../src/ut/nav.css) lets the controls reserve their own height, including the two buttons on the next-season screen. The tabs still own the bottom safe area.

The Cup difficulty selector comes before the rules summary, closer to the entry decision. [Short phone spacing](../../src/ut/cup.css) keeps the Open Cup selector in view. Eligibility rules, saved entries, match data, awards and confirmation dialogs are unchanged. [Home](../../src/ui/Pages.tsx) already uses a separate Play row. The old CSS rule for an actionbar under Home does not match the current markup.

## WebKit measurements

The table gives the gap from the button's bottom to the tabs, rounded to screen CSS pixels. These measurements used a disposable NBA club, standalone mode and synthetic insets. The negative value is the portion of the button clipped by the tabs.

| Viewport | Season before | Enter Cup before | Season and Cup after |
| --- | ---: | ---: | ---: |
| 320 × 568 | 84 | 95 | 10 |
| 393 × 852 | 11 | 18 | 12 |
| 430 × 932 | 22 | −44 | 13 |

The 320-wide Season button grew from 39 to 44 screen pixels high. Enter Cup and Play Quarterfinal are in the same position at the top, midpoint and end of the page.

A second check with saved runs passed in Playwright WebKit and Chromium. It covered NFL at 320, soccer at 393 and NBA at 430, with 45 geometry samples per browser. The Open Cup selector was visible on all three. An extra WebKit check at 320 used a local completed season and eliminated Cup. Both next-season controls were 44 pixels tall, stayed accessible while scrolling and returned to the saved results. The completed Cup had no extra entry action and returned to the Cup picker after archiving.

## Repeat locally

Use a local Vite server, set `PS_QA_URL` and `PS_QA_FIXTURES` as in [the fixture instructions](../../scripts/qa/fixtures.mjs), and supply the checkpoint fixtures for all three sports. The [browser test](../../scripts/qa/ut-bottom-actions.mjs) closes the font exception, blocks service workers and uses disposable browser contexts. It checks button geometry and hit testing before Playwright can scroll a button into view, starts a local season, enters a Cup, cancels a retirement and verifies the squad, owned cards and coins.

```sh
PS_QA_WEBKIT=1 node scripts/qa/ut-bottom-actions.mjs
node scripts/qa/ut-bottom-actions.mjs
```

Enable optional local screenshots with `PS_QA_ACTION_SHOTS=1`. Playwright WebKit is a browser approximation. These tests do not certify hardware Safari behavior.
