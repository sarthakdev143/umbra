# Umbra mechanics reference

Authoritative game data for the Umbra Phasmophobia clone. Everything in
`src/game/data/` is derived from the sources listed here. Where the real game
could not be verified, the item is listed under
[Unverified and deliberate deviations](#unverified-and-deliberate-deviations).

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
(unique across the roster, as in the real game). Any further id is optional
"tell" evidence documented for that ghost; it never identifies a ghost on its
own.

| id            | Name        | Canonical evidence           | Tell evidence            | Hunt thr.                            | Speed m/s                             | Difficulty | Abilities                                                      |
| ------------- | ----------- | ---------------------------- | ------------------------ | ------------------------------------ | ------------------------------------- | ---------- | -------------------------------------------------------------- |
| `aswang`      | Aswang      | dots, freezing, writing      | -                        | 0.50                                 | 1.7 (max 2.53)                        | 4          | hideFromSpiritBox                                              |
| `banshee`     | Banshee     | dots, ball, uv               | -                        | 0.50                                 | 1.7                                   | 4          | hideFromSpiritBox, leavesFingerprints                          |
| `dayan`       | Dayan       | emf5, ball, spiritbox        | -                        | 0.65                                 | 2.25 (1.2 if the player stands still) | 3          | -                                                              |
| `deildegast`  | Deildegast  | dots, writing, emf5          | -                        | 0.50                                 | 3.0 down to 0.4 as props are moved    | 4          | hideFromSpiritBox                                              |
| `demon`       | Demon       | writing, uv, freezing        | smudge                   | 0.70                                 | 1.7                                   | 5          | hideFromSpiritBox, leavesFingerprints                          |
| `deogen`      | Deogen      | dots, writing, spiritbox     | -                        | 0.40                                 | 3.0 far, 0.4 up close                 | 5          | -                                                              |
| `gallu`       | Gallu       | emf5, uv, spiritbox          | salt                     | 0.60                                 | 1.7                                   | 3          | leavesFingerprints                                             |
| `goryo`       | Goryo       | dots, emf5, uv               | -                        | 0.50                                 | 1.7                                   | 3          | hideFromSpiritBox, onlyMovesWhenUnobserved, leavesFingerprints |
| `hantu`       | Hantu       | ball, uv, freezing           | salt                     | 0.50                                 | 1.7 (1.4-2.7 by temperature)          | 4          | hideFromSpiritBox, stealsSalt, leavesFingerprints              |
| `jinn`        | Jinn        | emf5, uv, freezing           | light                    | 0.50                                 | 2.5 when empowered                    | 4          | hideFromSpiritBox, drainsSanity, leavesFingerprints            |
| `kormos`      | Kormos      | ball, spiritbox, uv          | -                        | 0.50 (0.70 if players sprint nearby) | 1.7 (x1.3 while tracking by sound)    | 4          | leavesFingerprints                                             |
| `mare`        | Mare        | writing, ball, spiritbox     | light, footprints        | 0.60 (0.40 lit)                      | 1.7                                   | 4          | -                                                              |
| `moroi`       | Moroi       | writing, freezing, spiritbox | smudge                   | 0.50                                 | 1.7                                   | 4          | drainsSanity                                                   |
| `myling`      | Myling      | writing, emf5, uv            | -                        | 0.50                                 | 1.7                                   | 2          | hideFromSpiritBox, mimicsVoice, leavesFingerprints             |
| `obake`       | Obake       | emf5, ball, uv               | fingerprints, footprints | 0.50                                 | 1.7                                   | 2          | hideFromSpiritBox, leavesFingerprints                          |
| `obambo`      | Obambo      | writing, uv, dots            | -                        | 0.65 aggressive (0.10 calm)          | 1.445 calm / 1.955 aggressive         | 4          | hideFromSpiritBox, leavesFingerprints                          |
| `oni`         | Oni         | dots, emf5, freezing         | -                        | 0.50                                 | 1.7                                   | 4          | hideFromSpiritBox                                              |
| `onryo`       | Onryo       | ball, freezing, spiritbox    | candle                   | 0.60 (0.40 near a flame)             | 1.7                                   | 4          | cannotMoveInLight                                              |
| `phantom`     | Phantom     | dots, uv, spiritbox          | -                        | 0.50                                 | 1.7                                   | 3          | invisibleToCamera, leavesFingerprints                          |
| `poltergeist` | Poltergeist | writing, uv, spiritbox       | fingerprints, doll       | 0.50                                 | 1.7                                   | 3          | leavesFingerprints                                             |
| `raiju`       | Raiju       | dots, emf5, ball             | light                    | 0.65 near electronics                | 2.5 near electronics                  | 4          | hideFromSpiritBox                                              |
| `revenant`    | Revenant    | ball, freezing, writing      | -                        | 0.50                                 | 3.0 hunting, 1.0 blind                | 4          | hideFromSpiritBox                                              |
| `shade`       | Shade       | emf5, freezing, writing      | -                        | 0.35                                 | 1.7                                   | 1          | hideFromSpiritBox                                              |
| `spirit`      | Spirit      | emf5, writing, spiritbox     | smudge                   | 0.50                                 | 1.7                                   | 1          | -                                                              |
| `thaye`       | Thaye       | dots, writing, ball          | -                        | 0.75 down to 0.15 as it ages         | 2.75 down to 1.0 as it ages           | 4          | hideFromSpiritBox                                              |
| `the_mimic`   | The Mimic   | freezing, spiritbox, uv      | ball (fake orbs)         | 0.50                                 | 1.7                                   | 4          | leavesFingerprints                                             |
| `the_twins`   | The Twins   | emf5, spiritbox, freezing    | -                        | 0.50                                 | 1.7                                   | 3          | -                                                              |
| `wraith`      | Wraith      | dots, emf5, spiritbox        | -                        | 0.50                                 | 1.7                                   | 2          | teleports                                                      |
| `yokai`       | Yokai       | dots, ball, spiritbox        | -                        | 0.50 (0.80 while players talk)       | 1.7                                   | 4          | -                                                              |
| `yurei`       | Yurei       | dots, ball, freezing         | smudge                   | 0.50                                 | 1.7                                   | 3          | drainsSanity                                                   |

Notes on the behaviour parameters:

- **Speed** is the real game value (S7). The default 1.7 m/s is the real base
  speed; with line of sight a ghost accelerates by 0.05 x base per second up to
  1.65 x base (2.8 m/s), and sheds speed at 0.01 x base per second after it
  loses the player. Blood Moon adds 15%.
- **Hunt sanity threshold** is the average team sanity at or below which the
  ghost may start a hunt. 0.50 is the real default (S8); the per-ghost values
  are the real ones (S16, S25).
- **hideFromSpiritBox** is derived, not invented: the Spirit Box only answers
  if Spirit Box is one of the ghost's evidence types (S12), so every ghost
  whose canonical set lacks `spiritbox` never responds.
- **leavesFingerprints** is true only for the ghosts whose real evidence is
  Ultraviolet - a ghost with Ultraviolet evidence leaves prints on the doors it
  interacts with (S7, S9).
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

| id            | Real item          | Price | Max carry | Notes                                                                                         |
| ------------- | ------------------ | ----- | --------- | --------------------------------------------------------------------------------------------- |
| `flashlight`  | Flashlight         | $30   | 4         | Battery drains the beam. Droppable.                                                           |
| `emf`         | EMF Reader         | $45   | 2         | Reads levels 1-5; level 5 is evidence.                                                        |
| `spiritbox`   | Spirit Box         | $50   | 2         | Needs a dark room and the player within 5 m of the box (S12).                                 |
| `thermometer` | Thermometer        | $30   | 2         | 0 C / 32 F or lower is Freezing Temperatures.                                                 |
| `salt`        | Salt               | $15   | 3         | Two uses per container. Reveals footprints, slows ghosts, Tier III turns them around.         |
| `uv`          | UV Light           | $35   | 2         | Reveals fingerprints, handprints and footprints.                                              |
| `camera`      | Video Camera       | $50   | 4         | Live feed; shows Ghost Orbs and D.O.T.S. silhouettes. Photos of the voodoo doll pay $7 (S10). |
| `dots`        | D.O.T.S. Projector | $65   | 2         | Green laser grid; silhouettes of the ghost.                                                   |
| `candle`      | Firelight          | $15   | 4         | Placeable flame, 2 m range, 33% sanity-drain reduction; blocks the Onryo (S11, S18).          |
| `crucifix`    | Crucifix           | $30   | 2         | Prevents a hunt from starting inside its radius; never stops a hunt in progress (S27).        |
| `smudge`      | Incense            | $15   | 4         | Burns for 60 s, blinds a hunting ghost for 5 s (S11).                                         |
| `pills`       | Sanity Medication  | $20   | 4         | Restores 20-40% sanity depending on difficulty (S5).                                          |
| `book`        | Ghost Writing Book | $40   | 2         | Place it down and the ghost may write in it.                                                  |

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

---

## 6. Maps (8)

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

Real light limits by map size (S6): small 9, medium 8, large 7 lights at once;
exceeding it trips the fuse box. The Umbra room lists are scaled down to a
generator-sized graph but keep each map's real character.

`getMap(id)` accepts the map id ("grafton") or the building style
("mansion"), so lobby code can use either. Each style is unique, so the
aliases are unambiguous.

### Level module alignment

`src/game/level/props.ts` already ships 25 room archetypes. The mapping onto
this vocabulary is:

- **Reuse as is (14):** `foyer`, `hallway`, `living_room`, `dining_room`,
  `kitchen`, `bedroom`, `bathroom`, `study`, `library`, `garage`,
  `basement`, `classroom`, `cell`, `gym`.
- **Rename onto an existing archetype:**

  | Umbra type                                                                                                              | Level archetype |
  | ----------------------------------------------------------------------------------------------------------------------- | --------------- |
  | `utility_room`, `laundry_room`                                                                                          | `utility`       |
  | `work_room`                                                                                                             | `workshop`      |
  | `pantry`, `locker_room`, `chicken_coop`                                                                                 | `storage`       |
  | `attic`                                                                                                                 | `storage`       |
  | `science_lab`                                                                                                           | `classroom`     |
  | `principal_office`, `guard_office`, `warden_office`, `security_office`, `visitation_room`, `nurse_station`, `reception` | `office`        |
  | `cafeteria`                                                                                                             | `restaurant`    |
  | `cell_block`                                                                                                            | `hallway`       |
  | `infirmary`, `ward`, `dormitory`, `operating_room`                                                                      | `nursery`       |
  | `day_room`                                                                                                              | `lobby`         |
  | `barn`, `hayloft`, `stable`, `greenhouse`, `morgue`                                                                     | `warehouse`     |
  | `master_bedroom`                                                                                                        | `bedroom`       |
  | `hobby_room`                                                                                                            | `study`         |
  | `courtyard`, `yard`, `campsite`                                                                                         | `balcony`       |

- **Still to add (5):** `stairwell`, `campfire`, `cabin`, `tent`,
  `path`.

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

## 7. Conventions other modules rely on

- `GhostDef.evidence[0..2]` is the canonical identifying set; it is unique per
  ghost. The journal should match on the canonical set first and treat the
  remaining ids as optional tells.
- `GhostDef.sound` ids follow `ghost_<id>_<idle|hunt|event>`. The real game
  only has 13 shared vocalisations (7 male, 6 female, Banshee and Dayan are
  female only) (S1), so the audio layer may map many ghost ids onto one voice.
- `GhostDef.abilities` only carries flags that are true; absent means false.
- `MapSpec.rooms[].connects` is a hint: the generator must still produce a
  single connected graph in which every room is reachable from the `foyer`.
- `MapSpec.activityRooms` lists the room archetypes the ghost prefers.
- `MapSpec.palette` colours are 0xRRGGBB.

---

## 8. Unverified and deliberate deviations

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
   (S1, S21). `invisibleToCamera` is therefore set on the Phantom, and the
   Wraith gets the real `teleports` flag (it teleports to a random player and
   never steps in salt).
5. **Demon flickering lights.** Light flicker is a generic ghost event in the
   real game (S1); the Demon is documented for incense, crucifix range and
   hunting at any sanity. `light` evidence is therefore on the Mare, the Jinn
   and the Raiju, the ghosts documented to manipulate lights or electronics.
6. **Deogen and crucifixes.** The real game has no crucifix-immune ghost;
   crucifixes stop a hunt from starting and never stop a hunt in progress, even
   for the Demon (S27). No ability flag models this.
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
   records them as optional tells so every ghost still has exactly one unique
   canonical evidence set.
10. **Batteries.** In the real game only the flashlight and the video camera
    run on batteries; the other tools are merely disrupted by ghost
    interference. Umbra keeps that split.
