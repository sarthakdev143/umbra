# Umbra mechanics reference

Authoritative game data for the Umbra Phasmophobia clone. Everything in
`src/game/data/` is derived from the sources listed here. Where the real game
could not be verified, the item is listed under
[Unverified and deliberate deviations](#14-unverified-and-deliberate-deviations).

---

## 1. Sources actually read

| #   | Source                                                                                                                                                                                                                                                                                                                               | What it supports                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | https://phasmophobia.fandom.com/wiki/Ghost                                                                                                                                                                                                                                                                                           | Ghost roster (30 types, journal order), per-ghost strengths/weaknesses table, behaviour states, electronic interference radius (10 m, 15 m for the Raiju), ghost sounds (7 male / 6 female)  |
| S2  | https://phasmophobia.fandom.com/wiki/Evidence                                                                                                                                                                                                                                                                                        | The 7 identifying evidence types and the tool that reveals each; the per-ghost evidence matrix (30 rows)                                                                                     |
| S3  | https://phasmophobia.fandom.com/wiki/Equipment                                                                                                                                                                                                                                                                                       | Every price and carry limit, starter vs optional equipment                                                                                                                                   |
| S4  | https://phasmophobia.fandom.com/wiki/Money                                                                                                                                                                                                                                                                                           | Contract payouts, objective/media/bone rewards, difficulty multipliers, dead-player penalty                                                                                                  |
| S5  | https://phasmophobia.fandom.com/wiki/Difficulty                                                                                                                                                                                                                                                                                      | The five difficulties (Amateur, Intermediate, Professional, Nightmare, Insanity), Challenge Mode, Custom                                                                                     |
| S6  | https://phasmophobia.fandom.com/wiki/Map                                                                                                                                                                                                                                                                                             | Map list and sizes (9 small / 6 medium / 2 large), light limits (9 / 8 / 7), investigation area rules                                                                                        |
| S7  | https://phasmophobia.fandom.com/wiki/Hunt                                                                                                                                                                                                                                                                                            | Ghost speed model: base 1.7 m/s, +0.05x per second with line of sight, cap 1.65x; per-ghost speed modifiers (Dayan, Jinn, Raiju, Aswang, Deildegast, Deogen, Hantu, Kormos, Revenant, Thaye) |
| S8  | https://phasmophobia.fandom.com/wiki/Sanity                                                                                                                                                                                                                                                                                          | Sanity model, per-ghost hunt sanity thresholds, Banshee using its target's sanity                                                                                                            |
| S9  | https://phasmophobia.fandom.com/wiki/Salt                                                                                                                                                                                                                                                                                            | Salt behaviour: ghost leaves an indent and UV-visible footprints; Wraiths and enraged Gallus ignore salt entirely; Tier III salt slows the ghost                                             |
| S10 | https://phasmophobia.fandom.com/wiki/Voodoo%20Doll                                                                                                                                                                                                                                                                                   | The voodoo doll cursed possession: pins force a ghost interaction, $7 photo reward                                                                                                           |
| S11 | https://phasmophobia.fandom.com/wiki/Firelight                                                                                                                                                                                                                                                                                       | The real "candle": $15, max 4, placeable flame, 2 m range, 33% sanity-drain reduction; Onryo interaction                                                                                     |
| S12 | https://phasmophobia.fandom.com/wiki/Spirit%20Box%20(Evidence)                                                                                                                                                                                                                                                                       | Spirit Box response requirements (ghost must have Spirit Box evidence, same room, 3/4/5 m by tier, lights off); Deogen heavy-breathing response; Moroi curse                                 |
| S13 | https://phasmophobia.fandom.com/wiki/Myling                                                                                                                                                                                                                                                                                          | Myling behaviour: audible only within 12 m while hunting, paranormal sounds every 64-127 s                                                                                                   |
| S14 | https://phasmophobia.fandom.com/wiki/Obake                                                                                                                                                                                                                                                                                           | Obake behaviour: fingerprints disappear faster, unique fingerprint pattern, model blink while hunting                                                                                        |
| S15 | https://phasmophobia.fandom.com/wiki/The%20Twins                                                                                                                                                                                                                                                                                     | Twins behaviour: mimics the other twin, one slow one fast, modelled as a single ghost                                                                                                        |
| S16 | https://phasmophobia.fandom.com/wiki/Deogen                                                                                                                                                                                                                                                                                          | Deogen hunt sanity threshold of 40% and its speed range (0.4-3 m/s)                                                                                                                          |
| S17 | https://phasmophobia.fandom.com/wiki/Jinn                                                                                                                                                                                                                                                                                            | Jinn: EMF 2 or 5 at the fuse box, 25% sanity drain, fixed 2.5 m/s when empowered                                                                                                             |
| S18 | https://phasmophobia.fandom.com/wiki/Onryo                                                                                                                                                                                                                                                                                           | Onryo: blows out flames, a flame within 4 m blocks its hunt, cannot light fire sources                                                                                                       |
| S19 | https://phasmophobia.fandom.com/wiki/Hantu                                                                                                                                                                                                                                                                                           | Hantu: freezing breath when the fuse box is off, speed 1.4-2.7 m/s by temperature                                                                                                            |
| S20 | https://phasmophobia.fandom.com/wiki/Spirit                                                                                                                                                                                                                                                                                          | Spirit: incense blocks hunts for 180 s, hunt at 50% sanity                                                                                                                                   |
| S21 | Per-ghost pages of S1, read as raw wikitext through the MediaWiki API (`?action=raw`): Aswang, Banshee, Dayan, Deildegast, Demon, Deogen, Gallu, Goryo, Hantu, Jinn, Kormos, Mare, Moroi, Myling, Obake, Obambo, Oni, Onryo, Phantom, Poltergeist, Raiju, Revenant, Shade, Spirit, Thaye, The Mimic, The Twins, Wraith, Yokai, Yurei | Each ghost's `{{Ghost}}` template: exact `Evidence1/2/3`, strengths, weaknesses, abilities                                                                                                   |
| S22 | Per-map pages of S6, read the same way: 6 Tanglewood Drive, Grafton Farmhouse, Brownstone High School, Prison, Bleasdale Farmhouse, Maple Lodge Campsite, Sunny Meadows Mental Institution, Point Hope                                                                                                                               | Map size, floor count, room count, exits, and the room inventory of each map                                                                                                                 |
| S23 | https://www.ign.com/wikis/phasmophobia/Evidence                                                                                                                                                                                                                                                                                      | Independent 24-ghost evidence chart used to cross-check the wiki matrix                                                                                                                      |
| S24 | https://vaagame.com/en-US/guides/phasmophobia-ghost-guide-all-ghosts-evidence                                                                                                                                                                                                                                                        | Independent 30-ghost evidence table and per-ghost tells; cross-checked against S2                                                                                                            |
| S25 | https://www.gamesnews.gg/guides/phasmophobia-ghost-types-evidence-hunt-sanity-tells                                                                                                                                                                                                                                                  | Hunt sanity thresholds and speeds per ghost; every value was re-confirmed against S1/S8/S21                                                                                                  |
| S26 | https://bloxodes.com/wiki/phasmophobia/ghosts                                                                                                                                                                                                                                                                                        | Gallu and Wraith salt behaviour (Gallu passes over salt without disturbing it while enraged)                                                                                                 |
| S27 | https://phasmophobia.fandom.com/wiki/Guides/Common_misconceptions                                                                                                                                                                                                                                                                    | Crucifixes never stop a hunt that has already started, even for the Demon; the Deogen is the only ghost that sees through walls                                                              |
| S28 | https://steamcommunity.com/sharedfiles/filedetails/?id=2265319384                                                                                                                                                                                                                                                                    | Voodoo doll item text and the real shop item list                                                                                                                                            |

---

## 2. Ghost roster (30)

Journal order is alphabetical, exactly like the in-game journal (S1). Ids are
lowercase snake_case and stable - they are used as asset keys and in net
payloads.

Evidence column: the **first three ids are the canonical identifying set**
(unique across the roster as sets, as in the real game). The board rules
over a ghost's **full** evidence list, though, and three ghosts are named
by three-plus-tell rather than three alone: The Mimic's fake orb makes its
full list (freezing, spiritbox, uv, ball) a superset of Hantu's and
Onryo's canonical three, and of Kormos's three likewise, so Hantu needs
its salt tell, Onryo its candle tell and Kormos its fingerprints tell to
be told apart from the Mimic. Every other tell remains optional colour:
it never identifies a ghost on its own.

| id            | Name        | Canonical evidence           | Tell evidence            | Hunt thr.                                     | Speed m/s                                | Difficulty | Abilities                                  |
| ------------- | ----------- | ---------------------------- | ------------------------ | --------------------------------------------- | ---------------------------------------- | ---------- | ------------------------------------------ |
| `aswang`      | Aswang      | dots, freezing, writing      | -                        | 0.50                                          | 1.7 (max 2.53)                           | 4          | hideFromSpiritBox                          |
| `banshee`     | Banshee     | dots, ball, uv               | -                        | 0.50                                          | 1.7                                      | 4          | hideFromSpiritBox                          |
| `dayan`       | Dayan       | emf5, ball, spiritbox        | -                        | 0.65                                          | 2.25 (1.2 if the player stands still)    | 3          | -                                          |
| `deildegast`  | Deildegast  | dots, writing, emf5          | -                        | 0.50                                          | 3.0, losing 0.1 m/s for every prop moved | 4          | hideFromSpiritBox                          |
| `demon`       | Demon       | writing, uv, freezing        | smudge                   | 0.70                                          | 1.7                                      | 5          | hideFromSpiritBox                          |
| `deogen`      | Deogen      | dots, writing, spiritbox     | -                        | 0.40                                          | 3.0 far, 0.4 up close                    | 5          | -                                          |
| `gallu`       | Gallu       | emf5, uv, spiritbox          | salt                     | 0.60                                          | 1.7                                      | 3          | -                                          |
| `goryo`       | Goryo       | dots, emf5, uv               | -                        | 0.50                                          | 1.7                                      | 3          | hideFromSpiritBox, onlyMovesWhenUnobserved |
| `hantu`       | Hantu       | ball, uv, freezing           | salt                     | 0.50                                          | 1.7 (1.4-2.7 by temperature)             | 4          | hideFromSpiritBox, stealsSalt              |
| `jinn`        | Jinn        | emf5, uv, freezing           | light                    | 0.50                                          | 2.5 when empowered                       | 4          | hideFromSpiritBox, drainsSanity            |
| `kormos`      | Kormos      | ball, spiritbox, uv          | fingerprints             | 0.50 (0.70 if players sprint nearby)          | 1.7, and it hears a sprint from 30 m     | 4          | -                                          |
| `mare`        | Mare        | writing, ball, spiritbox     | light, footprints        | 0.60 (0.40 lit)                               | 1.7                                      | 4          | -                                          |
| `moroi`       | Moroi       | writing, freezing, spiritbox | smudge                   | 0.50                                          | 1.7                                      | 4          | drainsSanity                               |
| `myling`      | Myling      | writing, emf5, uv            | -                        | 0.50                                          | 1.7                                      | 2          | hideFromSpiritBox, mimicsVoice             |
| `obake`       | Obake       | emf5, ball, uv               | fingerprints, footprints | 0.50                                          | 1.7                                      | 2          | hideFromSpiritBox                          |
| `obambo`      | Obambo      | writing, uv, dots            | -                        | 0.65 aggressive (0.10 calm)                   | 1.445 calm / 1.955 aggressive            | 4          | hideFromSpiritBox                          |
| `oni`         | Oni         | dots, emf5, freezing         | -                        | 0.50                                          | 1.7                                      | 4          | hideFromSpiritBox                          |
| `onryo`       | Onryo       | ball, freezing, spiritbox    | candle                   | 0.60 (a lit flame within 4 m blocks its hunt) | 1.7                                      | 4          | cannotMoveInLight                          |
| `phantom`     | Phantom     | dots, uv, spiritbox          | -                        | 0.50                                          | 1.7                                      | 3          | -                                          |
| `poltergeist` | Poltergeist | writing, uv, spiritbox       | fingerprints, doll       | 0.50                                          | 1.7                                      | 3          | -                                          |
| `raiju`       | Raiju       | dots, emf5, ball             | light                    | 0.50 (0.65 while the team's equipment is out) | 2.5 near electronics                     | 4          | hideFromSpiritBox                          |
| `revenant`    | Revenant    | ball, freezing, writing      | -                        | 0.50                                          | 3.0 hunting, 1.0 blind                   | 4          | hideFromSpiritBox                          |
| `shade`       | Shade       | emf5, freezing, writing      | -                        | 0.35                                          | 1.7                                      | 1          | hideFromSpiritBox                          |
| `spirit`      | Spirit      | emf5, writing, spiritbox     | smudge                   | 0.50                                          | 1.7                                      | 1          | -                                          |
| `thaye`       | Thaye       | dots, writing, ball          | -                        | 0.75 down to 0.15 as it ages                  | 2.75 down to 1.0 as it ages              | 4          | hideFromSpiritBox                          |
| `the_mimic`   | The Mimic   | freezing, spiritbox, uv      | ball (fake orbs)         | 0.50                                          | 1.7                                      | 4          | -                                          |
| `the_twins`   | The Twins   | emf5, spiritbox, freezing    | -                        | 0.50                                          | 1.7 calm / 3.15 aggressive               | 3          | -                                          |
| `wraith`      | Wraith      | dots, emf5, spiritbox        | -                        | 0.50                                          | 1.7                                      | 2          | teleports                                  |
| `yokai`       | Yokai       | dots, ball, spiritbox        | -                        | 0.50 (0.80 while players talk)                | 1.7                                      | 4          | -                                          |
| `yurei`       | Yurei       | dots, ball, freezing         | smudge                   | 0.50                                          | 1.7                                      | 3          | drainsSanity                               |

Notes on the behaviour parameters:

- **Speed** is the real game value (S7). The default 1.7 m/s is the real base
  speed; with line of sight a ghost accelerates by 0.05 x base per second up to
  1.65 x base (2.8 m/s) - `LOS_SPEED_BOOST` in
  `src/game/ghosts/controller.ts`. Umbra has no Blood Moon, so nothing is
  added to the base speed.
- **Hunt sanity threshold** is the average team sanity at or below which the
  ghost may start a hunt. 0.50 is the real default (S8); the per-ghost values
  are the real ones (S16, S25). A ghost that has a rule of its own hunts at a
  second threshold, and the table shows it in brackets.
- **hideFromSpiritBox** keeps the ghost from publishing the Spirit Box field
  at all (`src/game/ghosts/behaviours.ts:345`), so the box never answers for
  it. A ghost whose roster evidence carries no `spiritbox` never answers
  either: every reading tool asks the ghost which evidence it leaves before it
  publishes a field (`src/game/equipment/system.ts:547`).
- **Abilities** are the seven flags the schema carries (`GhostAbilities` in
  `src/game/data/schema.ts:45`): `hideFromSpiritBox`,
  `onlyMovesWhenUnobserved`, `stealsSalt`, `mimicsVoice`, `drainsSanity`,
  `cannotMoveInLight` and `teleports`. A ghost that leaves fingerprints or
  footprints does it through its evidence table and its entry in
  `src/game/ghosts/rules.ts`, not through a flag.
- **Difficulty (1-5)** is the clone's own danger rating that drives contract
  payout and bot caution. It is derived from the real threat profile
  (Demon and Deogen at 5, Shade and Spirit at 1).

---

## 3. Evidence types (14)

| id             | Name                  | Tool        | Real game origin                                                                                                                    |
| -------------- | --------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `emf5`         | EMF Level 5           | emf         | Real identifying evidence (S2)                                                                                                      |
| `spiritbox`    | Spirit Box            | spiritbox   | Real identifying evidence (S2)                                                                                                      |
| `uv`           | Ultraviolet           | uv          | Real identifying evidence (S2)                                                                                                      |
| `dots`         | D.O.T.S. Projector    | dots        | Real identifying evidence (S2)                                                                                                      |
| `writing`      | Ghost Writing         | book        | Real identifying evidence (S2)                                                                                                      |
| `freezing`     | Freezing Temperatures | thermometer | Real identifying evidence (S2)                                                                                                      |
| `fingerprints` | Fingerprints          | uv          | Ultraviolet sub-finding (S2, S9)                                                                                                    |
| `footprints`   | Footprints            | uv          | Ultraviolet sub-finding in salt (S9)                                                                                                |
| `ball`         | Ghost Orb             | camera      | Real identifying evidence; the floating sphere of light caught on the video feed (S2)                                               |
| `candle`       | Flame                 | candle      | The ghost extinguished a flame; the Onryo blows out candles and campfires (S11, S18)                                                |
| `salt`         | Salt Disturbed        | salt        | A salt pile was disturbed (S9, S26)                                                                                                 |
| `doll`         | Voodoo Doll           | camera      | The real cursed possession (S10, S28)                                                                                               |
| `light`        | Light Flicker         | flashlight  | Ghost interference flickers lights within 10 m, 15 m for the Raiju (S1); the Mare turns lights off, the Jinn overloads the fuse box |
| `smudge`       | Smudge Burn           | smudge      | Incense blinded or repelled the ghost (S11, S20)                                                                                    |

The Crucifix and the Sanity Medication produce no identifying evidence in the
real game, and the fixed `EvidenceId` vocabulary has no row for them, so they
are the only two tools with no evidence mapping.

---

## 4. Equipment (13)

Prices and carry limits are the real shop values (S3, S11, S28).

| id            | Real item          | Price | Max carry | Notes                                                                                                         |
| ------------- | ------------------ | ----- | --------- | ------------------------------------------------------------------------------------------------------------- |
| `flashlight`  | Flashlight         | $30   | 4         | Battery drains the beam. Droppable.                                                                           |
| `emf`         | EMF Reader         | $45   | 2         | Reads levels 1-5; level 5 is evidence.                                                                        |
| `spiritbox`   | Spirit Box         | $50   | 2         | Needs a dark room and the ghost within 5 m of the box (S12).                                                  |
| `thermometer` | Thermometer        | $30   | 2         | 0 C / 32 F or lower is Freezing Temperatures.                                                                 |
| `salt`        | Salt               | $15   | 3         | Two uses per container. Reveals footprints and slows the ghost that crosses the pile.                         |
| `uv`          | UV Light           | $35   | 2         | Reveals fingerprints, handprints and footprints.                                                              |
| `camera`      | Video Camera       | $50   | 4         | Live feed; shows the Ghost Orb and photographs the Voodoo Doll. It never puts D.O.T.S. evidence on the board. |
| `dots`        | D.O.T.S. Projector | $65   | 2         | Green laser grid; the only tool that puts a silhouette on the board.                                          |
| `candle`      | Firelight          | $15   | 4         | Placeable flame that burns for 180 s; a lit flame within 4 m blocks the Onryo (S11, S18).                     |
| `crucifix`    | Crucifix           | $30   | 2         | Holds a ghost off inside its radius, and burns down near the ghost it holds off.                              |
| `smudge`      | Incense            | $15   | 4         | Burns for 60 s and blinds a hunting ghost for 6 s (S11).                                                      |
| `pills`       | Sanity Medication  | $20   | 4         | Restores 30 points of nerve (40 on an easy contract, less on a harder one). Challenge forbids it.             |
| `book`        | Ghost Writing Book | $40   | 2         | Place it down and the ghost may write in it.                                                                  |

The numbers the tools actually use, before any upgrade, live in
`src/game/equipment/upgrades.ts`:

| Tool          | Base number                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| `flashlight`  | The beam dims as the battery drains; the camera battery is 300 s.                                           |
| `emf`         | The EMF field falls off over 14 m.                                                                          |
| `spiritbox`   | The box hears 5 m; the ghost publishes its field over 6 m.                                                  |
| `thermometer` | The cold is read over 9 m, which is as far as the ghost publishes it.                                       |
| `uv`          | The light reaches 3.2 m.                                                                                    |
| `camera`      | The camera frames a ghost at 11 m.                                                                          |
| `dots`        | The projector resolves a ghost at 5 m.                                                                      |
| `candle`      | 180 s of flame.                                                                                             |
| `crucifix`    | 4 m of protection, 45 s of life, burning at 3.5 s a second near the ghost.                                  |
| `smudge`      | 60 s of smoke over 3 m.                                                                                     |
| `salt`        | 0.5 kg a pile; a pile survives one pass of the ghost, and every extra 0.45 kg of salt buys it another pass. |
| `pills`       | 30 points of nerve restored.                                                                                |
| `book`        | The book picks the writing up at the ghost's own rate.                                                      |

### The standard kit

An investigator starts a contract with nine tools in hand: the torch, the EMF
reader, the spirit box, the thermometer, the salt, the UV light, the camera,
the D.O.T.S. projector and the ghost writing book (`DEFAULT_LOADOUT` in
`src/game/equipment/system.ts`).

The truck hands out a crucifix as well. It is granted to the wallet and it is
put in the hand, so the shop and the loadout agree about it. This matters more
than it looks: the ghost lives on the host, so an investigator who cannot
raise a crucifix cannot tell the host that one is raised, and a team with no
crucifix cannot hold the ghost off at all.

The loadout is the standard kit, plus the truck's crucifix, plus whatever the
player has bought, plus the kit a tier hands out. Buying a tool adds to the
loadout instead of replacing it.

A raised crucifix burns down on its own clock, and it is the same clock
wherever the crucifix was raised. An investigator's own burns down when the
ghost comes within reach of it, and the investigator tells the host when it is
spent, so the host takes it off the list of crucifixes that are holding the
ghost off. A crucifix that was put away, or that burned down near the ghost,
is not on that list any more, and the ghost must not be held off by a tool
nobody is holding.

Money and rewards (S4):

| Event                                                                                   | Reward                             |
| --------------------------------------------------------------------------------------- | ---------------------------------- |
| Ghost identification, small map                                                         | $100                               |
| Ghost identification, medium map                                                        | $150                               |
| Ghost identification, large map                                                         | $200                               |
| Each completed objective                                                                | $25-30                             |
| Photo / video media                                                                     | up to $231                         |
| Perfect investigation bonus (ghost + 3 objectives + bone + unique media + alive escape) | $50                                |
| Bone evidence                                                                           | $25 small / $35 medium / $50 large |

Difficulty multipliers (S4, S5): Amateur 1x, Intermediate 2x, Professional 3x,
Nightmare 4x, Insanity 6x. A dead player's multiplier drops to 0.5x.

### Umbra's own payout

The real game's numbers are above. Umbra pays its own way, and it pays it in
one place: `src/game/rules/reward.ts`. The host builds the payout from it,
the results screen prints its breakdown and the wallet is credited from the
split of its total, so the three cannot disagree.

    total = base + difficulty + objective + ghost + survival

- **base** is 120 dollars (`BASE_REWARD`, mirrored by
  `CONFIG.economy.baseReward`).
- **difficulty** is the tier's own multiplier applied to the base: 0.7x on
  `easy`, 1x on `medium`, 1.6x on `insane` and 2.1x on `challenge`. On
  `easy` this part is negative, and the breakdown says so instead of hiding
  it in the multiplier.
- **objective** multiplies by 1 for `identify`, 1.45 for `bone` and `urn`
  and 1.2 for every other kind.
- **ghost** multiplies by 0.8 plus a tenth of the ghost's own rating, so a
  one-star ghost is worth 0.9 and a five-star ghost 1.3.
- **survival** is the base award times the tier's rate (0.1, 0.15, 0.25 and
  0.5) times the share of the team still standing.

A night that was not won pays nothing at all: every part of its breakdown is
zero, and the report says so.

A night is also paid once. The payout carries the id of the night it belongs
to, the wallet refuses an id it has paid before, and the list of paid nights is
written down with the rest of the wallet, so a player who refreshes the page
is not paid for a night they have already been paid for. A payout that
arrives without an id is not guarded by one: the empty string is not a
contract, and treating it as one stopped every later payment dead.

---

## 5. Difficulty tiers

The real game has five difficulties plus a weekly Challenge Mode (S5). Umbra
uses three tiers plus Challenge:

| Umbra tier  | Real equivalent      | Real behaviour to replicate                                                                                                                                                                                                                                                                                                                                |
| ----------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `easy`      | Amateur              | Normal rewards, 5 min setup, frequent ghost activity, shortest hunting phase, no doors start open, sanity pills restore 40%, 50% of lost items returned                                                                                                                                                                                                    |
| `medium`    | Intermediate         | 2x rewards, 2 min setup, 1.5x sanity consumption, common activity, medium hunting phase, pills restore 35%, 25% of items returned, fuse box off at start, some hiding spots blocked                                                                                                                                                                        |
| `insane`    | Professional         | 3x rewards, no setup, 2x sanity consumption, uncommon activity, long hunting phase, pills restore 30%, no items returned, fuse box off, objective board does not say who the ghost answers, ghost room changes rarely, most hiding spots blocked                                                                                                           |
| `challenge` | Nightmare / Insanity | Nightmare: 4x rewards, 2x sanity consumption, longest hunting phase, pills restore 25%, ghost only gives 2 of its 3 evidence types. Insanity: 6x rewards, sanity starts at 75%, ghost gives only 1 evidence type, fingerprints last 60 s, a successful kill extends the hunt. The real Challenge Mode rotates weekly loadouts and difficulty settings (S5) |

### Umbra's four tiers

The table the game reads is `DIFFICULTY_PROFILES` in
`src/game/rules/difficulty.ts`. The lobby, the ghost, the equipment and the
payout all read this one table, so they cannot drift apart.

| Tier        | Aggression | Ghost speed | Hunt frequency | Event frequency | Nerve drain | Readings that lie | Gear wears | Payout | Medicine | Permadeath | Kit                              |
| ----------- | ---------- | ----------- | -------------- | --------------- | ----------- | ----------------- | ---------- | ------ | -------- | ---------- | -------------------------------- |
| `easy`      | 0.7        | 0.85        | 0.35           | 0.6             | 0.7         | 0                 | 0.75       | 0.7x   | yes      | no         | the team's own                   |
| `medium`    | 1          | 1           | 0.6            | 1               | 1           | 0.05              | 1          | 1x     | yes      | no         | the team's own                   |
| `insane`    | 1.35       | 1.15        | 0.85           | 1.4             | 1.35        | 0.2               | 1.4        | 1.6x   | yes      | no         | the team's own                   |
| `challenge` | 1.7        | 1.3         | 1              | 1.8             | 1.7         | 0.3               | 1.8        | 2.1x   | no       | yes        | the whole roster minus the pills |

What each number does in the game:

- **Ghost speed** multiplies the ghost's own speed. **Hunt frequency** is how
  often it is allowed to come. **Event frequency** is how often it works the
  world over: the interval is the base interval divided by it. **Nerve drain**
  scales what it takes off an investigator. **Readings that lie** is the chance
  that a reading is a false positive. **Gear wears** is how fast the
  consumables burn down.
- A tier that lies can never rule the ghost that is in the building out of the
  contract: the board treats an unreliable reading as no reading at all.

### The tier the lobby chose is the tier the room plays

The tier is not a local choice. The host writes the tier it chose into the
room's published state, and every client is told the tier the room is playing
by and reads the same profile from it. The ghost, the equipment and the payout
all read that one table, so the four cannot drift apart.

This used not to travel. The round's own account is that the room's state
carried a default difficulty that nothing ever wrote, and the host applied
its own state over the tier the lobby had chosen, so every contract was being
played on medium: no challenge kit in the wallet, no permadeath, no permanent
hunt, and the medicine working on the tier that forbids it.

### Challenge: the six things it changes

`CHALLENGE_CHANGES` in `src/game/rules/challenge.ts` is the list, and the
tier audit checks every entry against the table, so the list cannot rot into a
claim:

1. **The whole kit** - every tool in the shop except the sanity pills, in the
   wallet as well as in the hand, so the shop and the loadout agree.
2. **No medicine** - a pill restores no sanity at all.
3. **Permadeath** - one death ends that investigator for the rest of the night.
4. **A ghost that never rests** - it can start another hunt as soon as the last
   one ends.
5. **A harsher night** - 30% faster, angrier, hunting sooner, bleeding the
   nerve faster, three readings in ten lying and the gear burning through
   almost twice as fast.
6. **The payout** - 2.1x the base award, and half the base award again for a
   team that comes out whole.

---

## 6. The kind of contract

The lobby offers seven kinds of contract, and they are not seven names for the
same night. The rule for each is `OBJECTIVE_RULES` in
`src/game/objectives/rules.ts`; the pool the lobby draws from is
`objectivePool` in `src/game/match.ts`, and the two are checked against each
other, so a kind that is on offer but cannot be finished is a failure rather
than a surprise (`objectiveRulesAudit()`).

### The contract is proved before it is played

The pieces of a night used to be picked in different places, with nothing
checking that the promise could be kept. The generator in
`src/game/contracts/` builds the whole thing at once - the building, the
ghost, the tier, the objective and the money - and proves four things about
it before the host plays it:

| Proof        | What it checks                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `finishable` | the objective can be completed in that building: the item goes into a room the investigators can walk to |
| `solvable`   | the readings the ghost leaves name that ghost and no other one                                           |
| `hauntable`  | the ghost has one of its own rooms there, or the contract says plainly that it has not                   |
| `paid`       | the award is exactly what `contractReward()` pays for that night                                         |

A contract that cannot be proved is not offered: the generator refuses it with
the reason in plain words, and the host says so in the lobby rather than
starting a night that cannot be kept.

The generator is a function of the seed, the map, the tier, the objective and
the ghost, and the host proves the contract and then publishes it - the kind of
contract and where the item goes - on the room's authoritative channel. The
placement is therefore the host's, and it travels with the night: the bone
stands in the same place on every machine, because every machine uses the
host's placement rather than working the night out for itself. A machine
playing a night of its own, with no room to tell it, works the contract out
again for itself. `tools/inspect-contracts.ts` builds the combinations across
all eight maps, all four tiers, all thirty ghosts and all seven kinds and
checks every one of them, `tools/inspect-relay.ts` checks that the placement
agrees on both machines, and `tools/inspect-placement.ts` checks that the
object the game places is the object the contract named, that it is not
already at the truck, and that it can still be carried out.

| Kind       | Route      | Finished by                                               | Ghost can defend it | Tiers                |
| ---------- | ---------- | --------------------------------------------------------- | ------------------- | -------------------- |
| `identify` | `board`    | naming the ghost on the board                             | yes                 | all four             |
| `photo`    | `event`    | the `photograph` event                                    | yes                 | easy, medium, insane |
| `smudge`   | `event`    | the `smudge` event                                        | yes                 | easy, medium, insane |
| `bone`     | `delivery` | carrying the bone to the truck                            | yes                 | all four             |
| `urn`      | `delivery` | carrying the urn to the truck (walk, don't sprint)        | yes                 | all four             |
| `relic`    | `delivery` | carrying the sealed relic to the truck (2 readings first) | yes                 | all four             |
| `escape`   | `delivery` | carrying the keys to the truck                            | yes                 | easy, medium         |

Four of the seven are physical: the bone, the urn, the relic and the house
keys are objects in the world that an investigator finds, picks up and carries
out to the van. The ghost can break the bone and the urn while they lie on the
floor, and the urn also shatters if its carrier sprints continuously for more
than 1.5 s (a rattle warns at half that; stopping resets the timer), so the
urn is walked out. It cannot break the relic or the keys. The relic is sealed instead: it
cannot be picked up until the team holds two reliable readings, so the ghost
defends it by hunting the witnesses. It pays 1.45x like the bone and the urn.

---

## 7. The career record

The wallet says how much money there is; the career record says what the money
was for. It is plain JSON in `localStorage` under `umbra.career`
(`CAREER_STORAGE_KEY` in `src/game/economy/career.ts`), so it survives a
reload exactly like the wallet does.

One entry per contract: the contract id (the same id the payout guard uses),
the ghost, the tier, the objective, how the night ended, what it paid, how
long it took, how many of the team walked out, and where it was taken. The
summary counts the contracts, the ones survived, the ones lost, the money
earned and the ghosts named, and the journal reads as sentences rather than as
a table. The same night twice is one night: the record and the wallet use the
same contract id, so they agree about what has been paid for.

---

## 8. The room, its ledger and the handover

`src/net/room.ts` is the room's ledger: who is in the room, in which order,
and who owns it. Two rules keep it honest:

1. The owner only changes when the owner leaves. A peer that arrives, or that
   comes back after a handover, never takes the room off somebody else.
2. Every machine computes the owner the same way from the same events, so the
   room has one owner in every machine's eyes and not just in one.

Both transports use that one class, so a relay room and a peer-to-peer room
that saw the same arrivals and departures agree about the owner.

When the owner leaves, the next peer in the order takes the contract over, and
the new owner is told everything the old one knew: the players, the objective,
the ghost, the journal, the phase of the night, and the seed and the map. A
late joiner is told the same contract. A machine that loses the connection and
comes back is told the contract again, and it comes back under the same player
id unless the relay has counted it as gone, in which case it takes a new one
so the room never counts a dead machine twice.

---

## 9. The relay and its keep-alive

`server/index.mjs` is the fallback relay. It pings every socket that has been
quiet for 20 s (`PING_MS`) and drops one that has not answered within 90 s
(`PONG_TIMEOUT_MS`): a laptop that sleeps leaves a socket open until the
network says otherwise, and the room would keep counting a dead machine as a
player. Dropping it is what makes the contract change hands instead of waiting
for the network.

The transport has the same idea of time. 32 messages may wait for the relay to
name a machine (`MAX_PENDING`), and the oldest go first: a chat line is newer
than the snapshot burst behind it. When the send queue reaches 256 kB
(`CONGESTION_BYTES`) the world stream is dropped rather than queued, because
a queued position is a position that arrives too late to be true. A join that
the relay does not answer within 15 s is a failed join, not a hang.

---

## 10. The audio director

`src/game/audio-director/` owns the sound of the night. It runs seven
continuous layers - `emf`, `spiritbox`, `uv`, `dots`, `heartbeat`,
`breathing` and `drone` - and keeps them in step with the world: the EMF
buzz climbs with the needle, the heartbeat quickens as the nerve goes, the
drone fades in under 30 sanity and the breathing under 45. The ghost counts
as near at 12 m.

Every other sound is matched to the thing that caused it, through three tables
in `src/game/audio-director/events.ts`: the world events, the sounds the
player makes, and the sounds the tools make. A ghost's voice is spatialised,
and its reach is the reach its own rule gives it.

The room itself reacts to the state of the night: a presence bed swells as
the ghost comes within twelve metres, a tension bed tightens as the
investigator's sanity falls below fifty-five, and a hunt bed comes up when
the ghost starts hunting, with the room pushed down while it does - a quarter
of the way when the ghost is close and most of the way while it hunts, so the
hunt cry is the loudest thing in the night (`StateBed` in
`src/game/audio-director/mix.ts`). The three state beds are driven by the
night, not by a room: the ghost's distance, the investigator's nerve and
whether the hunt is running.

The night is framed by five sounds that happen to the investigators rather
than being made by them: the door of the van they arrive in, the radio in the
truck, the school's own bell, the sound the contract starts with and the sound
it ends with. The bell belongs to the school and to nowhere else, so it is
only heard in Brownstone High School - and it is rung there by the host as a
world event with a position, so it is heard once, and from the tower it was
rung from. The director plays the moments one per frame, so they arrive in
order rather than all at once (`src/main.ts`).

---

## 11. The text layer

`src/game/text/` is the one place the words of the game are written down:
fifteen modules, one per area, 313 keys. The UI asks for a key and gets a
string back; it never writes a sentence of its own. A key is a path
(`hud.meter.sanity.label`) and the key is a compile-time union, so a typo is a
build error rather than a blank. A key that is not in the table returns the key
itself, so a screen can never show the word "undefined".

The lore behind each ghost is in `src/game/data/lore.ts`, one line per
ghost, written in the roster's own voice. The type is the roster's own union,
so a ghost added without a line is a compile error. The words are a promise
about what the code does, and `tools/inspect-lore.ts` is where that promise is
checked: the tells a description names are the tells the ghost performs, the
readings it names are the readings the ghost leaves, the rooms it names are
rooms the buildings have, and the numbers it quotes are numbers that ghost's
own code holds.

---

## 12. Maps (8)

| id              | Real map                         | Style    | Real size | Real floors       | Real rooms |
| --------------- | -------------------------------- | -------- | --------- | ----------------- | ---------- |
| `tanglewood`    | 6 Tanglewood Drive (Bramblewood) | house    | small     | 2 (1F + basement) | 12         |
| `grafton`       | Grafton Farmhouse                | mansion  | small     | 3                 | 14         |
| `brownstone`    | Brownstone High School           | school   | large     | 2                 | 64         |
| `prison`        | Prison                           | prison   | medium    | 2                 | 31         |
| `bleasdale`     | Bleasdale Farmhouse              | farm     | medium    | 3                 | 21         |
| `maple_lodge`   | Maple Lodge Campsite             | camp     | medium    | 3                 | 28         |
| `sunny_meadows` | Sunny Meadows Mental Institution | hospital | large     | 2 (+ basement)    | 69         |
| `point_hope`    | Point Hope                       | asylum   | medium    | 10                | 16         |

Each location names the beds it is made of, and no two of the eight are made
of the same beds (`ambience` in `src/game/data/maps.ts`): Tanglewood has the
wind, the house settling and the crickets; Grafton the wind, the house settling
and a distant dog; Brownstone the wind, a corridor echo and the house settling;
the Prison the wind, a corridor echo and a chain; Bleasdale the wind, the
animals and the house settling; Maple Lodge the wind, the forest, a campfire
and the rain; Sunny Meadows the wind, a corridor echo and a hospital wheel; and
Point Hope the wind, the sea, a gull and the house settling.

Real light limits by map size (S6): small 9, medium 8, large 7 lights at once;
exceeding it trips the fuse box. The Umbra room lists are scaled down to a
generator-sized graph but keep each map's real character.

`getMap(id)` accepts the map id ("grafton") or the building style
("mansion"), so lobby code can use either. Each style is unique, so the
aliases are unambiguous.

### Level module alignment

`src/game/level/props.ts` ships 61 room archetypes. The 51 ids of the
vocabulary below are each their own archetype - `getArchetype(type)` looks
the id up in `FURNISHINGS` - and ten more exist for the parts of a building
that are not rooms of their own: `office`, `warehouse`, `lobby`,
`restaurant`, `nursery`, `shower_room`, `balcony`, `shrine`, `storage`
and `workshop`.

### The building says which night it is

A building is made from a map and a seed, and it says so: the level carries the
seed it was built from and the map that named it, so a building built for one
night cannot be passed off as the building of another. The menu shows a
building as a preview of a place, and it is not the night - a contract is
played in the building its own seed names (`MENU_LEVEL_SEED` and
`generateLevel()` in `src/game/level/generator.ts`).

### Every building has a ball

Every building gets one ghost's ball, placed in a random room on the ground
floor when the level is generated (`src/game/level/generator.ts`). The ball
is the first tell in the game - the ghost pushes it and the investigators have
to see it move - and the ghost orb is the one reading a building cannot
produce without a ball in it to push, so a building with no ball could not
honestly offer an identify contract for any of the twelve ghosts whose name
needs that reading. The ball is a loose object of its own, not part of the
merged furniture, so the ghost can pick it up and throw it across the room.

### Room type vocabulary (51 archetypes)

The level generator must implement exactly these ids. Every archetype is used
by at least one map and every room in every map uses only these ids.
`size` is the typical footprint in metres.

| type               | Purpose                              | Typical size |
| ------------------ | ------------------------------------ | ------------ |
| `foyer`            | Entry hall, the map's root room      | 6-10 x 5-8   |
| `hallway`          | Corridor, the main circulation spine | 10-16 x 3    |
| `stairwell`        | Stair landing connecting floors      | 5 x 5        |
| `living_room`      | Lounge with sofas and a TV           | 8 x 7        |
| `kitchen`          | Kitchen worktops and appliances      | 6-7 x 5-6    |
| `dining_room`      | Dining table and chairs              | 6-7 x 5-6    |
| `bedroom`          | Small bedroom                        | 6 x 5        |
| `master_bedroom`   | Main bedroom                         | 7 x 6        |
| `bathroom`         | Bathroom with sink, toilet, shower   | 4-5 x 3-4    |
| `study`            | Small office or staff room           | 6-7 x 5-6    |
| `library`          | Bookshelves and reading tables       | 7-10 x 6-8   |
| `hobby_room`       | Craft or play room                   | 5 x 5        |
| `work_room`        | Workshop with mannequins and tools   | 8 x 7        |
| `attic`            | Low roof space, boxes and beams      | 8-9 x 6-7    |
| `basement`         | Low cellar, concrete and shelving    | 8-14 x 3-8   |
| `garage`           | Car bay with workbench               | 7 x 6        |
| `utility_room`     | Boiler, fuse box, cleaning supplies  | 5-6 x 4-5    |
| `laundry_room`     | Washers and drying racks             | 5 x 4        |
| `pantry`           | Food store                           | 4 x 3        |
| `classroom`        | School classroom, desks and a board  | 9 x 7        |
| `science_lab`      | School lab benches and glassware     | 10 x 8       |
| `gym`              | School gymnasium and stage           | 14 x 11      |
| `principal_office` | School head office                   | 7 x 6        |
| `cafeteria`        | Canteen with long tables             | 12-14 x 9-11 |
| `locker_room`      | Changing room with lockers           | 8 x 6        |
| `cell_block`       | Prison wing of barred cells          | 14-16 x 9-10 |
| `cell`             | Single prison cell                   | 3 x 4        |
| `guard_office`     | Guard desk and monitors              | 6 x 5        |
| `warden_office`    | Warden's office                      | 7 x 6        |
| `visitation_room`  | Visitor meeting room                 | 8 x 7        |
| `infirmary`        | Prison or ward infirmary             | 8 x 6        |
| `security_office`  | CCTV and control room                | 6 x 5        |
| `yard`             | Open prison yard                     | 18 x 16      |
| `barn`             | Large farm barn                      | 14 x 12      |
| `stable`           | Horse stalls                         | 12 x 9       |
| `greenhouse`       | Glasshouse with plant beds           | 10 x 8       |
| `chicken_coop`     | Coop and fenced run                  | 6 x 5        |
| `hayloft`          | Hay storage above the barn           | 10 x 7       |
| `campsite`         | Pitched tent site with a fire ring   | 14 x 12      |
| `campfire`         | Lit campfire                         | 6 x 6        |
| `cabin`            | Wooden cabin with a porch            | 9 x 7        |
| `tent`             | Small camping tent                   | 4 x 4        |
| `reception`        | Campsite reception building          | 8 x 7        |
| `path`             | Outdoor path or trail                | 12 x 4       |
| `ward`             | Hospital ward of beds and curtains   | 9 x 7        |
| `dormitory`        | Dormitory with bunk beds             | 12 x 9       |
| `day_room`         | Day room with tables and armchairs   | 12 x 10      |
| `operating_room`   | Theatre with a table and lamp        | 12 x 10      |
| `morgue`           | Cold room with slab tables           | 8 x 7        |
| `courtyard`        | Open institutional courtyard         | 16 x 16      |
| `nurse_station`    | Nurses desk                          | 7 x 6        |

---

## 13. Conventions other modules rely on

- `GhostDef.evidence[0..2]` is the canonical identifying set; as sets they
  are unique per ghost. The board rules over the full evidence list, and
  Hantu, Onryo and Kormos are separated from The Mimic only by their tells
  (salt, candle, fingerprints); every other remaining id is an optional tell.
- `GhostDef.sound` ids follow `ghost_<id>_<idle|hunt|event>`. The real game
  only has 13 shared vocalisations (7 male, 6 female, Banshee and Dayan are
  female only) (S1), so the audio layer may map many ghost ids onto one voice.
- `GhostDef.abilities` only carries flags that are true; absent means false.
- `MapSpec.rooms[].connects` is a hint: the generator must still produce a
  single connected graph in which every room is reachable from the `foyer`.
- `MapSpec.activityRooms` lists the room archetypes the ghost prefers.
- `MapSpec.palette` colours are 0xRRGGBB.

---

## 14. The frame budget

There is one budget in the repository and it lives in
`src/render/perf/budget.ts`. The F3 overlay reads it, the adaptive governor
acts on it, and the performance inspector checks the build against it, so the
budget cannot drift away from the game without the inspector failing.

| What                                                         | The budget                                      |
| ------------------------------------------------------------ | ----------------------------------------------- |
| The frame rate the game aims for                             | 60 fps (16.7 ms)                                |
| The JavaScript a frame's own work may cost                   | 8 ms                                            |
| The draw calls a frame may submit                            | 200                                             |
| The triangles a frame may submit                             | 300,000                                         |
| The lights that may cast a shadow in a frame                 | 2                                               |
| The post-processing passes a frame may run                   | 5                                               |
| The lights the shader may carry                              | 9 at low, 12 at medium, 17 at high, 24 at ultra |
| The smallest fraction of the canvas the scene is rendered at | 0.4                                             |

The quality steps down when a frame costs more than 1.25 times the budget and
is given back below 1.05, so a machine sitting on the edge does not
oscillate. The resolution is scaled first, in steps of 0.15 of the canvas, and
it stops at 0.4 rather than going on taking the picture away.

The lights are budgeted separately, because a light in three.js costs the
whole frame: every visible light is evaluated for every pixel. The building's
own lights are culled to what the preset allows, and the torch, its spill and
the fill are always carried, so the allowance is 9 lights on the low preset,
12 on medium, 17 on high and 24 on ultra (`LIGHT_BUDGET` in the same file).
The F3 overlay prints the allowance the frame was measured against.

`tools/inspect-perf.ts` builds all eight maps and measures each one: the
objects, the meshes, the lights that are actually drawn (the rest are culled),
the shadow casters, the passes and the draw calls and triangles they come to.

The frame rate on a real GPU is the player's machine's number, not the
runner's: the runner renders in software at about a frame a second. What the
game can promise is the budget, the measurement and the overlay, which reports
the frame rate, the frame time, the draw calls and the triangle count of the
machine it is running on.

## 15. Unverified and deliberate deviations

Real game behaviour that the sources above do **not** support, and what Umbra
does instead:

1. **Roster size.** The brief said 22 ghosts and listed two names that do not
   exist in the real game (`Raksha`, `Gul`) while omitting real ones
   (`Spirit`, `Phantom`, `Poltergeist`, `Shade`, `Yurei`). The live game
   has **30** ghost types (S1, S24, S25) and Umbra implements all 30.
2. **Hantu stealing salt.** The real Salt page (S9) states that any ghost
   disturbs salt except the Wraith and an enraged Gallu; no ghost relocates
   salt piles. `stealsSalt` is set on the Hantu because the project brief asks
   for it, and it is flagged here as project-specific rather than real.
3. **Myling mimicking voices.** The wiki (S13) documents the Myling as very
   vocal and quiet while hunting; voice imitation is community lore.
   `mimicsVoice` is set on the Myling per the brief and is flagged the same way.
4. **Invisible to camera.** The brief attributes this to the Wraith. The real
   rule belongs to the **Phantom**, which disappears when photographed or filmed
   (S1, S21). The Phantom therefore carries the rule `vanishesWhenFilmed: 5` -
   five seconds out of the picture once it has been filmed - and the Wraith
   gets the real `teleports` flag (it teleports to a random player and never
   steps in salt). The roster carries no `invisibleToCamera` flag: the seven
   flags it has are listed in `GhostAbilities`.
5. **Demon flickering lights.** Light flicker is a generic ghost event in the
   real game (S1); the Demon is documented for incense, crucifix range and
   hunting at any sanity. `light` evidence is therefore on the Mare, the Jinn
   and the Raiju, the ghosts documented to manipulate lights or electronics.
6. **Deogen and crucifixes.** The real game has no crucifix-immune ghost;
   crucifixes stop a hunt from starting and never stop a hunt in progress, even
   for the Demon (S27). No ability flag models this. Umbra is not the real game
   here: a raised crucifix holds a hunting ghost off inside its radius and
   burns down near the ghost it holds off, so the rule is a radius and a burn
   rate rather than an ability flag.
7. **The Twins as two entities.** The wiki (S15) states they are modelled as a
   single ghost that mimics the other, so there is no decoy twin standing in
   salt or answering the Spirit Box. Umbra models one entity with the
   slow/fast alternation.
8. **Yokai draining sanity at range.** Not real; the Yokai is documented as
   hearing players only within a short radius during a hunt and hunting at 80%
   sanity while players talk (S1, S25).
9. **Extra evidence rows.** Fingerprints, footprints, flame, salt, light
   flicker, smudge burn and the voodoo doll are real game observations (S2,
   S9-S11), but the real game does not use them to identify ghosts. Umbra
   records them as optional tells, except where the Mimic's fake orb makes
   a tell load-bearing: Hantu (salt), Onryo (candle) and Kormos
   (fingerprints) are named by three-plus-tell.
10. **Batteries.** In the real game only the flashlight and the video camera
    run on batteries; the other tools are merely disrupted by ghost
    interference. Umbra keeps that split.
