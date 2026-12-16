# Umbra — working agreement

Umbra is a multiplayer paranormal-investigation game that runs in the browser.
Three.js renders it, Rapier moves it, Trystero connects it over WebRTC with a
WebSocket relay as the fallback. This file is the agreement every agent and
every contributor works under.

## The one rule

Report what actually happened, not what was intended. A claim is only made when
the evidence was observed in this session. If it was not checked, say so.

## The bar

Umbra is not finished because the code compiles. It is finished when the game plays the
way a studio made it: every system connected to every other one, every sound matched to the
thing that caused it, every mesh made for the room it stands in, and nothing left that is
broken, hidden or unwired.

The method is a loop of critique and repair:

1. Look at the game — the screenshots the runner captures and the live build. Read them the
   way a player would and write down what is wrong.
2. Name the defect and fix its root cause, not its symptom.
3. Prove it with evidence gathered in this session.
4. Go again.

## Never stop

Stopping is not permitted while work remains. The list of gaps is a work queue, not a report:
each one is closed, or turned into the next concrete piece of work, before the turn ends. A
gap that cannot be closed yet is written down with the reason, and the reason becomes the
next thing to work on.

Ask for what is needed — assets, models, tools, hardware — and keep working on everything that
does not depend on the answer.

## The compute policy

This project is developed on a machine with no GPU. A browser there renders in
software at roughly one frame per second, so **no browser ever runs on the
development machine**. Everything that needs a browser, a heavy asset pull or a
long build runs on GitHub Actions.

| Work | Where |
||:--|:--|
| Type check, lint, format | local, seconds |
| Production build | local, about a second |
| Playwright suite | GitHub Actions only |
| Asset fetch and processing | GitHub Actions only |
| Screenshots of the game | GitHub Actions only |

Local commands that are known to work:

```bash
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json
node node_modules/eslint/bin/eslint.js .
node node_modules/prettier/bin/prettier.cjs --write . && node node_modules/prettier/bin/prettier.cjs --check .
node node_modules/vite/bin/vite.js build
```

## The completion gate

Work is declared as a **task contract** under `.gravitas/contracts/`. A contract
lists acceptance criteria as verifiable outcomes and names the validators that
are allowed to satisfy them.

```bash
node tools/gravitas-gate.mjs .gravitas/contracts/core-systems.json
```

The gate creates a clean session, runs every required validator through
Gravitas' own validator runner, and then checks the evidence ledger. A
criterion only counts when a validator assigned to it passed **after the last
change to the tree** and the contract digest did not move underneath it. The
gate exits non-zero when it cannot prove that, and CI refuses to deploy.

The browser suite is one of those validators, so a claim about the game playing
correctly always rests on a real run on a hosted runner.

## Branches and commits

- `main` is trunk: always green, always deployable, never pushed to directly.
- Short-lived branch, pull request, green CI, rebase merge, delete the branch.
- Conventional Commits, one logical change per commit.
- `git status` is clean before any push.

## Assets

Every asset is open-licensed or procedurally generated, and its source is
recorded in `public/assets/CREDITS.md`. Nothing from the commercial game may be
copied.

## Layout

```
src/core                shared types, events, config, maths, seeded RNG
src/render              renderer, post-processing chain, night sky
src/physics             Rapier world, character controller, occlusion tests
src/net                 transports, protocol, the room ledger, voice chat
src/audio               the audio engine, synthesis, spatialisation, footsteps, ghost voices
src/game                session, match state, equipment, economy, objectives, ghosts, levels
src/game/text           the text layer: every word the game shows
src/game/rules          the tier table, the challenge rules, the payout
src/game/audio-director the continuous layers and the world-event sounds
src/game/objectives     the kinds of contract and the rules that finish them
src/game/props          the props the game spawns, including the ones the ghost throws
src/game/level          the building generator, the nav grid and the props
src/game/player         the investigator and the ghost avatar
src/game/voice          push-to-talk voice chat
src/ui                  screens and HUD
src/bot                 AI investigators
e2e                    Playwright suites, run on Actions
server                 the WebSocket relay
tools                  asset pipeline, CI helpers, inspectors, the contract gate
.gravitas              task contracts (committed) and session state (ignored)
```
