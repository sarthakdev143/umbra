# Handoff — Umbra (hyperreal multiplayer Phasmophobia clone)

**Repo:** https://github.com/sarthakdev143/umbra (public, branch = `main`)
**Local path:** `D:\Sarthak\Coding\My Codes\Vibe-coding\umbra\umbra-codebase`
**Spec:** `docs/superpowers/specs/2026-12-14-phasmophobia-web-clone-design.md`

---

## Status at handoff

| Area                                                                   | State                               |
| ---------------------------------------------------------------------- | ----------------------------------- |
| Design spec + shared contracts                                         | DONE                                |
| GitHub repo + CI pipeline (assets → build → e2e verify → Pages deploy) | DONE                                |
| WS relay fallback server (`server/index.mjs`)                          | DONE (dependency-free RFC6455 impl) |
| Asset pipeline (`tools/fetch-assets.mjs`, `tools/gen-textures.mjs`)    | IN PROGRESS by agent                |
| Render / physics / player / net / match systems                        | NOT STARTED — next                  |
| Game data tables (ghosts, equipment, evidence, maps)                   | NOT STARTED                         |
| Level generator, audio engine, UI                                      | NOT STARTED                         |

---

## Verified external facts (do not re-probe)

- **Trystero 0.27** on npm. API: `joinRoom({appId, password, maxUsers, use:[roles({selfAsAdmin:true})]}, roomId)`,
  `room.makeState/makeUserState/makeAction`, `room.addStream` / `onPeerStream` for voice,
  `room.onUserJoin/onUserLeave/onError`. `roles()` gives cryptographically verified host authority —
  exactly the host-authoritative model the spec needs, with zero server.
- **ambientCG** PBR zips work: `https://ambientcg.com/get?file=WoodFloor040_1K-JPG.zip` (5.9MB).
  Extract with `tar -xf`. API: `https://ambientcg.com/api/v2/full_json?type=Material&include=downloadData`.
- **Poly Haven**: `https://api.polyhaven.com/assets?t=hdris` (1003 HDRIs);
  direct 1k hdr at `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/<id>_1k.hdr`.
- **mixkit** direct mp3: `https://assets.mixkit.co/active_storage/sfx/<id>/<id>-preview.mp3` —
  requires browser User-Agent AND `Referer: https://mixkit.co/` or it 403s.
- **ambientCG 3D models are NOT downloadable** via its API (no downloadFolders) — furniture must be
  modelled procedurally with photogrammetry PBR textures. That is the decided approach.
- npm versions: three 0.187.0, @dimforge/rapier3d-compat 0.21.0, trystero 0.27.0, vite 8.4.2.

---

## Git workflow (trunk-based, as instructed)

- `main` is the trunk and is always deployable. It is the only branch ever checked out in the
  shared working tree — agents edit files in that tree, so no branch switch may happen under them.
- Work lands as **atomic conventional commits on local `main`**:
  `feat|fix|chore|docs|refactor|test|build|ci(scope): imperative summary`, one logical change per commit.
- Integration to GitHub is **branch-pointer + PR**, never a checkout:
  `git branch <short-branch>   # pointer only, no checkout` → `git push origin <short-branch>` →
  `gh pr create --base main --head <short-branch>` → CI green → squash-merge →
  `git fetch origin && git reset --soft origin/main` → delete the branch.
- Branches are short-lived (hours, not days) and deleted after merge.

---

## Hard constraints

- **Heavy work runs in GitHub Actions, not on the user's machine.** Local runs are limited to
  typecheck and light scripts. The full asset pull, texture processing, production build and the
  two-client Playwright verification all run in CI.
- Never `git checkout` another branch in the shared tree while agents are running.
- Never `git reset --hard` — it would destroy in-flight agent work.
- Assets must be recorded in `public/assets/CREDITS.md` with source URL and licence.

---

## Next actions, in order

1. Finish the core systems on `main`: `src/render/` (renderer + PMREM IBL + postfx),
   `src/physics/` (Rapier world + kinematic character controller + rigid-body props),
   `src/game/player/`, `src/net/` (Trystero transport + WS transport + authority),
   `src/game/match.ts`, `src/main.ts`, `index.html`.
2. Fill the data tables: `src/game/data/{ghosts,equipment,evidence,maps}.ts` + `tools/check-data.mjs`.
3. Spawn the remaining agents: ghost AI, equipment system, level generator, audio engine, UI/HUD.
4. Write `e2e/multiplayer.spec.ts` — two Playwright contexts join one room, assert both
   see 2 players, assert a move is observed by the other, assert host-leave behaviour.
5. Enable Pages + branch protection once CI is green:
   `gh api -X POST repos/sarthakdev143/umbra/pages -f build_type=workflow`.
6. Deploy and play a full contract with friends.
