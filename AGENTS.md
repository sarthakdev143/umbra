# Umbra — working agreement

Umbra is a multiplayer paranormal-investigation game that runs in the browser.
Three.js renders it, Rapier moves it, Trystero connects it over WebRTC with a
WebSocket relay as the fallback. This file is the agreement every agent and
every contributor works under.

## The one rule

Report what actually happened, not what was intended. A claim is only made when
the evidence was observed in this session. If it was not checked, say so.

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
src/core        shared types, config, maths, RNG
src/render      Three.js scene, materials, lighting
src/physics     Rapier world and character controller
src/net         transports, protocol, room negotiation
src/game        session, match state, equipment, economy, objectives, ghosts
src/ui          screens and HUD
e2e             Playwright suites, run on Actions
tools           asset pipeline, CI helpers, the contract gate
.gravitas       task contracts (committed) and session state (ignored)
```
