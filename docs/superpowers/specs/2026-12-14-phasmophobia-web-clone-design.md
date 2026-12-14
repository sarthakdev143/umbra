# Phasmophobia Web Clone — Design Specification

**Status:** Approved for build (user delegated full autonomy on 2026-12-14)
**Stack:** TypeScript · Vite 8 · Three.js 0.187 · Rapier 0.21 (WASM) · Trystero 0.27 · Node WS relay
**Target:** Browser (desktop-first, WebGL2), 60fps at 1080p on integrated GPU at “Medium” quality.

---

## 1. Goals

1. A **complete, replayable Phasmophobia loop** in the browser: create/join a room, load into a
   map, investigate with equipment, deduce the ghost from evidence, complete the objective, and
   escape in the van — with loss states (death, failed objective, timeout) and restart.
2. **Multiplayer for friends over the web.** Room code + invite link, works from a static host
   with no game server to operate.
3. **Realism-first rendering and audio.** Photogrammetry-derived PBR surfaces, physically-plausible
   lighting and material response, real recorded sound, spatial audio, and rigid-body physics.

## 2. Non-goals and boundaries

- **No copyrighted assets are copied from the commercial game.** All audio, textures, and models are
  either (a) procedurally generated in-repo, or (b) downloaded from open-licensed sources
  (CC0 / CC-BY), recorded with attribution in public/assets/CREDITS.md.
- **Mechanics are replicated faithfully**; individual art assets are not.
- Not a commercial release: no accounts, no payments, no anti-cheat.

## 3. Architecture

```
┌──────────────────────── client (browser) ────────────────────────┐
│  UI layer (DOM overlay)      │  HUD, menus, journal, shop, chat   │
│  Input                       │  pointer-lock, keys, interact       │
│  ─────────────────────────────────────────────────────────────   │
│  Game layer (pure logic)     │  match, ghost AI, equipment,       │
│                              │  evidence, objectives, economy      │
│  Net layer                   │  Transport iface + host authority  │
│  ─────────────────────────────────────────────────────────────   │
│  Sim layer                   │  Rapier world, character ctrl,     │
│                              │  rigid-body props, raycasts        │
│  ─────────────────────────────────────────────────────────────   │
│  Render layer                │  Three.js scene, PMREM IBL, SSAO,  │
│                              │  bloom, film grain, vignette       │
│  Audio layer                 │  Web Audio buses, spatial panners, │
│                              │  procedural synthesis              │
└───────────────────────────────┬───────────────────────────────────┘
                                │ Transport
                ┌───────────────┴───────────────┐
                │                               │
      Trystero (direct WebRTC)        Node WS relay (server/)
      default: no server to run       fallback / dedicated mode
```

### 3.1 Layering rules (enforced by review)

- core/ depends on nothing. game/ depends on core/ only. net/, render/, audio/, ui/
  depend on core/ and on game/ interfaces — never on each other’s internals.
- **All cross-system communication goes through interfaces defined in this spec.** Agents work in
  parallel; they code against these interfaces, not against each other’s files.
- No module may import from another agent’s directory except the published interface file.

### 3.2 Module ownership map

| Directory                                                 | Owner                | Public interface           |
| --------------------------------------------------------- | -------------------- | -------------------------- |
| src/core/                                                 | CTO                  | types, events, rng, config |
| src/render/                                               | CTO                  | RenderSystem               |
| src/physics/                                              | CTO                  | PhysicsWorld               |
| src/game/player/                                          | CTO                  | PlayerController           |
| src/game/match.ts, economy.ts, objectives.ts, evidence.ts | CTO                  | MatchSystem                |
| src/net/                                                  | CTO                  | Transport, Authority       |
| src/bot/                                                  | CTO                  | BotController              |
| src/game/data/                                            | agent mechanics-data | literal data tables        |
| src/game/ghosts/                                          | agent ghost-ai       | GhostController            |
| src/game/level/                                           | agent level-gen      | LevelGenerator             |
| src/game/equipment/                                       | agent equipment      | EquipmentSystem            |
| src/audio/                                                | agent audio          | AudioEngine                |
| src/ui/                                                   | agent ui             | UIController               |
| tools/, public/assets/                                    | agent assets         | assets/manifest.json       |
| server/                                                   | CTO                  | WS relay                   |

## 4. Shared contracts

The authoritative definitions live in src/core/types.ts. Agents import from there.

### 4.1 Domain types

```ts
type Vec3 = { x: number; y: number; z: number };
type PlayerId = string;
type Phase = 'lobby' | 'loading' | 'in_game' | 'post_game';
type Difficulty = 'easy' | 'medium' | 'insane' | 'challenge';

interface PlayerInfo {
  id;
  name;
  color;
  isHost;
  isBot;
  ready;
}
interface PlayerState {
  id;
  pos: Vec3;
  yaw;
  pitch;
  crouch;
  sprint;
  sanity;
  stamina;
  flashlightOn;
  dead;
  carrying: ToolId | null;
}
```

- ToolId — string union defined in src/game/data/equipment.ts:
  flashlight | emf | spiritbox | thermometer | salt | uv | camera | dots | candle | crucifix | smudge | pills | book
- EvidenceId — emf5 | spiritbox | uv | dots | writing | freezing | fingerprints | ball | candle | salt | doll | footprints | light | smudge
- GhostId — literal union defined in src/game/data/ghosts.ts.
- core/types.ts uses string aliases for these to avoid circular imports; the data modules are
  the single source of truth and own the literal unions.

### 4.2 Transport interface (src/net/protocol.ts)

```ts
interface Transport {
  readonly selfId: string;
  readonly isHost: boolean;
  readonly peers: ReadonlyMap<string, PeerInfo>;
  send(target: string | 'all', msg: NetMessage): void;
  on(type: 'peer-join' | 'peer-leave' | 'message' | 'host-change' | 'voice', cb): void;
  close(): void;
}
type NetMessage =
  | { t: 'state'; phase; seed; mapId; difficulty; players: PlayerInfo[] }
  | {
      t: 'snap';
      tick;
      players: PlayerState[];
      ghost: GhostSnapshot | null;
      events: WorldEvent[];
    }
  | { t: 'input'; seq; mx; mz; yaw; pitch; sprint; crouch }
  | { t: 'act'; kind: ActKind; payload?: unknown }
  | { t: 'evidence'; id: EvidenceId; tool: ToolId; value: number | string }
  | { t: 'journal'; entries: JournalEntry[] }
  | { t: 'chat'; id; text }
  | { t: 'event'; kind: WorldEventKind; data?: unknown }
  | { t: 'ping'; ts }
  | { t: 'pong'; ts };
```

**Authority model:** the **host** runs MatchAuthority — it owns the ghost simulation, world events,
evidence journal, and objective state, and broadcasts snap at 15 Hz. Clients send input at
30 Hz and act messages; the host validates and applies them. Clients render interpolated snapshots
(100 ms interpolation buffer). Both transports (PP2P and WS relay) expose the same interface, so the
authority layer is transport-agnostic — the server relay is a dumb pipe, not a second game server.

### 4.3 Interface contracts handed to agents

- **RenderSystem** — init(canvas), scene, camera, setQuality(q), applyEnv(hdrUrl),
  render(dt), resize(), dispose(), setPostFx(params).
- **AudioEngine** — init(), resume(), playOneShot(id, opts), playSpatial(id, pos, opts),
  setListener(pos, quat), setBus(bus, gain), setAmbience(id, active), stopAll(), duck(intensity).
- **LevelGenerator** — generate(spec: MapSpec, seed: number): LevelData.
  LevelData carries rooms, walls (AABB colliders), props (mesh + collider + rigidbody flags),
  doors, navgrid (walkable cells + A* helper), light rig, and spawn points.
- **GhostController** — update(dt, ctx), state, setTarget(id), forceHunt(),
  evidenceSignals, onPlayerDeath.
- **EquipmentSystem** — use(tool, ctx): EvidenceReading | null, equip(id), inventory,
  tick(dt, ctx).
- **UIController** — setPhase(phase), updateHud(model), showJournal(entries),
  showShop(state), showResults(result), toast(msg), bindInput(input).

## 5. Core systems

### 5.1 Physics (Rapier 0.21, WASM)

- Static trimesh/box colliders for walls, floors, ceilings, stairs.
- **Kinematic character controller** for the player: capsule, slope limit 50°, autostep 0.4 m,
  snap-to-ground, crouch height change (1.7 m ↔ 1.05 m).
- Rigid bodies for throwables: balls, bottles, cans, plates — with restitution 0.35, friction 0.6,
  linear/angular damping; thrown with impulse from the player’s hand.
- Doors are kinematic bodies on a hinge (revolute joint) so they swing with inertia and can be
  blocked by a body — matching Phasmophobia’s door-shove behaviour.
- Lights flicker via a scripted intensity curve; the flashlight is a real spot light with a
  penumbra cone and a battery drain that dims the cone over time.
- Ghosts have no collider (they pass through walls) but their presence is simulated as a moving
  audio source + a cold-spot temperature field.

### 5.2 Rendering (realism-first)

- ACESFilmicToneMapping, SRGBColorSpace output, exposure ~1.0.
- **PMREM environment** from a Poly Haven moonlit HDRI supplies IBL; a low ambient hemisphere fill
  keeps interiors readable at night.
- One shadow-casting spot light per flashlight (2048 map, PCF soft), plus static point lights for
  lamps/TV glow with emissive materials.
- Post chain: RenderPass → SSAOPass → UnrealBloomPass → custom GradePass → OutputPass.
  GradePass does: film grain (animated), vignette, chromatic aberration that scales with
  _inverse sanity_, subtle barrel distortion at very low sanity, and a desaturating/warping
  “hallucination” mode.
- Texture pipeline: ambientCG/Poly Haven JPEG maps → sRGB for albedo, linear for normal/roughness/AO,
  anisotropy 8, mipmaps, SRGBColorSpace on color maps only.
- Materials use MeshStandardMaterial with per-texture normalScale, AO mapped into aoMap with uv2,
  and per-material roughness tuning for the “worn house” look.

### 5.3 Audio

Bus graph: master → {music, sfx, ambience, voice} with a compressor on master.

- **Spatial**: PannerNode (HRTF) per emitter; listener follows the camera each frame.
- **Occlusion**: raycast from listener to emitter; blocked → low-pass (900 Hz) + gain −6 dB.
- **Procedural synthesis** (Web Audio nodes, no samples) for the signature Phasmophobia sounds:
  EMF rising buzz, spirit box white-noise carrier with band-passed whisper fragments, heartbeat
  (two sine thumps with envelope), breathing (filtered noise), sanity drone (detuned saw pair),
  static burst, camera shutter, UV hum, DOTS projection shimmer, crucifix “burn” hiss.
- **Sampled** ambience from mixkit: wind, rain, thunder, distant creaks, house settling, glass,
  impacts, footsteps, screams, whispers.
- Footsteps are surface-aware (wood / carpet / tile / gravel / water) and randomised per step.

### 5.4 Ghost AI

Per-ghost finite state machine over: roam → stalk → hunt → retreat → event.
Shared behaviours: room-to-room navigation, LOS checks, hunting when a player’s sanity drops below
the ghost’s threshold, throwing objects at players, flicking lights, freezing a player in place,
and killing (damage → death → body on floor).

Per-ghost modifiers (from data): speed, aggression, hunt sanity threshold, ability flags
(hideFromSpiritBox, onlyMovesWhenUnobserved, stealsSalt, mimicsVoice, invisibleToCamera,
drainsSanity, onlyMovesInDark, killsFromCamera), and the evidence table that drives what each tool
reports.

### 5.5 Match lifecycle

lobby → loading → in_game → post_game.

- Load-in at the van; truck UI for equipment loadout, objective selection, difficulty, and the
  **evidence journal** (shared, written by the host).
- Objective types: identify the ghost, photograph the ghost, burn a smudge, escape with the
  objective item, hunt the ghost.
- Loss: all players dead, objective destroyed (bone/urn shattered), or the ghost kills the last
  player carrying the objective. Win: objective item delivered to the van.
- **Difficulty**: Easy / Medium / Insane scale ghost aggression, hunt rate, evidence rarity, and
  item durability. **Challenge** = permadeath (no respawn, full-ghost loadout) as in the original.
- **Economy**: money per contract based on objectives/ghost difficulty; a shop between contracts
  sells upgrades (flashlight battery, sound sensor, video camera battery, smudge count, insurance).

### 5.6 Multiplayer details

- Room code: 6-character code derived from the room seed; invite link ?room=CODE.
- Late join is allowed; the host sends a full state snapshot on join.
- **Voice chat** via Trystero media streams (WebRTC audio), push-to-talk on V.
- Disconnect handling: a dropped player’s avatar freezes and is marked dead after 10 s.
- Bots fill empty slots to 4 (solo play is fully supported).

## 6. Content scope

- **30 ghost types** with full evidence tables and distinct behaviours. The live game has 30, not the 22 this spec originally assumed; the roster, the evidence matrix and every ghost's behaviour were cross-checked against the wiki and two independent sources (see `docs/reference/mechanics.md`).
- **13 equipment tools** with authentic read-out behaviour (EMF 5 levels, spirit box responses,
  thermometer drop, UV fingerprints, DOTS silhouettes, salt dispersal, crucifix burn, smudge).
- **8 maps** with their real names and room inventories: 6 Tanglewood Drive, Grafton Farmhouse,
  Brownstone High School, Prison, Bleasdale Farmhouse, Maple Lodge Campsite, Sunny Meadows
  Mental Institution and Point Hope — procedurally assembled from room graphs with per-map props.
- **Challenge mode**, difficulty tiers, shop economy, journal, bots, voice chat.

## 7. Asset pipeline

- tools/fetch-assets.mjs downloads a curated manifest from ambientCG (PBR), Poly Haven (HDRIs,
  textures), and mixkit (SFX) into public/assets/, writes manifest.json, and is idempotent.
- tools/gen-textures.mjs procedurally generates any missing PBR set (value-noise height → normal,
  roughness variation) so the build never hard-fails on a missing asset.
- public/assets/CREDITS.md records every asset, its source URL, and its licence.

## 8. Testing and acceptance

1. tsc --noEmit clean; vite build clean.
2. npm run check runs data-table validation (every ghost has a complete evidence
   table; every tool maps to ≥1 evidence; every map recipe references existing props).
3. **Two independent browser clients** join the same room, move, and see each other.
4. A full contract is played to a win state and to a loss state.
5. Deployment to a public static URL; two external clients join from that URL.

## 9. Risks and mitigations

| Risk                                       | Mitigation                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| Asset host rate-limits / 403s              | Retry with backoff, cache to disk, procedural fallback generator            |
| Rapier WASM fails to load in some browsers | rapier3d-compat inlines the wasm as base64 — no separate fetch              |
| Trystero public relays unreliable          | WS relay fallback in the same build; auto-switch after 8 s with no peer     |
| Two transports = double the bugs           | One Transport interface; relay server is a ~120-line dumb pipe              |
| Scope explosion                            | Phased milestones; the core loop ships first and is playable before breadth |
