/**
 * Level assembly, moved out of main.ts.
 *
 * The host hands in a view of the state each step reads or writes (the
 * renderer, physics world, generator and data tables, the current building
 * and menu preview, the player, and the light and ambience sinks), so this
 * module owns the level build order, the floor plan projection, the inside
 * spawn choice, the opening view aim and the exterior ground, and needs
 * nothing back from main.ts.
 */

import * as THREE from 'three';
import type { Group } from 'three';
import type { Vec3 } from '../core/types';
import { CONFIG } from '../core/config';
import { collectLevelLights, type LevelLight } from '../render/perf/index';
import type { PlanLevel } from '../ui/map';
import type { MaterialLibrary } from './level/materials';

/** One walkable navigation grid of the building. */
export interface NavLike {
  cell: number;
  origin: Vec3;
  width: number;
  depth: number;
  walkable: Uint8Array;
}

/** The building the level assembly reads and writes. */
export interface LevelLike {
  /** The seed the night was built from, when it was built from one. */
  seed?: number;
  /** The map the building was made from, when it was made from one. */
  mapId?: string;
  group: Group;
  /** The materials the group was built from; disposed with the building. */
  materials?: MaterialLibrary;
  bounds: { min: Vec3; max: Vec3 };
  colliders: { pos: Vec3; half: Vec3; rotY: number }[];
  nav: NavLike;
  /** The walkable navigation grid of every floor, ground floor first. */
  navFloors?: NavLike[];
  /** Stair flights joining the floors, for the floor plan. */
  stairs?: {
    fromFloor: number;
    toFloor: number;
    bottom: { x: number; z: number };
    top: { x: number; z: number };
  }[];
  spawnPoints: Vec3[];
  props: unknown[];
  lights: { pos: Vec3; color: number; intensity: number; distance: number }[];
  /**
   * The fitting in every room: the light the investigator stands under.
   *
   * The rules read a shorter list on purpose, so the nerve has to read both.
   */
  practicals?: {
    pos: Vec3;
    color: number;
    intensity: number;
    distance: number;
    flame?: boolean;
  }[];
  rooms: {
    pos: Vec3;
    type: string;
    name?: string;
    floor?: number;
    /** The room's footprint on the floor plane, for the floor plan. */
    rect?: { minX: number; maxX: number; minZ: number; maxZ: number };
    /** The height of the room's floor, for the floor plan. */
    baseY?: number;
  }[];
  doors: {
    id: string;
    pos: Vec3;
    rotY: number;
    width: number;
    height: number;
    open: boolean;
    theta?: number;
  }[];
  /** Where the truck is parked. */
  vanSpawn?: Vec3;
}

/** The renderer surface the level assembly drives. */
export interface LevelBuildRender {
  readonly scene: THREE.Scene;
  setFog(color: number, density: number): void;
  preloadScene(): Promise<void>;
}

/** The physics surface the level assembly drives. */
export interface LevelBuildPhysics {
  clearLevel(): void;
  addStaticBox(pos: Vec3, half: Vec3, rotY?: number): void;
  addOccluder(pos: Vec3, half: Vec3, rotY?: number): void;
  firstHitDistance(from: Vec3, to: Vec3): number;
}

/** The generator slice the level assembly reads. */
export interface LevelBuildGenerator {
  generateLevel(spec: unknown, seed: number): LevelLike;
  applyLevelAtmosphere?: (scene: unknown, level: never) => void;
}

/** The authoring table the level assembly reads the map recipe from. */
export interface LevelBuildData {
  MAP_SPECS: { id: string; spec?: unknown; recipe?: unknown }[];
}

/** The player fields the opening view aim writes. */
export interface LevelBuildPlayer {
  yaw: number;
  pitch: number;
}

/** The host state and sinks the level assembly reads or writes. */
export interface LevelBuildView {
  /** The renderer, when booted. */
  render(): LevelBuildRender | null | undefined;
  /** The physics world, when loaded. */
  physics(): LevelBuildPhysics | null | undefined;
  /** The level generator, when loaded. */
  levelGen(): LevelBuildGenerator | null | undefined;
  /** The data module, when loaded. */
  dataModule(): LevelBuildData | null | undefined;
  /** The building currently standing, replaced by the build. */
  level(): LevelLike | null | undefined;
  /** The menu preview building, removed when the night is built. */
  menuLevel(): { group: THREE.Group } | null | undefined;
  /** The ambience layers the map's recipe may replace. */
  ambienceLayers(): string[];
  /** The local player, when spawned. */
  player(): LevelBuildPlayer | null | undefined;
  /** Commit the new building to host state. */
  setLevel(level: LevelLike): void;
  /** Commit the new building's lights to host state. */
  setLevelLights(lights: LevelLight[]): void;
  /** Commit the map's authored ambience layers to host state. */
  setAmbienceLayers(layers: string[]): void;
}

/**
 * Build the night's building and put it in the scene.
 *
 * Data import and generation need no physics, so they run while the physics
 * load overlaps; the promise is awaited before any physics or scene mutation.
 *
 * @param view the host state and sinks
 * @param mapId the map the contract names
 * @param seed the contract's seed
 * @param physicsReady the overlapped physics load
 */
export async function buildLevel(
  view: LevelBuildView,
  mapId: string,
  seed: number,
  physicsReady: Promise<boolean>,
): Promise<void> {
  const levelGen = view.levelGen();
  if (!levelGen) return;
  const spec = {
    id: mapId,
    name: mapId,
    subtitle: '',
    buildingStyle: mapId === 'house' ? ('house' as const) : ('mansion' as const),
    rooms: [],
    floors: 2,
    lighting: {
      ambientIntensity: 0.22,
      ambientColor: 0x4d6b9c,
      moonIntensity: 0.4,
      flickerRate: 0.3,
    },
    propDensity: 0.8,
    ambience: ['amb_wind'],
    palette: { wall: 'plaster', floor: 'wood', ceiling: 'plaster', trim: 'wood' },
    activityRooms: [],
  };
  // Prefer the authored map recipe when the data module provides one.
  let resolved: unknown = spec;
  try {
    const data = (view.dataModule() ??
      (await import('./data/index.js'))) as unknown as {
      MAP_SPECS: { id: string; spec?: unknown; recipe?: unknown }[];
    };
    const match = data.MAP_SPECS.find((m) => m.id === mapId);
    // A MAP_SPECS entry IS a MapSpec; some tables wrap it in a `spec` field.
    const authored = match?.spec ?? match?.recipe ?? match;
    if (authored) {
      resolved = authored;
      const ambience = (authored as { ambience?: string[] }).ambience;
      if (ambience?.length) view.setAmbienceLayers(ambience);
    }
  } catch (e: unknown) {
    console.warn('[main] using fallback map spec', e);
  }

  // The night is played in the building the contract's seed names. The
  // menu's building is a preview of a place, not the night, so it is never
  // the building the investigators walk into.
  const level: LevelLike = levelGen.generateLevel(resolved, seed);
  // Physics is first needed now, before the previous contract's geometry
  // is cleared and this one's colliders are registered - everything
  // above ran without it, which is what let its load overlap. A failed
  // load aborts here, before any scene or physics mutation, exactly as
  // enterMatch's old pre-build check did.
  if (!(await physicsReady)) return;
  // The physics world is built once and reused, so the previous contract's
  // geometry has to go before this one's is measured against it. Left in
  // place, the old walls made every line of sight cross two walls and
  // blocked it, so the ghost could never see a player and every sound was
  // muffled.
  const physics = view.physics();
  physics?.clearLevel();
  const render = view.render();
  // The previous contract's building is still in the scene. It has to go
  // before this one's is added, or the two stand inside each other.
  const previous = view.level();
  if (previous?.group) {
    render?.scene.remove(previous.group);
  }
  previous?.materials?.dispose();
  // The menu's building is a preview of a place, not the night: it has to
  // leave the scene as well, or it stands in the same coordinates as the
  // building the night is played in.
  const menuLevel = view.menuLevel();
  if (menuLevel?.group) {
    render?.scene.remove(menuLevel.group);
  }
  // The menu key light is scene-level (not in the menu group), so it
  // survives the group removal above and would light the whole night
  // through walls (CI 51764741602 diag: menu:keylight i=900 at 27 m in
  // the torch-off kitchen). Every night passes through here, boot menu
  // included; restoreMenuScene's removal covers only the teardown path.
  const menuKey = render?.scene.getObjectByName('menu:keylight');
  if (menuKey) render?.scene.remove(menuKey);
  render?.scene.add(level.group);
  view.setLevel(level);
  // The building says which night it was, and it has to be this one.
  if (level.seed !== undefined && level.seed !== seed) {
    console.warn('[main] the building is not the night', level.seed, seed);
  }
  // Collect the room lights so distant ones can be culled.
  view.setLevelLights(collectLevelLights(level.group));
  // Shadow casters: the torch spotlight (furniture included, tight map)
  // and the moon (structure only). The moon needs the building shell to
  // occlude it, or moonlight washes every interior (shadowless moon at
  // torch-off scale 0.25 was the 14-dark-room residue, CI 51742211481).
  // Furniture stays stripped: it doubles the moon map cost for no gain.
  level.group.traverse((obj) => {
    const mesh = obj as {
      isMesh?: boolean;
      castShadow?: boolean;
      receiveShadow?: boolean;
      name?: string;
    };
    if (!mesh.isMesh) return;
    // level:wallAccent is deliberately NOT a caster (round-14): it is a
    // cosmetic skin over the retained level:wall box, which occludes.
    // Casting it too pushed shadow draws 6 -> 8 over the bound.
    const structure =
      mesh.name === 'level:wall' ||
      mesh.name === 'level:ceiling' ||
      mesh.name === 'level:doorLeaves';
    mesh.castShadow = structure;
  });
  // The moon's casters are the static shell (plus door leaves, whose
  // swings invalidate the map in doors.ts), so its 2048² map renders
  // ONCE per level/quality/door-move instead of every frame — and again
  // inside SSAO's second scene pass on high/ultra. Round-9 perf audit.
  const moon = render?.scene.getObjectByName('level:moon') as
    { shadow?: { autoUpdate?: boolean; needsUpdate?: boolean } } | null | undefined;
  if (moon?.shadow) {
    moon.shadow.autoUpdate = false;
    moon.shadow.needsUpdate = true;
  }
  for (const c of level.colliders) {
    physics?.addStaticBox(c.pos, c.half, c.rotY);
    physics?.addOccluder(c.pos, c.half, c.rotY);
  }
  render?.setFog(0x05060a, 0.035);
  levelGen.applyLevelAtmosphere?.(render!.scene, level as never);

  // The ground the house stands on, so the world does not end at a black void.
  addExteriorGround(view);

  // Behind the loading screen, before the match is revealed: compile the
  // building's shader programs now so the first revealed frames do not
  // hitch on them. Bounded and failure-proof inside preloadScene - a slow
  // or failed precompile never blocks the load.
  await render?.preloadScene();
}

/**
 * The level, as the floor plan draws it.
 *
 * The plan is drawn from the generator's own rooms and doorways, so it is
 * the building and not a picture of one.
 */
export function planLevel(level: LevelLike): PlanLevel {
  return {
    rooms: level.rooms.map((r) => ({
      type: r.type,
      name: r.name ?? r.type,
      floor: r.floor ?? 0,
      baseY: r.baseY ?? 0,
      rect: r.rect ?? {
        minX: r.pos.x - 1,
        maxX: r.pos.x + 1,
        minZ: r.pos.z - 1,
        maxZ: r.pos.z + 1,
      },
    })),
    doors: level.doors.map((d) => ({
      pos: d.pos,
      rotY: d.rotY,
      width: d.width,
      open: d.open,
    })),
    vanSpawn: level.vanSpawn ?? level.spawnPoints[0] ?? { x: 0, y: 0, z: 0 },
    stairs: level.stairs,
    navs: (level.navFloors ?? (level.nav ? [level.nav] : [])).map((nav) => ({
      cell: nav.cell,
      origin: nav.origin,
      width: nav.width,
      depth: nav.depth,
      walkable: nav.walkable,
    })),
  };
}

/**
 * Where the player actually starts.
 *
 * The van is parked outside the building, so the first spawn point sits beyond the
 * walls. The investigator starts in the room nearest the van instead - the entrance
 * hall - which is where a contract begins.
 */
export function insideSpawn(view: LevelBuildView): Vec3 {
  const level = view.level();
  const outside = level?.spawnPoints[0];
  if (!level || !outside) return { x: 0, y: 1, z: 0 };

  // The navigation grid knows which cells actually have a floor under them, so the
  // investigator starts on solid ground rather than dropping through a gap.
  const nav = level.nav;
  if (nav && nav.walkable && nav.width && nav.depth) {
    const cell = nav.cell;
    const toCell = (x: number, z: number): { cx: number; cz: number; d: number } => {
      const cx = Math.max(
        0,
        Math.min(nav.width - 1, Math.floor((x - nav.origin.x) / cell)),
      );
      const cz = Math.max(
        0,
        Math.min(nav.depth - 1, Math.floor((z - nav.origin.z) / cell)),
      );
      const wx = nav.origin.x + (cx + 0.5) * cell;
      const wz = nav.origin.z + (cz + 0.5) * cell;
      return { cx, cz, d: Math.hypot(wx - outside.x, wz - outside.z) };
    };

    // The middle of the room the investigator walks into is a better place to
    // start than the nearest walkable cell to the van, which is almost always
    // pressed against a wall.
    //
    // Only the ground floor counts. Every floor shares the same plan, so a
    // room upstairs has the same footprint as the room beneath it, and
    // starting there put the investigator inside the wall below.
    const rooms = (level.rooms ?? []).filter((room) => room.floor === 0);
    let roomBest: Vec3 | null = null;
    let roomBestD = Infinity;
    for (const room of rooms) {
      const d = Math.hypot(room.pos.x - outside.x, room.pos.z - outside.z);
      if (d >= roomBestD) continue;
      const c = toCell(room.pos.x, room.pos.z);
      if (!nav.walkable[c.cz * nav.width + c.cx]) continue;
      roomBestD = d;
      roomBest = { x: room.pos.x, y: nav.origin.y, z: room.pos.z };
    }
    if (roomBest) return roomBest;

    const radius = 14;
    const openRadius = 2;
    const start = toCell(outside.x, outside.z);
    let bestCx = -1;
    let bestCz = -1;
    let bestScore = -Infinity;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = start.cx + dx;
        const cz = start.cz + dz;
        if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) continue;
        if (!nav.walkable[cz * nav.width + cx]) continue;
        // How much open floor surrounds this cell.
        let open = 0;
        for (let oz = -openRadius; oz <= openRadius; oz++) {
          for (let ox = -openRadius; ox <= openRadius; ox++) {
            const nx = cx + ox;
            const nz = cz + oz;
            if (nx < 0 || nz < 0 || nx >= nav.width || nz >= nav.depth) continue;
            if (nav.walkable[nz * nav.width + nx]) open += 1;
          }
        }
        if (open < 9) continue;
        const wx = nav.origin.x + (cx + 0.5) * cell;
        const wz = nav.origin.z + (cz + 0.5) * cell;
        const d = Math.hypot(wx - outside.x, wz - outside.z);
        // Openness first, and then how close it is to the front door.
        const score = open * 100 - d;
        if (score > bestScore) {
          bestScore = score;
          bestCx = cx;
          bestCz = cz;
        }
      }
    }
    const chosen = bestCx >= 0 ? { cx: bestCx, cz: bestCz, d: 0 } : null;
    if (chosen) {
      return {
        x: nav.origin.x + (chosen.cx + 0.5) * cell,
        y: nav.origin.y,
        z: nav.origin.z + (chosen.cz + 0.5) * cell,
      };
    }
  }

  const rooms = (level.rooms ?? []).filter((room) => room.floor === 0);
  if (!rooms.length) return outside;
  let best: Vec3 = outside;
  let bestD = Infinity;
  for (const room of rooms) {
    const d = Math.hypot(room.pos.x - outside.x, room.pos.z - outside.z);
    if (d < bestD) {
      bestD = d;
      best = { x: room.pos.x, y: room.pos.y + 0.6, z: room.pos.z };
    }
  }
  return best;
}

/**
 * Point the investigator's initial view into the building rather than at the wall
 * behind the van.
 */
export function faceIntoTheBuilding(view: LevelBuildView, spawn: Vec3): void {
  const player = view.player();
  if (!player) return;

  // The first thing the investigator sees decides what they think of the game,
  // so the view is searched for rather than guessed at.
  //
  // The eye, not the feet: it is the view the player judges the game by. And
  // the search asks how far the eye can actually see, because the old test
  // reported every direction as clear and the investigator always opened on
  // the wall in front of them.
  const eye = {
    x: spawn.x,
    y: spawn.y + CONFIG.world.playerHeight + CONFIG.world.eyeOffset,
    z: spawn.z,
  };
  const physics = view.physics();
  const bounds = view.level()?.bounds;
  const centre = bounds
    ? {
        x: (bounds.min.x + bounds.max.x) / 2,
        z: (bounds.min.z + bounds.max.z) / 2,
      }
    : { x: spawn.x, z: spawn.z };
  const toCentreX = centre.x - eye.x;
  const toCentreZ = centre.z - eye.z;
  const toCentreLen = Math.hypot(toCentreX, toCentreZ) || 1;

  const REACH = 14;
  let bestYaw = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < 48; i += 1) {
    const yaw = (i / 48) * Math.PI * 2;
    // The camera looks down -Z at yaw 0, so forward = (-sin(yaw), 0, -cos(yaw)).
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    // How far the eye can see in this direction.
    let reach = 0;
    if (physics) {
      const probe = { x: eye.x + fx * REACH, y: eye.y, z: eye.z + fz * REACH };
      const hit = physics.firstHitDistance(eye, probe);
      reach = Number.isFinite(hit) ? hit : REACH;
    }
    // Depth first, then the pull towards the middle of the building, so two
    // directions with the same view are settled by the one that looks into
    // the house rather than out of a window. A direction that leaves the
    // building without hitting anything (through glass, say) loses to any
    // direction that lands inside it, however long the view out would be.
    const align = (fx * toCentreX + fz * toCentreZ) / toCentreLen;
    const inside = physics && Number.isFinite(reach) && reach < REACH ? 1000 : 0;
    const score = inside + reach + align * 2;
    if (score > bestScore) {
      bestScore = score;
      bestYaw = yaw;
    }
  }
  player.yaw = bestYaw;
  // A little downward tilt, so the floor of the room is in the first frame
  // instead of a strip of ceiling.
  player.pitch = -0.08;
}

/**
 * A large ground plane under the level. Without it the player sees nothing but the
 * building floating in the dark, and the exterior reads as a void.
 */
export function addExteriorGround(view: LevelBuildView): void {
  const scene = view.render()?.scene;
  const bounds = view.level()?.bounds;
  if (!scene || !bounds) return;
  // A second contract must not stack a second ground on the first.
  const previous = scene.getObjectByName('exterior:ground') as THREE.Mesh | undefined;
  if (previous) {
    scene.remove(previous);
    previous.geometry.dispose();
    const prevMat = previous.material as THREE.MeshStandardMaterial;
    prevMat.map?.dispose();
    prevMat.normalMap?.dispose();
    prevMat.roughnessMap?.dispose();
    prevMat.dispose();
  }
  const w = 160;
  const cx = (bounds.min.x + bounds.max.x) / 2;
  const cz = (bounds.min.z + bounds.max.z) / 2;
  const geo = new THREE.PlaneGeometry(w, w, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1b1d1a,
    roughness: 1,
    metalness: 0,
  });
  const ground = new THREE.Mesh(geo, mat);
  ground.position.set(cx, bounds.min.y - 0.02, cz);
  ground.receiveShadow = true;
  ground.name = 'exterior:ground';
  scene.add(ground);
  // The gravel set at the exterior slot's 8 m tile, loaded the same way
  // the material library loads its maps. The library material itself
  // cannot serve here (it expects vertex colours this plane has not got),
  // so the maps go on this plain material directly; any failure leaves
  // the plain ground exactly as it was.
  const gravelLoader = new THREE.TextureLoader();
  const loadGravel = (name: string, srgb: boolean) =>
    new Promise<THREE.Texture | null>((resolve) => {
      gravelLoader.load(
        'assets/textures/gravel/' + name,
        (t) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 8;
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.repeat.set(w / 8, w / 8);
          t.needsUpdate = true;
          resolve(t);
        },
        undefined,
        () => resolve(null),
      );
    });
  void Promise.all([
    loadGravel('Color.png', true),
    loadGravel('NormalGL.png', false),
    loadGravel('Roughness.png', false),
  ]).then(([color, normal, roughness]) => {
    if (!ground.parent) {
      color?.dispose();
      normal?.dispose();
      roughness?.dispose();
      return;
    }
    if (!color) {
      normal?.dispose();
      roughness?.dispose();
      return;
    }
    mat.map = color;
    mat.color.setHex(0x80857e);
    if (normal) {
      mat.normalMap = normal;
      mat.normalScale = new THREE.Vector2(0.15, 0.15);
    }
    if (roughness) {
      mat.roughnessMap = roughness;
      mat.roughness = 1;
    }
    mat.needsUpdate = true;
  });
  // Without a collider the player walks off the edge of the world.
  view
    .physics()
    ?.addStaticBox(
      { x: cx, y: bounds.min.y - 0.2, z: cz },
      { x: w / 2, y: 0.2, z: w / 2 },
    );
}
