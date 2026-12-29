# Golden slice + TRELLIS sofa pilot — spec

Date: 2026-12-27/29. Base: main `5649bb1` (rounds 10–16 merged).
Inputs: `.jarvis/research/indian-horror-direction/NOTES.md`,
`.jarvis/research/indian-horror-market/NOTES.md`,
`.jarvis/research/trellis/NOTES.md`.

## Slice definition (v1 decisions, locked)

- **Map:** internal id `tanglewood` kept; display name renamed to the
  fictional Futi Kothi in data + text layers together. No new room
  archetypes in v1 — the generator's tuned house layout carries the
  slice. (Capture staging, vista, and dark-room gates are all tuned
  on this archetype; renaming another map first would re-open them.)
- **Five ghosts** (existing carriers, display renames, internal ids
  unchanged in v1): Dayan (`dayan`), Nishi (`banshee`),
  Chhalava (`the_mimic`), Jinn (`jinn`), Churel (`yurei`).
- **Six core tool presentations** renamed: EMF → Rudraksha Spandan,
  thermometer → Sheet Lahar, UV → Kumkum/Ash family, D.O.T.S. →
  Darpan Chhaya, spirit box → Akashvani, journal → Granth.
  Flashlight, salt, camera, crucifix, smudge, pills, book keep
  mechanics; display names only where the rename pass touches them.
- **Evidence scope: keep all 14 evidence IDs** (direction audit
  option 1). The journal shows 14 renamed cards. The slice never
  claims a six-evidence mode; "six core" is a loadout/presentation
  slice, not a taxonomy change. Trimming to six would be a broad
  cross-cutting change (ghosts, equipment, protocol, bots, UI,
  contracts, inspectors) and is out of v1.
- **Systems rename-only:** sanity → Manobal, hunt → Khatra,
  wallet/payout → Dakshina (including hardcoded `$` UI literals).
- **Explicitly deferred:** free-form voice/phrase recognition
  (Akashvani ships as keyed questions — a stand-in, labelled as
  such), hiding spots, cursed relics that force clues, roast/badges,
  streamer filtering beyond player-name handling, simultaneous
  ghost actors, corpse possession.
- **Tone guardrails (market lane):** fictional entities and folklore
  flavour only; no real-deity mockery, no ritual mockery, no
  roast-as-core-hook. Creator mode/recap is a later, separate slice.

## Rename mechanics (text-layer warning)

Player-visible names exist in BOTH data modules and
`src/game/text/*`. Every rename commit updates both sources in the
same commit and moves the inspector lore/mechanics pins with it.
Internal ids (`dayan`, `emf5`, `tanglewood`, …) do not change in v1.
Also fix the known hint mismatch found by the audit: Sheet Lahar
copy says 0 °C; the actual freezing threshold is 8.5 °C.

## Acceptance checks (runnable)

- `node tools/run-all-inspect.mjs` green; `node tools/gravitas-gate.mjs
.gravitas/contracts/core-systems.json` PASS in CI.
- CI run green incl. shots; coordinator judges firsthand: menu/lobby
  show the new names, 12-room still frames the furnished living room
  of the renamed map, 07 vista still `verified:true` +
  `swungCleared:true`, 14-dark gates pass.
- `inspect-perf` green on all 8 maps (rename pass changes no budgets).
- No old display name survives in any player-visible surface
  (grep the old strings over `src/game/text` + data display fields).

## Sequence

1. Rename pass in small Conventional Commits per surface
   (map display, five ghosts, six tools/evidence display, Dakshina
   currency literals, Sheet Lahar hint fix), pins moved in-commit.
2. CI loop → firsthand shot judgement → merge.
3. TRELLIS sofa pilot (below) runs in parallel-safe isolation; it
   merges only through its own gates. Nothing here needs the pilot
   to ship the rename slice.

## TRELLIS.2 one-prop `sofa` pilot (gated, $0)

Posture from the research lane: **hybrid-for-X**. Procedural
merged-bucket props stay the default. This pilot is the only
approved generation step; wholesale replacement is rejected
(100k-vertex floor vs 972-tri current sofa, +draw calls/texture
memory, no watertight/rig guarantees).

- **Where:** official HF Space (ZeroGPU) only. Never local (no GPU),
  never CI (no runner meets the 24 GB requirement, free tier).
- **Input:** our own procedural-sofa reference render (staged via
  capture tooling on CI), not a third-party image.
- **Post:** offline decimation + texture resize to ≤2 × 512².
- **Hard gates (all must pass or the pilot is dead):**
  - final mesh ≤ 2,500 tris (target ~2,200), one mesh/material;
  - ≤ 2 textures at 512² (≤ ~2.7 MiB VRAM with mipmaps);
  - GLB ≤ 1.0 MB (target ≤ 500 KB);
  - cold-load added latency ≤ 150 ms on a CI runner (measured);
  - no holes/see-through surfaces (visual judgement of renders);
  - floor contact + visual envelope preserved;
  - collision `half` unchanged vs procedural sofa;
  - `inspect-perf` still green on all maps; pilot adds ≤ 1 draw call;
  - all inspectors + CI green; procedural sofa remains the fallback.
- **Kill rule:** up to three seeds; if geometry/art or budgets fail,
  stop. TRELLIS stays an art-reference aid only.

## One open owner decision

Pilot generation route (both $0/free-tier): **(a)** owner runs the
HF Space in a browser and drops the GLB here, or **(b)** owner
provides an HF token as a GitHub secret so a CI workflow calls the
Space API (generation itself still happens on HF, never on CI
compute). No generation starts until this is decided.
