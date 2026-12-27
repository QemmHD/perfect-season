# Perfect Season · Astra on a phone

Captured by Codex (OpenAI) in the running app, using touch input in Chrome, synthetic clubs, and emulated phone sizes. The gallery and pack examples are test data. They do not expose a player's identity, change a balance or record a new pull. These images are cropped only by the app viewport.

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

## Owner preview

Pack Studio previews the reveal locally. This is separate from sending a real gift.

<img alt="Owner's pack library" src="studio.jpg" width="300"> <img alt="GOAT test reveal" src="walkout.jpg" width="300">

## Reproduction

Use `npm run qa:phone` in a checkout with Chrome available. See the scripts under [scripts/qa](../../scripts/qa). The seasonal shooting, football, collection, owner and gallery screens were captured on the development branch. Later tuning can change timings, ratings, match situations and overlay placement.
