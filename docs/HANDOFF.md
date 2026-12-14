# UMBRA — hyperreal multiplayer Phasmophobia clone

**Live:** https://sarthakdev143.github.io/umbra/
**Repo:** https://github.com/sarthakdev143/umbra
**Play with friends:** the host creates a room and shares the invite code (or link); everyone
joins from the same URL. No game server is required — the netcode is WebRTC over public Nostr
relays. A relay fallback ((rel) => root + "\\" + relserver/index.mjs(rel) => root + "\\" + rel) covers restrictive networks.

---

## What is playable right now

- Create or join a room (up to 4 investigators), pick one of **8 real locations**, pick an
  **objective**, pick a **difficulty**, load into a procedurally generated building.
- Walk, sprint, crouch, look, and carry a **torch** that dims as its battery drains.
- Investigate with **13 tools**: EMF reader, spirit box, thermometer, UV light, D.O.T.S.
  projector, salt, smudge sticks, crucifix, firelight, video camera, sanity pills, ghost writing book.
- A **host-authoritative ghost** (one of 30) roams, stalks, hunts, throws objects, flickers lights
  and kills. Every ghost has its own speed, aggression, hunt threshold and documented abilities.
- Deduce the ghost from the **evidence board**, which narrows the roster as evidence lands.
- Earn money, spend it in the **truck shop** on tools and per-tool upgrades, then take the next
  contract at a higher difficulty.
- **AI investigators** fill empty slots so solo play works; **push-to-talk voice chat** is wired
  over both transports.
- Difficulty tiers plus **Challenge** (permadeath, full loadout, an enraged ghost).
- **Push-to-talk voice chat** over both transports, with a speaking indicator in the lobby.
- **Objective items** — the bone, urn and relic are found, carried, dropped, destroyed by the
  ghost, and delivered to the van.
- An **audio director** that runs the continuous layers (EMF buzz climbing with the needle,
  spirit box carrier, heartbeat quickening with insanity, breathing, sanity drone) and maps
  every world event to a sound, with the ghost's cues spatialised so it can be heard.
- The **ghost has a body**: a pale figure that only resolves when it is close, in the torch
  beam, or hunting.
- **AI investigators** that explore, investigate, use tools, flee the ghost and extract.
- The **truck shop** upgrades change how the tools behave, and the loadout is what you bought.

---

## Known gaps

- The 'ball', 'candle' and 'doll' tells are surfaced through the D.O.T.S. projector rather
  than as separate world events.
- The ghost's visibility is a simplified fade rather than the live game's full rules.
- A departing host ends the contract rather than migrating authority to another player.
- The kill and respawn loop has not been verified end to end on real hardware: headless
  rendering runs at under one frame per second, so it could not be triggered in a test.

---

## Architecture

| Layer     | Choice                                                                                                                                              |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rendering | Three.js 0.187 — ACES tone mapping, SSAO, bloom, PMREM image-based lighting from a night HDRI, a grade pass that reacts to sanity                   |
| Physics   | Rapier 0.21 (WASM) — kinematic character controller, rigid-body throwables, colliders tagged with surface types                                     |
| Textures  | ambientCG + Poly Haven photogrammetry PBR (16 sets: Colour/Normal/Roughness/AO/Displacement)                                                        |
| Audio     | Web Audio engine — procedural synthesis (EMF, spirit box, heartbeat, breathing, drone) plus 83 recorded SFX, HRTF panning and per-emitter occlusion |
| Netcode   | Trystero 0.27 over Nostr — host authority verified by the `roles` plugin, with a dependency-free WebSocket relay as fallback                        |
| Levels    | BSP building generator — 39 furniture archetypes, 26 room layouts, cut door/window openings, stairs, 0.4 m nav grid with A* across floors           |

---

## Repository map

- (rel) => root + "\\" + relsrc/core(rel) => root + "\\" + rel — shared types, events, seeded RNG, tuning constants
- (rel) => root + "\\" + relsrc/render(rel) => root + "\\" + rel — renderer, post-processing chain, night sky
- (rel) => root + "\\" + relsrc/physics(rel) => root + "\\" + rel — Rapier world, character controller, occlusion tests
- (rel) => root + "\\" + relsrc/net(rel) => root + "\\" + rel — transport abstraction, Trystero + relay transports, voice chat
- (rel) => root + "\\" + relsrc/game(rel) => root + "\\" + rel — match state, session authority, equipment, deduction, data tables
- (rel) => root + "\\" + relsrc/game/level(rel) => root + "\\" + rel — building generator
- (rel) => root + "\\" + relsrc/game/ghosts(rel) => root + "\\" + rel — ghost behaviour
- (rel) => root + "\\" + relsrc/game/economy(rel) => root + "\\" + rel — money, shop, upgrades
- (rel) => root + "\\" + relsrc/game/data(rel) => root + "\\" + rel — 30-ghost roster, evidence matrix, equipment, 8 maps
- (rel) => root + "\\" + relsrc/audio(rel) => root + "\\" + rel — audio engine
- (rel) => root + "\\" + relsrc/ui(rel) => root + "\\" + rel — menus, HUD, shop, evidence board
- (rel) => root + "\\" + relsrc/bot(rel) => root + "\\" + rel — AI investigators
- (rel) => root + "\\" + reltools(rel) => root + "\\" + rel — asset pipeline, data validator, git hooks
- (rel) => root + "\\" + relserver(rel) => root + "\\" + rel — WebSocket relay
- (rel) => root + "\\" + rele2e(rel) => root + "\\" + rel — two-client Playwright suite

---

## Working on it

```bash
npm install        # installs and wires the git hooks
npm run dev        # local dev server
npm run assets     # pull + process assets (CI does the full run)
npm run check      # validate the game data tables
npm run lint       # eslint + prettier
npm run build      # production build
npm run server     # relay on :8787 (only needed for restricted networks)
npm run test:e2e   # two-client multiplayer test (needs the relay + preview running)
```

### Trunk-based development

`main` is the trunk: always green, always deployable, and protected — it requires a pull request
with the `assets`, `lint`, `build` and `verify` checks passing, linear history, no force pushes and
no deletions. Work lands as small conventional commits on a short-lived branch:

```bash
git checkout -b feat/whatever
# ... commit as you go, one logical change each ...
git push -u origin feat/whatever
gh pr create --fill
# CI runs; merge with rebase to keep the atomic history:
gh pr merge --rebase --delete-branch
git checkout main && git reset --hard origin/main
```

### Heavy work belongs in CI

The asset pull (~120 MB of textures, HDRIs and audio), the production build and the multi-client
browser test all run on GitHub runners. Locally you only typecheck and script.

---

## Assets and licensing

No asset from the commercial game is used. Textures come from ambientCG and Poly Haven (CC0),
audio from mixkit under the Mixkit Sound Effects Free Licence, and every source URL is recorded
in `public/assets/CREDITS.md` and `docs/reference/assets.md`. Missing surfaces are filled by a
procedural PNG generator (`tools/gen-textures.mjs`).

---

## Reference

- (rel) => root + "\\" + reldocs/superpowers/specs/2026-12-14-phasmophobia-web-clone-design.md(rel) => root + "\\" + rel — the design contract
- (rel) => root + "\\" + reldocs/reference/mechanics.md(rel) => root + "\\" + rel — researched Phasmophobia mechanics with sources
- (rel) => root + "\\" + reldocs/reference/assets.md(rel) => root + "\\" + rel — every asset, its origin and its licence
