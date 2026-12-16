# UMBRA — hyperreal multiplayer Phasmophobia clone

**Live:** https://sarthakdev143.github.io/umbra/
**Repo:** https://github.com/sarthakdev143/umbra

Play with friends: the host creates a room and shares the invite code or link; everyone
joins from the same URL. No game server is required — the netcode is WebRTC over public
Nostr relays, with a dependency-free WebSocket relay (`server/index.mjs`) as a fallback for
restrictive networks.

---

## What is playable right now

- Create or join a room (up to 4 investigators), pick one of **8 real locations**, pick an
  **objective**, pick a **difficulty**, load into a procedurally generated building.
- Walk, sprint, crouch, look, and carry a **torch** that dims as its battery drains. The battery
  is bought in the shop and the torch in your hand keeps the one you paid for.
- Investigate with **13 tools**: EMF reader, spirit box, thermometer, UV light, D.O.T.S.
  projector, salt, smudge sticks, crucifix, firelight, video camera, sanity pills and the
  ghost writing book.
- A **host-authoritative ghost** — one of **30** — roams, stalks, hunts, throws objects,
  flickers lights and kills. Every ghost has its own speed, aggression, hunt threshold and
  evidence table.
- Deduce the ghost from the **evidence board**. There are **14 evidence types**, every ghost can
  be named from the readings it leaves behind, and no two ghosts leave the same readings. The
  board never rules a ghost out with a reading that ghost could not have left: the evidence a
  ghost carries is the promise of what it shows.
- Earn money, spend it in the **truck shop** on tools and per-tool upgrades, then take the
  next contract at a higher difficulty.
- **The tools fight back**: a raised crucifix holds a hunting ghost off, a burning smudge
  blinds it and drives it out of the smoke, and a salt pile slows it over the floor it
  covers. Every one of those is worth more when it is upgraded.
- **The ghosts play differently**: each one has the rules its own description promises, so
  some hear a sprinting investigator from thirty metres, some know exactly where the
  player is, and some cannot hunt with a lit flame close by.
- **The ghost reads on screen**: it is a hooded dark shape with two cold eyes in the hollow
  of the hood, and it turns to face whoever is looking at it.
- **One investigator's tools reach the ghost**: a crucifix raised by any player holds the
  ghost off, and the salt another player poured out slows it and is scattered for
  everyone when the ghost walks over it.
- **AI investigators** fill empty slots so solo play works; **push-to-talk voice chat** runs
  over both transports.
- The **opening** puts the investigator in the room nearest the van, on the ground floor, on solid
  ground, looking down the longest sightline they can find: the game never opens on a wall.
- **Walls muffle sound**: the audio engine asks the physics world what stands between the
  listener and a sound, and the **Myling** is only heard within twelve metres, as its own
  description promises.
- Difficulty tiers plus **Challenge** (permadeath, full loadout, an enraged ghost).
- **One tier table.** The lobby, the ghost, the equipment and the payout all read the same
  profile (`src/game/rules/difficulty.ts`), so a tier cannot be one thing in the lobby and
  another in the game. A harder tier burns the consumables down faster, works the world over
  more often, bleeds the nerve faster and can make a reading lie - and the board knows a lie
  from a true reading, so a lie can never rule the ghost that is in the building out of the
  contract.
- **Challenge is real.** The medicine does nothing on it, the investigators who die stay dead,
  the ghost never rests, the team is handed the whole kit minus the sanity pills, and the
  night pays 2.1x the base award plus half of it again for a team that comes out whole.
- **The career record.** The wallet remembers the nights: how many contracts were taken, how
  many were survived, what each of them paid and which ghosts were named. It is written
  under `umbra.career` in `localStorage`, so it survives a reload.
- **Seven kinds of contract.** `identify`, `photo`, `smudge`, `bone`, `urn`, `relic` and
  `escape` are finished in seven different ways (`src/game/objectives/rules.ts`), and the pool
  the lobby offers from is checked against that table, so a contract that cannot be finished
  is never offered.
- **The room changes hands.** When the machine that owns the room leaves, the next peer takes
  the contract over and is told the ghost, the journal, the objective, the phase of the night
  and the seed and the map, so the night carries on instead of ending.
- **The crucifix burns down.** A raised crucifix holds a hunting ghost off inside its radius,
  and it burns at 3.5 s a second while the ghost stands inside it, so it cannot protect the
  investigator for the whole contract.
- **The relay keeps the room honest.** It pings every socket that has been quiet for 20 s and
  drops one that has not answered within 90 s, which is what makes the contract change hands
  instead of waiting for a laptop that has gone to sleep. When the send queue reaches
  256 kB the world stream is dropped rather than queued: a position that arrives late is not a
  position.
- **The words come from one place.** Every string the interface shows is a key in the text
  layer (`src/game/text/`), thirteen modules and 239 keys, and a key that is not in the table
  is a build error rather than a blank.
- **Objective items** — the bone, the urn, the relic and the house keys are found, carried,
  dropped and delivered to the van. The ghost can break the bone and the urn while they lie on
  the floor; it cannot break the relic or the keys, so on those two it can only stand in the
  way.
- An **audio director** runs the continuous layers (the EMF buzz climbing with the needle,
  the spirit box carrier, the heartbeat quickening with insanity, breathing, the sanity
  drone) and maps every world event to a sound, with the ghost's cues spatialised.
- The **ghost has a body**: a hooded dark figure with two cold eyes in the hollow of the hood
  and a cold rim of light, whose hem dissolves into the floor. It resolves when it is close, in
  the torch beam, or hunting. It walks with footsteps, so a ghost that is hunting is something
  the investigator hears before they see.
- The **building can be read**: the floor plan (M) is drawn from the level's own rooms,
  doorways and walkable floor, so it is the building rather than a picture of one. It follows
  the floor the investigator stands on and marks them, the truck, the team, the objective and
  the ghost while it can be seen.
- The **picture answers the fear**: the grain moves, the corners close in, the colours bleed
  apart and the image warps as the sanity goes. The hunt arriving and the investigator going
  down both flash the screen. The pass used to sit at its defaults for the whole session, so
  the grain was frozen and the sanity never reached the picture at all.
- The **board says what to look for**: the evidence board narrows the roster with every
  reading and names the readings that would rule the most ghosts out.
- **The nerve is the clock.** One rule moves every investigator: the torch shows you the room
  and the room takes something back, the dark takes more, and lamplight pays part of it back.
  The ghost hunts when the team breaks, and it has a patience of its own, so it comes even
  when the team is holding on.
- **Every room is lit**: a pendant, a sconce, a bulb or a lantern, chosen by the room, so the
  building reads without the torch and the torch is what lets you see the far corner.
- **The night is paid for.** The host works the award out from the ghost's own rating and from
  how many investigators were still standing, splits it between them and publishes the split.
  Every machine takes the share that belongs to it and only that share, and the report at the
  end of the night says where the money came from: the base award, the tier, the objective, the
  ghost's rating and the survivors.
- **The host owns the outcome.** The investigator who names the ghost, or carries the bone out
  of the building, tells the host; the host ends the contract and publishes the result, so
  every machine in the room reads the same outcome off the same state and the money is paid
  once, by one machine, for one night.
- **The tier reaches the game.** A harder contract burns the consumables down faster, lets the
  ghost work the world over more often and bleed the nerve faster, and can make a reading lie
  — and the board knows a misleading reading from a true one, so a lie can never rule the
  ghost that is in the building out of the contract. Challenge hands the team the whole kit.

---

## Where to get more assets

The furniture, the props and the textures in this build are made in code or pulled
from ambientCG and Poly Haven. Two registries hold more open models when the
room needs something this generator cannot draw: OpenSource3DAssets.com indexes
991+ CC0 models in the GLB format, and Poly Haven holds the textures.

## Known gaps

These are open, and each one is written down rather than glossed over:

- The ghost rules now cover every ghost whose description promises something the engine
  can act on: how they sense, how fast they hunt, what stops them, what the tools do to
  them and how far their voice carries. The rest of each description — the flavour and
  the numbers that only the original game has — is still text.
- The ghost's throws are heard and cost the investigator their nerve, and the object flies
  across the room and stays where it lands. The level keeps its throwables out of the
  merged furniture so they can be moved, which costs a handful of draw calls.
- The ghost's tells are the world's own events: the ball it pushes, the flame it puts
  out, the doll it grabs and the light it flickers are seen by the investigators who are
  watching, and the salt it walks over and the smoke it walks into are found on the floor
  afterwards. The D.O.T.S. projector used to make a reading up for the ghost — it reported
  whatever the ghost happened to be showing, so it put "EMF Level 5" on the board for the
  ghosts that cannot leave one — and it now shows the ghost's silhouette and nothing else.
- The ghost's visibility follows the rules its own description gives it - the Goryo's
  silhouette is only found through a camera, a ghost that has just been photographed drops out
  of the picture for a few seconds, and a hunting ghost is never hidden - but the fade itself
  is simpler than the live game's.
- The upgrade catalogue is written twice, once for the shop and once for the tools. The two are
  checked against each other now (`catalogueMismatches()`), and the inspector fails if they
  drift, so a tool whose upgrade is in one and not the other cannot be sold.
- The catalogue names 83 recorded sounds and the full pull publishes them, but the repository
  itself holds two of them, because the pull runs in CI. A missing file is a silent no-op, so
  the ghost announced its hunt, its footfall and the things it threw in silence until they
  were synthesised. The synthesised sounds are what a build without the assets plays.
- The frame rate on real GPU hardware has been measured once: 40 fps, 25 ms a frame, 21 draw
  calls and 55.7 thousand triangles, with the renderer at a 0.45 render scale on the low
  preset. It was taken on an earlier build, so it is the floor and not the ceiling — this one
  gives every room a lamp of its own. Every other number this repository has produced comes
  from software rendering on a hosted runner, which is not the game. The F3 overlay reports
  the same figures from inside the game.

---

## Architecture

| Layer     | Choice                                                                                                                                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rendering | Three.js 0.187 — ACES tone mapping, SSAO, bloom, a night environment, a grade pass that reacts to sanity                                                                                                                                 |
| Physics   | Rapier 0.21 (WASM) — kinematic character controller, rigid-body throwables, colliders tagged with surface types                                                                                                                          |
| Textures  | ambientCG and Poly Haven PBR — the catalogue names 16 sets and the pull publishes them; the repository itself holds a plank floor and a procedural puddle, so every other surface falls back to a flat colour and a hand-tuned roughness |
| Audio     | Web Audio engine — procedural synthesis (EMF, spirit box, heartbeat, breathing, drone) plus the recorded assets the manifest publishes, HRTF panning, per-emitter occlusion and a per-ghost voice reach                                  |
| Netcode   | Trystero 0.27 over Nostr — host authority verified by the `roles` plugin, with a dependency-free WebSocket relay as fallback                                                                                                             |
| Levels    | BSP building generator — 43 furniture archetypes, 61 room layouts, cut door and window openings, stairs, 0.4 m nav grid with A* across floors                                                                                            |
| Cost      | The built scene draws in 35 calls and 56 thousand triangles, measured on the runner by the capture script. On real hardware the live build ran at 40 fps, 25 ms a frame, on the low preset                                               |

---

## Repository map

- `src/core` — shared types, events, seeded RNG, tuning constants
- `src/render` — renderer, post-processing chain, night sky
- `src/physics` — Rapier world, character controller, occlusion tests
- `src/net` — transport abstraction, Trystero and relay transports, voice chat
- `src/game` — match state, session authority, equipment, deduction, data tables
- `src/game/level` — building generator
- `src/game/ghosts` — ghost behaviour
- `src/game/economy` — money, shop, upgrades
- `src/game/data` — the 30-ghost roster, the evidence matrix, equipment, the 8 maps
- `src/game/text` — the text layer: every word the game shows
- `src/game/rules` — the tier table, the challenge rules and the payout
- `src/game/audio-director` — the continuous layers and the world-event sounds
- `src/game/objectives` — the kinds of contract and the rules that finish them
- `src/game/props` — the props the game spawns, including the ones the ghost throws
- `src/game/level` — the building generator, the nav grid and the props
- `src/game/player` — the investigator and the ghost avatar
- `src/game/voice` — push-to-talk voice chat
- `src/audio` — audio engine
- `src/ui` — menus, HUD, shop, evidence board, floor plan
- `src/bot` — AI investigators
- `tools` — asset pipeline, data validator, git hooks, the contract gate
- `server` — the WebSocket relay
- `e2e` — the Playwright suites, run on Actions

---

## Working on it

```bash
npm install        # installs and wires the git hooks
npm run dev        # local dev server
npm run assets     # pull and process assets (CI does the full run)
npm run check      # validate the game data tables
npm run lint       # eslint and prettier
npm run build      # production build
npm run server     # the relay on :8787
npm run test:e2e   # the browser suite (needs the relay and preview running)
node tools/run-inspect.mjs tools/inspect-level.ts   # the level, the spawn and the sightlines, measured in node
node tools/run-inspect.mjs tools/inspect-payout.ts  # the split, the breakdown and the wallet
node tools/run-inspect.mjs tools/inspect-tier.ts    # the tier reaching the gear, the readings and the kit
node tools/run-inspect.mjs tools/inspect-ghosts.ts  # every ghost playing by its own description
node tools/run-inspect.mjs tools/inspect-net.ts         # the room, the ledger and the handover
node tools/run-inspect.mjs tools/inspect-bots.ts        # the AI investigators working the room
node tools/run-inspect.mjs tools/inspect-career.ts      # the career record and the money
node tools/run-inspect.mjs tools/inspect-objectives.ts  # the kinds of contract and their rules
node tools/run-inspect.mjs tools/inspect-audio-director.ts  # the continuous layers
node tools/run-inspect.mjs tools/inspect-sounds.ts      # every sound the game asks for
node tools/run-inspect.mjs tools/inspect-lights.ts      # the light rig of every map
```

### Heavy work belongs in CI

The development machine has no GPU. A browser there renders in software at roughly one frame
per second, so **no browser is ever run locally**. The asset pull (about 120 MB of textures,
HDRIs and audio), the production build, the browser suite and the screenshots all run on
GitHub runners.

### The completion gate

Work is declared as a task contract under `.gravitas/contracts/`. A contract lists its
acceptance criteria as verifiable outcomes and names the validators allowed to satisfy them.
The gate runs each validator through Gravitas' own validator runner, which binds the result
to the contract digest and to the worktree snapshot, and then checks the evidence ledger:

```bash
node tools/gravitas-gate.mjs .gravitas/contracts/core-systems.json
```

A criterion only counts when a validator assigned to it passed **after the last change to the
tree**. Self-review and prose are not evidence. The browser suite is one of those validators,
so a claim about the game playing correctly always rests on a real run on a hosted runner.
CI runs the gate in the `verify` job, and captures the screens in the `shots` job.

### Trunk-based development

`main` is the trunk: always green, always deployable, and protected — it requires a pull
request with the `assets`, `lint`, `build`, `verify` and `shots` checks passing, linear history,
no force pushes and no deletions. Work lands as small conventional commits on a short-lived
branch:

```bash
git checkout -b feat/whatever
# ... commit as you go, one logical change each ...
git push -u origin feat/whatever
gh pr create --fill
gh pr merge --rebase --delete-branch
git checkout main && git reset --hard origin/main
```

---

## Assets and licensing

No asset from the commercial game is used. Textures come from ambientCG and Poly Haven (CC0),
audio from mixkit under the Mixkit Sound Effects Free Licence, and every source URL is
recorded in `public/assets/CREDITS.md` and `docs/reference/assets.md`. Missing surfaces are
filled by a procedural PNG generator (`tools/gen-textures.mjs`).

The [Gravitas](https://github.com/udaysharmadev/Gravitas) skill is vendored under
`.agents/skills/gravitas` under the MIT licence; the runtime itself is installed from
upstream with `node tools/install-gravitas.mjs`.

---

## Reference

- `docs/superpowers/specs/2026-12-14-phasmophobia-web-clone-design.md` — the design contract
- `docs/reference/mechanics.md` — researched Phasmophobia mechanics, with sources
- `docs/reference/assets.md` — every asset, its origin and its licence
