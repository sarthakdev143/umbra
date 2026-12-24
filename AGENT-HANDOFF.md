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

## The current state (2026-12-25)

- `origin/main` = `d88d2e2` (PR #29 merged, Dec 23); PR #29's fixes were
  reconciled into the studio round (`85464f4`, STATE Rounds 99-101). The local
  `main` ref may still read `75b23e3` until fetched; `origin/main` is trunk truth.
- `feat/studio-round` = local HEAD `29c09ea`; the pushed PR #28 head is
  `870af4e` (local is one commit ahead). This is the working line: the studio
  round, CRITIQUE.md (Volumes 1-12), STATE.md through Round 104, and the fix
  wave. **PR #28** is open against main and **MERGEABLE**.
- **PR #29** is merged to main (`d88d2e2`) — no longer open.

## What CI says right now

Run `51669301127` on PR #28 head `870af4e` is **in flight at writing**
(verified with `gh run view` this session): assets, lint, build and shots PASS;
verify pending. The previous run `51589377033` on `46f4e54` had verify SUCCESS
and shots FAIL. Older run `51287735153` had VAL-005/006 passing with
VAL-042/044 red (pre-fix). **Do not push while a run is in flight**
(cancel-in-progress kills its browser legs). Check `STATE.md` head for the
verdict.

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

1. ~~Re-run CI on `feat/studio-round` with the wave~~ — historical: VAL-005/006
   green, VAL-042/044 red in run `51287735153` (pre-reconciliation).
2. ~~Reconcile PR #29 into the studio round~~ — done (`54dda17`); STATE Rounds
   99-101 record the merged contract and subsequent CI. The older 33-inspector
   / run `51335213211` note is historical.
3. Watch run `51669301127` on PR #28 head `870af4e` (verify pending at writing;
   assets/lint/build/shots pass). When all five required checks are green, land
   PR #28 on `main`; push only after the in-flight run concludes.
4. Then start the seven ship-blockers, in order, each proven by a CI screenshot
   you have actually looked at. Ship-blocker 5's HD 4000 datum is measured
   (STATE.md Round 104).
