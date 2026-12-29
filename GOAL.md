# Goal

## Objective

Lead Umbra through repeated critique → fix → CI loops to a playable AAA level; with the owner's 2026-12-27 direction change, re-theme it as an Indian horror co-op investigation game (Sanatan/lore rooted, desi streamer-friendly tone) and evaluate replacing code-built 3D models with a TRELLIS.2 (`microsoft/trellis.2`) generation pipeline — escalating only for the final AAA review after the coordinator has seen everything and passed it as playable/AAA.

## Previous

Become the #1 browser horror game (Phasmophobia-like) at AAA quality on weak laptops (Intel HD 4000 baseline), $0 budget, green main always deployable. Rounds 1–9b (PRs #28–#40) delivered mechanics, grounding, vista, net-trust, dressing, perf, ghost readability. Direction change (2026-12-27) keeps the engine/loop and re-skins identity, roster, evidence, maps, and models.

## Definition of done

- Golden slice playable end-to-end (arrival → locate → investigate → hunt → identify/escape) on ONE tight Indian-themed map (e.g. Futi Kothi or Kuldhara), 5 ghosts, 6 core items, proven by a green CI run incl. Playwright contract evidence (`.gravitas/contracts/core-systems.json` gate PASS) — inferred, to be confirmed with owner.
- Every shipped 3D model passes the perf budget on all 8 current maps (≤200 draw calls, ≤265k tris worst-map, lights within `lightsAllowed`) with the model pipeline documented in `.jarvis/research/` (source, license, generation cost, decimation/LOD steps).
- Final AAA review: coordinator firsthand judgement of all 18 capture shots + live site at the new head, escalated to the owner only after passing.

## Constraints

- $0 spend: free/open-source only; no paid services, assets, or API keys. Browser runs on GitHub Actions only (dev machine has no GPU, ~1 fps software render).
- Baseline Intel HD 4000-class integrated graphics; main always green/deployable; squash merges only; Conventional Commits; LF endings.
- DeepSeek-only subagent lanes (`opencode/deepseek-v4.1-flash-free`); AMD routes banned. Coordinator owns sequencing/commits/pushes/CI triage.

## Plan

- Files/dirs: `src/game/level/props.ts` + `generator.ts` (model pipeline/loaders), `src/game/data/ghosts.ts` + silhouettes (roster re-theme), `src/game/text/**` (evidence/item rename via text layer), `tools/capture-shots.mjs` (vista/room staging), `index.html` (menu scrim, mood), `.jarvis/research/**` (TRELLIS + direction research).
- Approach: (1) research lanes — TRELLIS.2 fit/cost/license, design-brief fit against current systems, market/streaming fit; (2) decide keep/replace/hybrid for models with a measured one-prop pilot (triangles, draw calls, load time vs current procedural prop); (3) golden-slice re-theme on one map before scaling roster/maps.
- Acceptance check: `node tools/run-all-inspect.mjs` + `node tools/run-inspect.mjs tools/inspect-perf.ts` green locally; CI run green incl. shots judged firsthand; TRELLIS pilot numbers recorded in `.jarvis/research/trellis/` (`NOTES.md`, `sources.md`).
- Main risk: TRELLIS-generated meshes blow the HD4000 budget (tri count, no LOD/collision sockets, material seams) or cannot run under the $0/no-GPU constraint (generation needs a GPU somewhere — CI minutes are free-tier but finite).

## Current state

- 2026-12-29: main at `a054dfc` (PR #47, round 16) — post-merge run `52461639109` in flight; PR #48 (armY cleanup) open, run `52461917603` watched. PRs #41–#47 merged (ghost, menu, audio, a11y, dressing, 12-room framing, vista room-entry).
- Direction research complete, saved under `.jarvis/research/` (local): TRELLIS.2 = hybrid-for-X only (one-prop sofa pilot, hard gates); Indian pivot tempered to fictional folklore/flavour (no real-deity mockery, no roast-as-core).
- PR #47 (round 16 vista room-entry, r16) OPEN: run1 `52253295276` failed (Sprite raycast crash + boot pin), run2 superseded, run3 `52260437214` verify green but shots failed — diagnostics named a 0.6 m unnamed-Mesh hit (whole-scene cast hit the local investigator) + 14-dark miss (3.70 vs 3.49, foreign practicals at 2.6 m). Fixes `6af026c` (building-only casts; ring tie-break by foreign-practical distance) pushed; run `52293010737`: verify green, 07 search VERIFIED LIVE (foyer→kitchen, tested 418, meshHitRoom=far) but final proof stopped on a shut leaf behind open flag (2.4 m level:doorLeaves) and 14-dark missed again (3.88 vs 3.49). Fix `fb15504` (angle toggle) pushed; run `52302562696`: identical doorLeaves stop — instanced leaf mesh shared bounding sphere intersects open doorways (instanceId is bucket-local, cannot identify leaf). Fix `a66ce14`: final proof skips doorLeaves like verification (angle-wait + reach + far-room landing still gate); 12-room ring now needs hard >=4 m foreign-practical clearance (tie-break never engaged). STATE 129. Run `52360549331`: ALL jobs green + CLEAN, but coordinator judged 07 png firsthand — CLOSED red leaf centred in frame, not an open doorway. Merge VETOED on the picture. Fix `db15676`: final proof includes doorLeaves (instanced matrices update per swing frame, so raycast reads true pose), angle-wait >90% theta. STATE 130. Run `52367784596`: leaf-inclusive proof failed honestly at 2.4 m. Root cause: G.world.toggleDoor/doorAngle never existed (internal views, never published) — staging toggles silently skipped every run; angle-wait was single-shot ask(). Fix `4e84725`: open line doors via their own open setter (swingDoor), false-then-true; fake angle-wait deleted — subject() proof poll is the swing wait. STATE 131. Run `52422558484`: setter works (png shows leaf ajar at theta) but swung leaf still crosses that candidate's centre ray near hinge — verification excluded leaves. Fix `80d67d4`: search collects 16 passes; node stages each, swings line doors, polls leaf-inclusive proof (12 s each, max 8), first pass wins. STATE 132. Run `52431318330`: 8/8 staged attempts stopped on their own swung leaves (hinge-root geometry). Fix `4ffe3df`: analytic swung-leaf quad rejection in verification (leafMatrixAt math, 7 cm margin) — blocked candidates rejected in-page before staging. STATE 133. Run `52439888834`: attempt 1 PASSED staged (hobby->bedroom upstairs, swungCleared) — analytic rejection works — but png far room near-black at 18 m, and upstairs staging cascaded into 12-room (ground-nav assumption) + 14-dark (upstairs roomSpot). Fix `cbd2f07`: 12-room resets to van spawn when off ground floor; attempts order lit-far-room first then shorter gap, passes summary logged. STATE 134. Run `52447404431`: 07 attempt0 pass + 12 fixed; ONLY 14-dark marginal (3.70 vs 3.55, lit dipped 14.18). Correction: diag i=0.9 = graded (7.5x0.12). Real flaw: foreign filter XZ-only let upstairs fitting count as own. Fix `fecc60d`: storey-aware filter. STATE 135. 07 png judged: doorway open, far room dark at 16 m (practical culls) — accepted as honest room-entry picture, not claimed lit. Run `52456268275` in flight, watcher attached.
- armY follow-up cherry-picked onto `6daa2ba` in `..\umbra-r10` branch `feat/cto-critique-10-army` (commits `4f85760`, `ec3da76`); verified green locally (tsc/ghost/perf/lint/prettier; closest pair gallu vs obambo 0.061 m). Not pushed — push waits for PR #47 merge, then rebase + STATE round.

## Next 3 tasks

- [ ] Judge PR #47 run `52456268275`: if all jobs green + 07 png judged (open doorway, far room dark-but-entered — accepted contract picture) + 12 living room + 14 gates pass both bounds, squash-merge, verify post-merge main + live SHA. If 14 still marginal, next lever is TORCH_OFF_PRACTICAL_SCALE 0.12->0.09 (check inspector pins first) decided from dark diag.
- [ ] Rebase armY branch onto new main, add STATE round, verify, push as its own PR; judge + merge.
- [ ] Spec the golden slice + one-prop TRELLIS `sofa` pilot gates (environment decision pending: HF Space quota / CI / owner GPU — never local).

## Blocked on

- TRELLIS.2 pilot needs a generation environment decision (local no-GPU vs CI minutes vs owner machine) — one exact question once research lands.

## Handoff

- Next: PR #47 run `52260437214` verdict (watcher `sh_2bbd9962a001Lpnc460IcWJ3pL`, log `%TEMP%\opencode\run-52260437214-watch.log`). On green: download screenshots, judge 07 firsthand (`verified:true`, `raycasterOk:true`, `meshHitRoom` = far room, lit far-room interior in png), squash-merge (gh account `sarthakdev143` verified in same command), verify post-merge main + live deployment SHA. Then armY PR (branch ready in `..\umbra-r10`).
- Evidence: `STATE.md` rounds up to 126 (in r16 branch); shots at `%TEMP%\opencode\umbra-shots-*`; probe data `%TEMP%\opencode\umbra-probe\probe6-out.txt` (6945 rays / 31 clears).
- Open: TRELLIS pilot environment; golden-slice map choice (Futi Kothi vs Kuldhara); roster rename depth (text-layer only cheapest).
- Dirty files: main checkout untracked `GOAL.md`, `.opencode/`, `.jarvis/research/` — carry onto the armY successor branch STATE commit; never commit directly on main. Main checkout is behind origin; do not edit code there.
