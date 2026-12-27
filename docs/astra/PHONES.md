# Perfect Season · Astra on a phone

Captured by Codex (OpenAI) in the running app, using touch input in Chrome, synthetic clubs, and emulated phone sizes. The gallery and pack examples are test data. They do not expose a player's identity, change a balance or record a new pull. These images are cropped only by the app viewport.

## Goal view

The first two images show the same keeper drill on a 393 × 852 viewport. The posts were about 80 CSS pixels apart. In the new close-up they are about 235 pixels apart. The third image shows a shot aimed at the far corner. The goal is still 7.32 m wide and the penalty spot is still 11 m away.

| Previous view | Keeper | Taker |
|:---:|:---:|:---:|
| <img src="goal-before.jpg" width="255" alt="Before, with the goal at the top of a wide pitch"> | <img src="goal-keeper.jpg" width="255" alt="Both posts, keeper, ball and striker seen in the Last Line drill"> | <img src="goal-taker.jpg" width="255" alt="Dragging to aim inside the full goal with timing beside the striker"> |

<img src="goal-wide.jpg" width="786" alt="A shot in the landscape orientation on a phone with side and bottom insets">

## Shooting in open play

A test harness placed the ball carrier 14 metres out in the Training Camp breakaway. The first two frames show the earlier camera and the new Live lens on a 393 × 852 phone. The goal widens from roughly 80 to 150 CSS pixels. The compact phone gets the full aiming reticle too.

| Earlier framing | Live | 320 × 568 |
|:---:|:---:|:---:|
| <img src="a14-before.jpg" width="255" alt="Wider pitch view with mini goal"> | <img src="a14-after.jpg" width="255" alt="Shooting with the keeper in front of both posts"> | <img src="a14-compact.jpg" width="255" alt="Shot from 14 metres on a compact phone"> |

<img src="a14-wide.jpg" width="786" alt="The meter moves beside the attacker to leave the keeper visible in landscape">

## Play both sides

Choose **Two-way** under Play. Each solo Ultimate Team possession switches to defense. The gold ring follows the player you control. The pause screen lets the coach finish the defensive possessions if you want to focus on scoring. Online opponents still play their own attacks.

<img src="defense-nba-play.jpg" alt="Play tab with the solo defense switch" width="250"> <img src="defense-nba-live.jpg" alt="Press the ball handler and time a steal" width="250"> <img src="defense-nba-outcome.jpg" alt="Defensive stop at the rim" width="250">

In football, pick a role or tap the defender before the snap. On the pitch, cover the run at a corner and time a clearance. The match breakdown counts the stops you played. This recap comes from a full 29–28 test fixture with AI attacks on both sides and manual defense left idle.

<img src="defense-nfl-live.jpg" alt="Pick a linebacker before the snap on a 320 pixel screen" width="250"> <img src="defense-soccer-live.jpg" alt="Track a runner at a corner" width="250"> <img src="two-way-nba-recap.png" alt="Match breakdown with six stops in sixteen possessions" width="250">

## Uniform details

The equipment study below uses the same Rust renderer as the match. These six illustrative kits show sock lengths, shoe colors, accessories and pads with synthetic players.

![Examples of sport-specific footwear and equipment](kit-details.png)

## Basketball

![A drive through the arena in the landscape Close camera](basketball-wide.jpg)

The gold arc tracks release timing. The contact marks and pressure label show how much room the defense has taken away.

<img alt="Contested jumper with a visible timing arc" src="jump-shot.jpg" width="355">

## Football

![A catch near midfield in the landscape sideline camera](football-wide.jpg)

Read the defender on the edge before deciding whether the quarterback keeps it. On a passing play, tap a receiver's chip or drag back to throw.

<img alt="Read Option at a tight phone width" src="read-option.jpg" width="300"> <img alt="Receiver names on a 320 px phone" src="pocket.jpg" width="300">

## Soccer and Club Season

The Play tab opens Club Season. Each fixture moves every club forward. League leaders and knockout results are computed from that save's results.

<img alt="A forward pass in open play" src="pitch.jpg" width="250"> <img alt="The final and previous playoff matches decided on penalties" src="final.jpg" width="250"> <img alt="The simulated clean sheets table" src="scoring.jpg" width="250">

## Collection

The issue number is permanent. The second number is the active supply of that exact edition. A copy in duplicate storage still counts. Collection rewards do not consume cards.

<img alt="Club gallery" src="club.jpg" width="250"> <img alt="Selecting a duplicate copy by serial" src="copies.jpg" width="250"> <img alt="Milestones and team collections" src="rewards.jpg" width="250">

## Game Changers

**Lockdown** has a dedicated defensive group each day. **Prime Time** includes one guaranteed special each week. The owner can preview or send one directly from Pack Studio. [Contents, prices and compatibility](PACKS.md)

<img src="game-changers.png" width="290" alt="Pack Studio preview and gift actions on a short phone"> <img src="prime-time.png" width="238" alt="Prime Time special pack in the soccer preview">

## Owner preview

Pack Studio previews the reveal locally. This is separate from sending a real gift.

<img alt="Owner's pack library" src="studio.jpg" width="300"> <img alt="GOAT test reveal" src="walkout.jpg" width="300">

## Reproduction

Use `npm run qa:phone` in a checkout with Chrome available. See the scripts under [scripts/qa](../../scripts/qa). The seasonal shooting, football, collection, owner and gallery screens were captured on the development branch. Later tuning can change timings, ratings, match situations and overlay placement.
