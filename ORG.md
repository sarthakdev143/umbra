# UMBRA — organisation

AAA bar (Phasmophobia is the reference). One director session, lane-lead
sub-agents underneath. Baseline: **7 active lanes** (owner directive,
2026-12-18). The director counts lanes from this roster + session
freshness, never from UI panes.

## Hierarchy

```
Owner
└── Director (main session)        — plans, sequences, reviews every diff,
                                     commits by explicit path, sole pusher
    ├── Code Reviewer              — adversarial diff audit (runs since 16:05 resume)
    ├── Gameplay Developer         — ghost AI / systems fixes
    ├── Tools & CI Developer       — pipeline, harness, capture-shots
    ├── QA Lead (test adversary)   — AC coverage, co-op CI check designs
    ├── Art Director               — atmosphere, lighting, materials, shots judgement
    ├── Game Designer              — roster/objectives/economy/tier balance
    ├── Performance Engineer       — bundle, draw calls, shader hitches
    └── Net/Co-op Investigator     — transport, relay, session, placement
```

## Operating rules (all lanes)

1. **One writer per file area.** Lanes get disjoint areas. Director is the
   only committer and only pusher; batch pushes between concluded CI runs.
2. **Round 1 is read-only audit/design.** Writer waves start only on a
   director brief naming files, the defect, and the pinning test/inspector.
   Sub-agents never commit, never push, never run a browser locally.
3. **Compute discipline:** 2-core dev laptop. Local = tsc/eslint/prettier/
   one focused inspector. Full suite, builds-for-proof, and all browser
   checks run on GitHub Actions (see AGENTS.md).
4. **Evidence:** a lane report without file:line or command output is
   treated as not done. Lane frozen >5 min with no progress → director
   interrupts and relaunch­es a replacement the same turn; count holds at 7+.
5. **Salvage-first briefs for writers:** `git diff` first; keep coherent
   hunks or revert — a quota wall must never lose landed work.
6. Tests-first for behaviour changes; mutation-check the key line; never
   weaken a test to force green. Spec/contract updated in the same commit.
7. When a lane reports done: director reviews, runs focused validators,
   commits the slice, then relaunches a replacement lane the same turn.

## Roster — wave 1 (2026-12-18, read-only audit/design)

| Lane                   | Agent type     | Area                                       | Deliverable                                      |
| ---------------------- | -------------- | ------------------------------------------ | ------------------------------------------------ |
| Code Reviewer          | reviewer       | whole dirty diff (pre-push)                | blockers ranked                                  |
| Gameplay Developer     | general        | `src/game/ghosts/`                         | 6 claimed engine defects verified + fix designs  |
| Tools & CI Developer   | general        | `tools/`, `.github/`, playwright config    | pipeline speed/flake audit                       |
| QA Lead                | test-adversary | `e2e/`, contract ACs                       | coverage gaps + co-op check designs              |
| Art Director           | general        | `src/game/level/`, `src/render/`, CI shots | atmosphere defects ranked w/ screenshot evidence |
| Game Designer          | general        | data/rules/economy/contracts               | balance & honesty audit                          |
| Performance Engineer   | investigator   | bundle, `src/render/perf/`, frame loop     | perf defects ranked                              |
| Net/Co-op Investigator | explore        | `src/net/`, session, `server/`             | landed-fix verification                          |

Writer wave 2 briefs follow director review of wave-1 findings, sequenced
against CI run 50278336228's verdict on VAL-005/VAL-006.
