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
- **Objective items** — the bone, urn and relic are found, carried, dropped, destroyed by the
  ghost and delivered to the van.
- An **audio director** runs the continuous layers (the EMF buzz climbing with the needle,
  the spirit box carrier, the heartbeat quickening with insanity, breathing, the sanity
  drone) and maps every world event to a sound, with the ghost's cues spatialised.
- **Every moment has a sound**: the objective picked up, the objective put down and the
  objective broken by the ghost are all heard, and so is every tool in the catalogue. The
  kinds the world can raise live in one list, so an event cannot be added to the game
  without a sound to go with it.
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

## What the repository guarantees

Each of these is measured by an inspector that runs in node, without a browser, and each
one is written down in the task contract as an acceptance criterion:

- The relay keeps the room exactly, and it is measured rather than assumed. A peer that joins
  another room leaves the first, a peer that joins the same room again is announced once and
  keeps its identity, a departure is announced once, and a peer that has stopped answering is
  dropped, so the roster never keeps an investigator nobody can reach. A frame whose declared
  length is beyond the megabyte the relay accepts is refused before any of it is buffered, and
  a frame of exactly that size is still served. `tools/inspect-relay.ts` proves all of it in
  node, over the wire, with a client that speaks the framing by hand.
- The contract's money travels once. The payout rides the match state and has no message of its
  own, so a machine is handed the award once; the wallet remembers the contracts it has paid and
  is the only authority on whether a night has been paid. The application used to keep a second
  list of paid contracts of its own, and that one was wrong: it collapsed every payout without
  a contract id onto a single key, so the first was paid and every night after it was dropped
  before the wallet ever saw it. Every machine now also keeps the payout it was handed, so a
  client's report says what the contract paid and what that investigator took, which it used to
  leave out entirely.
- The invite a player shares carries the room and the way the host is connected, so the friend
  who follows it lands in the same room. It used to carry only the room, which sent a guest
  looking on the other transport, where the host is not. A room whose host leaves before the
  night says so, rather than sitting there with no way to begin the contract and no reason why.
- Every objective the lobby offers can be finished. The kind of an objective and the way it is
  finished live in one table in `src/game/objectives/rules.ts`, so they cannot drift apart, and
  `tools/inspect-objectives.ts` plays every objective the lobby offers through it and puts the
  item of every carrying objective into a real building. The lobby used to offer two objectives
  that no rule could finish: 'hunt', whose label promised the ghost's spirit at the van and
  which was actually finished by a photograph, and 'escape', which put nothing in the building
  and could not be finished in any way. A player who picked one was in a contract that could
  never be won.
- The award is one number. The base award is written down once, in the config, and the rules
  layer reads it from there instead of keeping a copy of its own; the multipliers follow the
  objective's rule, so every objective that is finished the same way is paid the same. The relic
  used to pay less than the bone and the urn while all three are carried out of the building.
- The upgrade catalogue is one source of truth. The shop's catalogue and the stats the tools
  measure are compared by `catalogueMismatches()`, and `tools/inspect-tier.ts` asserts that they
  agree, so a tool cannot sell the player a number that changes nothing.
- The recorded sounds the event table asks for are published: the asset list carries 83
  recordings, and `tools/inspect-sounds.ts` checks every sound id the tables name against that
  list rather than against the generated manifest, which only exists after the CI asset pull.
  Every one of them resolves, and the ones that do not have a recording are covered by a
  procedural generator or a documented fallback.
- The world-event vocabulary is closed. The kinds the world can raise live in one list in
  `src/core/types.ts`, the type is derived from it, and a kind outside it does not compile.
  Three events the game raises — the objective picked up, the objective put down and the
  objective broken by the ghost — had been outside it and made no sound at all; they do now.

---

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
- A departing host ends the contract rather than migrating authority to another player. The
  reason it is not closed yet: a direct room cannot be handed over at all, because the host
  owns the room itself, so the handover would only be real on the relay — and the takeover
  has to rebuild the ghost, the bots and the outcome, not just move a flag. The room says
  so rather than sitting there with no way to begin the contract and no reason why.
- The frame rate on real GPU hardware has been measured once: 40 fps, 25 ms a frame, 21 draw
  calls and 55.7 thousand triangles, with the renderer at a 0.45 render scale on the low
  preset. It was taken on an earlier build, so it is the floor and not the ceiling — this one
  gives every room a lamp of its own. Every other number this repository has produced comes
  from software rendering on a hosted runner, which is not the game. The F3 overlay reports
  the same figures from inside the game.

---

## Architecture

| Layer     | Choice                                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rendering | Three.js 0.187 — ACES tone mapping, SSAO, bloom, a night environment, a grade pass that reacts to sanity                                                                                                |
| Physics   | Rapier 0.21 (WASM) — kinematic character controller, rigid-body throwables, colliders tagged with surface types                                                                                         |
| Textures  | ambientCG photogrammetry PBR — a plank floor and a puddle at the moment, so every other surface falls back to a flat colour and a hand-tuned roughness                                                  |
| Audio     | Web Audio engine — procedural synthesis (EMF, spirit box, heartbeat, breathing, drone) plus the recorded assets the manifest publishes, HRTF panning, per-emitter occlusion and a per-ghost voice reach |
| Netcode   | Trystero 0.27 over Nostr — host authority verified by the `roles` plugin, with a dependency-free WebSocket relay as fallback                                                                            |
| Levels    | BSP building generator — 39 furniture archetypes, 26 room layouts, cut door and window openings, stairs, 0.4 m nav grid with A* across floors                                                           |
| Cost      | The built scene draws in 35 calls and 56 thousand triangles, measured on the runner by the capture script. On real hardware the live build ran at 40 fps, 25 ms a frame, on the low preset              |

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
node tools/run-all-inspect.mjs                      # every inspector in the repository, in node
node tools/run-inspect.mjs tools/inspect-level.ts   # the level, the spawn and the sightlines, measured in node
node tools/run-inspect.mjs tools/inspect-payout.ts  # the split, the breakdown and the wallet
node tools/run-inspect.mjs tools/inspect-tier.ts    # the tier reaching the gear, the readings and the kit
node tools/run-inspect.mjs tools/inspect-ghosts.ts  # every ghost playing by its own description
node tools/run-inspect.mjs tools/inspect-events.ts  # every world event and every tool making a sound
node tools/run-inspect.mjs tools/inspect-relay.ts   # the relay's rooms, identities, frames and heartbeat
node tools/run-inspect.mjs tools/inspect-objectives.ts # every objective the lobby offers, played to the end
node tools/check-inspectors-bound.mjs               # every inspector on disk is bound to the contract
node tools/check-lines.mjs                          # the repository stores LF, and it says so
```

An inspector is a measurement that can fail: it prints what it measured and then says what is
broken, and it exits non-zero when something is. The runner bundles an inspector with Vite and
runs it in node, and the bundle carries no game assets with it — a normal build copies the
public directory, which on a build server is every downloaded texture, model and recording, and
an inspector has no use for them. When an inspector fails, the runner prints the reason as a
workflow annotation, so the check explains itself without a scroll through the log.

Every inspector on disk is bound to a validator in the contract, and `tools/check-inspectors-bound.mjs`
says so: an inspector that no validator runs is a test nobody runs, and it looks exactly like a
test that is being run.

### Heavy work belongs in CI

The development machine has no GPU. A browser there renders in software at roughly one frame
per second, so **no browser is ever run locally**. The asset pull (about 120 MB of textures,
HDRIs and audio), the production build, the browser suite and the screenshots all run on
GitHub runners.

The browser suite needs a Chromium of its own (`npx playwright install chromium`). Without one,
every spec fails the same way, at the launch, with `browserType.launch: Executable doesn't
exist` — that is a machine that cannot run a browser, not a game that is broken, and the two
are told apart by the message.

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

The gate needs the Gravitas runtime, and the runtime does not always land where the package
looks for it: pip writes the runtime assets under the interpreter's data directory, which on
a system interpreter is `/usr/local/share`, while the package looks under the prefix and
under the user directory. `tools/gravitas-runtime.mjs` searches every place the installer
might have used, and `tools/check-gravitas-runtime.mjs` says so on its own — a harness that
was never found is not a repository that is broken, and the gate used to report it as one.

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
