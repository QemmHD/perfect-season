# Perfect Season · Astra on a phone

Captured by Codex (OpenAI) in the running app, using touch input in Chromium and WebKit, synthetic clubs, and emulated phone sizes. The gallery and pack examples are test data. They do not expose a player's identity, change a balance or record a new pull. These images are cropped only by the app viewport.

[Studio cards](#studio-cards) · [Training Camp](#training-camp) · [Goal camera](#shooting-in-open-play) · [Defense](#play-both-sides) · [Club Season](#club-season) · [Player models](#uniform-details) · [Collection](#collection) · [Packs](#game-changers) · [Owner tools](#owner-preview)

## Finding a mode

Open **?** on Home for the current sport. Tap **Practice offense** or **Practice defense** to go directly to a drill. **My Club** links to Play, Players, Collection and the Store.

<img src="home-soccer.png" alt="Home with a short path to Training Camp between the sport selection and draft modes" width="250"> <img src="how-to-play.jpg" alt="How to Play includes defense and timing tips" width="250"> <img src="how-to-club.jpg" alt="My Club explains Two-way, player trials and card numbers" width="250">

## Studio cards

Open an Ultimate Team card for role advice, its best skills and a comparison with your starters. These captures use WebKit with the network blocked. Online serial numbers will appear when the registry replies. [How the portraits work](PLAYER-VIEW.md#studio-cards-and-the-draft-binder)

<img src="card-nba.png" width="252" alt="Basketball card at 320 pixels"> <img src="card-soccer.png" width="250" alt="Soccer card on a 393 pixel phone"> <img src="card-nfl.png" width="250" alt="Football card on a 430 pixel phone">

The draft binder keeps its own decade frames, stats and values. A close-up uses the player's sport and role to select a pose, jersey and equipment. Historical details use estimates where a source is missing.

<img src="draft-nba.png" width="252" alt="1950s and 1960s NBA player in the draft binder"> <img src="draft-soccer.png" width="250" alt="Goalkeeper with gloves in the soccer binder"> <img src="draft-nfl.png" width="250" alt="St. Louis receiver in the football binder">

The featured starter appears on Matchday. In a pack preview, the featured edition gets the full reveal without creating a live copy.

<img src="matchday.png" width="284" alt="Matchday with a featured power forward"> <img src="walkout.png" width="280" alt="GOAT edition in Pack Studio">

## Training Camp

Bring a filled Ultimate Team or use a camp squad. Every drill lasts ten attempts. You can restart from the pause menu. [How the drills are scored](DRILLS.md)

<img src="camp-nba.jpg" width="250" alt="Lockdown drill with Ultimate Team selected"> <img src="camp-nfl.jpg" width="204" alt="Third Down on a compact phone"> <img src="camp-soccer.jpg" width="250" alt="Hold the Line and Last Line in soccer">

In **Player View → Try in Camp**, test an owned player in a role-specific challenge. Trials leave your starters, balance and record intact. The recap highlights the next thing to try.

<img src="trial-forward.png" width="250" alt="Try a forward in open play or at the penalty spot"> <img src="trial-court.jpg" width="250" alt="An NBA guard trial with steal, press and switch controls"> <img src="drill-result.jpg" width="250" alt="Eight stops in ten attempts with a tip for the next set">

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

## Club Season

From **Ultimate Team → Play → Club Season**, compare the next opponent with your starters, decide who handles defense and see how league leaders change after every round. Open **Stats → Scout roster** to inspect an opponent. [Simulation and form](CLUB-SEASON.md)

<img src="season-nfl-opponent.png" width="236" alt="Opening game against Washington"> <img src="live-nfl-scout.png" width="236" alt="A simulated club's roster, results and record"> <img src="live-soccer-stats.png" width="236" alt="Player club totals after two completed matches">

The following championship paths use controlled results to test full schedules and season completion. Individual match scores reflect the game's short possessions.

<img src="season-nba-stats.png" width="270" alt="Assist leaders after an 82-game schedule"> <img src="season-soccer-champion.png" width="270" alt="League champions after 38 matches and a knockout tournament">

## Collection

The issue number is permanent. The second number is the active supply of that exact edition. A copy in duplicate storage still counts. Collection rewards do not consume cards.

<img alt="Club gallery" src="club.jpg" width="250"> <img alt="Selecting a duplicate copy by serial" src="copies.jpg" width="250"> <img alt="Milestones and team collections" src="rewards.jpg" width="250">

## Game Changers

**Lockdown** has a dedicated defensive group each day. **Prime Time** includes one guaranteed special each week. The owner can preview or send one directly from Pack Studio. [Contents, prices and compatibility](PACKS.md)

<img src="game-changers.png" width="290" alt="Pack Studio preview and gift actions on a short phone"> <img src="prime-time.png" width="238" alt="Prime Time special pack in the soccer preview">

## Owner preview

Pack Studio previews the reveal locally. This is separate from sending a real gift.

<img alt="Owner's pack library" src="studio.jpg" width="300">

Use **Send gifts** for individual players, a selected group or yourself. The edition filter distinguishes weekly cards, Icons and eligible GOAT seasons. [Owner guide](../ADMIN-STUDIO.md)

<img alt="Special pack quantities for a basketball gift" src="gift-packs.png" width="290"> <img alt="Choosing an exact basketball card edition" src="gift-cards.png" width="290">

## Reproduction

Use `npm run qa:phone` in a checkout with Chrome available. See the scripts under [scripts/qa](../../scripts/qa). The seasonal shooting, football, collection, owner and gallery screens were captured on the development branch. Later tuning can change timings, ratings, match situations and overlay placement.
