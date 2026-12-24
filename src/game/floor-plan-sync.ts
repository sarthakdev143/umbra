/**
 * The floor plan beat, moved out of frame().
 *
 * The host hands in a view of the state each read touches (the map surface,
 * the M toggle and its pointer lock, the local investigator, the player
 * snapshot, the ghost sighting inputs, the level, the objective and the
 * summary sink), so this module owns the last-seen ghost mark and the marker
 * assembly and needs nothing back from main.ts.
 *
 * The plan is drawn only while it is open, but sightings are remembered while
 * it is shut: the mark is where this investigator last saw the ghost, not
 * where the host can see it.
 */

import type { Vec3 } from '../core/types';
import {
  floorName,
  ghostSightingMarker,
  type GhostSighting,
  type MapMarker,
  type MapState,
} from '../ui/map';
import { t } from './text/index.js';

/** Where this investigator last saw the ghost, and when. */
let ghostSighting: GhostSighting | null = null;

/** How far away this investigator can still make the ghost out, in metres. */
const GHOST_SIGHTING_RANGE_M = 25;

/** The floor plan surface the beat draws on. */
export interface FloorPlanSurface {
  floorAt(y: number): number;
  draw(state: MapState): void;
}

/** The local investigator fields the plan marks. */
export interface FloorPlanPlayer {
  readonly position: Vec3;
  readonly yaw: number;
}

/** The ghost snapshot fields the sighting rule reads. */
export interface FloorPlanGhost {
  readonly visible?: boolean;
  readonly pos: Vec3;
}

/** The host snapshot position plus this machine's own line to it. */
export interface FloorPlanLocalGhost {
  /** The ghost snapshot's position. */
  readonly pos: Vec3;
  /** This investigator's eye position. */
  readonly eye: Vec3;
  /** This investigator's yaw; forward is (-sin yaw, -cos yaw) horizontally. */
  readonly yaw: number;
  /** How far the eye's line reaches before solid geometry. */
  readonly reach: number;
}

/** The objective fields the plan marks. */
export interface FloorPlanObjectives {
  readonly item: { readonly pos?: Vec3 | null } | null;
  readonly carrierId?: string | null;
}

/** The level slice the plan summaries and the van mark read. */
export interface FloorPlanLevel {
  readonly vanSpawn?: Vec3;
  readonly rooms: readonly { readonly floor?: number }[];
}

/** The host state and actions the floor plan beat reads or calls. */
export interface FloorPlanView {
  /** The floor plan surface, when the canvas exists. */
  map(): FloorPlanSurface | null | undefined;
  /** True on the frame M is pressed. */
  consumeMapPress(): boolean;
  /** True while a contract is being played. */
  inGame(): boolean;
  /** Whether the plan is open right now. */
  mapOpen(): boolean;
  setMapOpen(open: boolean): void;
  /** Give the pointer back to the plan. */
  releasePointer(): void;
  /** Take the pointer back for the game. */
  requestPointer(): void;
  /** Say that the plan is only available during a contract. */
  toastPlanDuringContract(): void;
  /** The local investigator, or null outside a match. */
  player(): FloorPlanPlayer | null | undefined;
  /** One fresh investigator snapshot per call. */
  collectPlayers(): readonly { readonly id: string; readonly pos: Vec3 }[];
  /** This machine's own player id. */
  selfId(): string;
  /** The ghost snapshot as this machine knows it. */
  ghostState(): FloorPlanGhost | null | undefined;
  /**
   * The snapshot ghost with this machine's own eye and line to it, or null
   * when no snapshot or investigator exists. The sighting is decided from
   * this alone, never from the snapshot's host-view visibility.
   */
  localGhost(): FloorPlanLocalGhost | null | undefined;
  /** The objective system, when the night has one. */
  objectives(): FloorPlanObjectives | null | undefined;
  /** The contract's objective kind, for the objective mark's label. */
  objectiveKind(): string;
  /** The building the plan follows. */
  level(): FloorPlanLevel | null | undefined;
  /** Wall-clock time in milliseconds. */
  now(): number;
  /** Write the plan's summary line. */
  setSummary(text: string): void;
}

/**
 * Toggle the plan on M, remember the ghost sighting and, while the plan is
 * open, draw it with the local investigator, the rest of the team, the last
 * seen ghost, the truck and the carried objective.
 */
export function updateFloorPlan(view: FloorPlanView): void {
  const map = view.map();
  if (!map) return;
  if (view.consumeMapPress()) {
    if (view.inGame()) {
      const open = !view.mapOpen();
      view.setMapOpen(open);
      // The plan is read with the mouse, so it takes the pointer back.
      if (open) view.releasePointer();
      else view.requestPointer();
    } else {
      view.toastPlanDuringContract();
    }
  }
  // Remember sightings even while the plan is shut: the mark is where
  // this investigator last saw the ghost, not where the host can see it.
  // The snapshot's own visibility is the HOST's view, so the sighting is
  // decided locally instead: the ghost is within sighting range, inside
  // the investigator's view cone, and the solid geometry between this
  // eye and it reaches the ghost itself.
  const local = view.localGhost();
  if (!local) {
    ghostSighting = null;
  } else {
    const dx = local.pos.x - local.eye.x;
    const dz = local.pos.z - local.eye.z;
    const dist = Math.hypot(dx, dz);
    const fx = -Math.sin(local.yaw);
    const fz = -Math.cos(local.yaw);
    const ahead = dist < 1e-4 || (fx * dx + fz * dz) / dist > 0.5;
    const clear =
      local.reach >=
      Math.hypot(
        local.pos.x - local.eye.x,
        local.pos.y - local.eye.y,
        local.pos.z - local.eye.z,
      ) -
        0.3;
    if (ahead && clear && dist <= GHOST_SIGHTING_RANGE_M) {
      ghostSighting = { pos: { ...local.pos }, at: view.now() };
    }
  }
  if (!view.mapOpen()) return;

  const markers: MapMarker[] = [];
  const player = view.player();
  if (player) {
    markers.push({ kind: 'player', pos: player.position, yaw: player.yaw });
  }
  // The rest of the team, so nobody gets left behind by accident.
  for (const state of view.collectPlayers()) {
    if (state.id === view.selfId()) continue;
    markers.push({ kind: 'ally', pos: state.pos });
  }
  // The ghost, where this investigator last saw it. The frozen mark is
  // this client's own sighting (see the local rule above), so it is safe
  // to draw; the recency window keeps it from going stale.
  const ghostMarker = ghostSightingMarker(ghostSighting, view.now());
  if (ghostMarker) markers.push(ghostMarker);
  // The truck.
  const van = view.level()?.vanSpawn;
  if (van) markers.push({ kind: 'van', pos: van });
  // The objective that was placed in the building, but only once the
  // investigator has it: the plan does not hand out where the bone is.
  const objectives = view.objectives();
  const item = objectives?.item;
  if (item?.pos && objectives?.carrierId === view.selfId()) {
    markers.push({ kind: 'objective', pos: item.pos, label: view.objectiveKind() });
  }

  const floor = player ? map.floorAt(player.position.y) : 0;
  map.draw({ floor, markers });

  const rooms = view.level()?.rooms.filter((r) => (r.floor ?? 0) === floor).length ?? 0;
  const floorLabel = floorName(floor);
  view.setSummary(
    rooms === 1
      ? t('map.summary.rooms.one', { floor: floorLabel })
      : t('map.summary.rooms', { floor: floorLabel, rooms }),
  );
}
