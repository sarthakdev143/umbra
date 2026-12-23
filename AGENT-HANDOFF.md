# AGENT HANDOFF — Umbra (for the next agent, whoever you are)

Read first, in this order: this file, `AGENTS.md`, `STATE.md`, `CRITIQUE.md`,
`docs/HANDOFF.md`. Everything below is evidence-based; the truth is in the
CI logs and the screenshots, not in prose.

## The goal

Umbra is to become the #1 browser horror game: AAA quality, a masterpiece that
earns roughly $1,000/month, built for $0, running on Intel HD 4000-class
laptops. The reference bar is Phasmophobia. Nothing in this repository is
"done" because the code compiles; it is done when the game plays like a studio
made it, and a claim is only made when the evidence was observed.

## The current state (2026-12-23)

- `main` = `75b23e3` (Dec 16) — stale. All real work lives in the branch below.
- `feat/studio-round` = `1d5c886` + the just-committed fix wave. This is the
  working line: 303+ commits, the studio round, CRITIQUE.md (Volumes 1-12),
  STATE.md, and now the fixes for the failing gate. **PR #28** is open against
  main and is **blocked by failing CI**.
- `arena/4e1141ff-umbra` = the parallel fix branch by the arena agent. **PR #29**
  is open, all checks green, mergeable clean. It fixes real defects in the old
  main (world-event audio, relay membership, payout channels, objectives, the
  gate harness) that studio-round also needed. The two branches overlap in
  ~24 files and must be reconciled, not blind-merged.

## What CI says right now

## What CI says right now

Run `51287735153` (the wave): VAL-005 and VAL-006 now PASS — challenge medicine,
payout, camera shutter and tool selection all green. VAL-042 (multiplayer payout)
and VAL-044 (ghost-rules/deep) still red. The `main` (PR 29) reconciliation is
committed (`54dda17`) and CI run `51335213211` is queued on it — **do not push
while it is in flight** (cancel-in-progress kills its browser legs). PR 28 is
mergeable; it lands on main the moment the five required checks pass.

The wave: `wallet-storage.ts` (first-win payout), `frozenBy` state + capture-
shots game-time waits (the ghost now appears in shot 09), camera shutter dedupe
in the audio director, room-code normalisation, pause pointer-lock resume. With
the fixed seed, VAL-042's guest payout and VAL-044's deep 606/955 + ghost-rules
378 are the remaining unknowns — check their verdicts this run before claiming
anything.

## The single most important defect

`src/game/session.ts` seeded every session from `Date.now()`. Every capture
and every browser test therefore photographed or played a **different night**
each run: the shots job was a raffle, not a regression baseline, and the red
set was not stable between runs on identical source. **FIXED on feat/studio-round
(5f75475)**: a caller can now pin the night with `?seed=N` (any positive int),
and the e2e helpers and `tools/capture-shots.mjs` pass a fixed seed by default
(`UMBRA_SEED` env or `20251214`) so every CI run plays the same building. The
host still owns the seed and publishes it in the state; guests inherit it. This
is what makes a red verdict mean bug and a green one mean fixed.

## The standing critique

`CRITIQUE.md` is the work queue, 12 volumes + index, grounded in the CI runs,
screenshots, code census, the 44-validator contract, 52 e2e titles and the
1,917 inspector assertions. Volume 9 is the shortest statement of the gap:
there is no picture yet of a monster, a dark room, two humans, a held tool, a
van, or a room a player would recognise as a place. The seven ship-blockers,
in order:

1. Ghost visibly distinct per roster entry (one mesh today).
2. Torch-off that is actually dark.
3. Recorded audio shipped and played (81 recordings are downloaded and never
   played).
4. Payout that reaches the wallet (the e2e is red for a reason).
5. Two humans in one house, CI-proven through the real player path.
6. Rooms dressed beyond the bare beige boxes.
7. The results/vote moment replacing a 19-second bot-carried receipt.

## How to work

- No browser on the development machine (compute policy). Everything that needs
  a browser or a full suite runs on GitHub Actions. Local: `tsc --noEmit`,
  `eslint .`, `prettier --check .`, one inspector at a time
  (`node tools/run-inspect.mjs tools/inspect-<name>.ts`) or the set
  (`node tools/run-all-inspect.mjs`).
- Work on your own branch, one logical change per commit, conventional
  messages. Never commit to `main`. Re-read `git diff` before committing.
- The gate is `node tools/gravitas-gate.mjs .gravitas/contracts/core-systems.json`
  (50 ACs, 44 validators, all required). A claim about the game rests on a CI
  run, never on a unit test alone.
- `main` is protected: `assets`, `lint`, `build`, `verify`, `shots` must pass
  and the branch must be up to date.

## The immediate next moves

1. ~~Re-run CI on `feat/studio-round` with the wave~~ — done: VAL-005/006 green,
   VAL-042/044 still red (run `51287735153`, pre-reconciliation).
2. ~~Reconcile PR #29 into the studio round~~ — done (`54dda17`): studio keeps
   its architecture (session owner/handover, paidUnknown wallet guard,
   `BASE_REWARD` 240, objectives table, signed relay); PR 29's genuinely-new
   pieces folded in (world-event vocabulary + sound rules, relay membership,
   inspector runner/binding/LF/runtime checks, the merged contract's AC-051..054).
   All 33 inspectors pass locally; CI `51335213211` is queued on the tip.
3. Land PR #28 on `main` when run `51335213211` (or its successor) is green on
   all five required checks.
4. Then start the seven ship-blockers, in order, each proven by a CI screenshot
   you have actually looked at.
