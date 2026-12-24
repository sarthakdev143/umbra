/**
 * The ghost senses, moved out of main.ts.
 *
 * The host hands in a view of the state each predicate reads (the building and
 * its rooms and lights, the ghost snapshot, the camera, the local player and
 * the voice channel), so this module owns the bell position, the torch-on-ghost
 * cone, the near-light check and the speaking-id set, and needs nothing back
 * from main.ts.
 */

import type { Vec3 } from '../core/types';

/** The building slice the bell and near-light senses read. */
export interface GhostSensesLevel {
  readonly vanSpawn?: Vec3 | null;
  readonly spawnPoints: readonly Vec3[];
  readonly rooms: readonly { readonly pos: Vec3 }[];
  readonly bounds: { readonly max: Vec3 };
  readonly lights?: readonly { readonly pos: Vec3; readonly intensity: number }[];
}

/** The ghost snapshot slice the senses read. */
export interface GhostSensesGhostFrame {
  readonly pos: Vec3;
}

/** The camera slice the torch cone reads. */
export interface GhostSensesCamera {
  readonly position: Vec3;
  readonly rotation: { readonly x: number; readonly y: number };
}

/** The local player slice the torch cone reads. */
export interface GhostSensesPlayer {
  readonly flashlightOn: boolean;
}

/** One voice peer the speaking set counts. */
export interface GhostSensesVoicePeer {
  readonly id: string;
  readonly talking: boolean;
}

/** The host state the ghost senses read. */
export interface GhostSensesView {
  /** The building the night is played in. */
  level(): GhostSensesLevel | null | undefined;
  /** The ghost snapshot the host published, when there is one. */
  ghostState(): GhostSensesGhostFrame | null | undefined;
  /** The camera the torch beam follows, when boot has built one. */
  camera(): GhostSensesCamera | null | undefined;
  /** The local investigator, when one exists. */
  player(): GhostSensesPlayer | null | undefined;
  /** Everyone on the voice channel. */
  voicePeers(): readonly GhostSensesVoicePeer[];
}

/**
 * Where the school bell is.
 *
 * The bell hangs over the school's door, at the top of the tower, and it is
 * rung from there: a player at the other end of the building hears it
 * faintly and a player in another building hears nothing at all.
 *
 * The room nearest the truck is the entrance hall - the investigators start
 * in it - and the top of the building is the tower.
 *
 * @returns where the bell is, or null when the building has no room for it
 */
export function bellPosition(view: GhostSensesView): Vec3 | null {
  const level = view.level();
  if (!level) return null;
  const van = level.vanSpawn ?? level.spawnPoints[0];
  if (!van) return null;
  let hall: { pos: Vec3 } | null = null;
  let nearest = Infinity;
  for (const room of level.rooms) {
    const distance = Math.hypot(room.pos.x - van.x, room.pos.z - van.z);
    if (distance < nearest) {
      nearest = distance;
      hall = room;
    }
  }
  if (!hall) return null;
  return { x: hall.pos.x, y: level.bounds.max.y, z: hall.pos.z };
}

/**
 * The investigators who are talking right now.
 *
 * The voice controller knows who is speaking; the ghost cannot hear it on its
 * own, so the set is handed to it.
 */
export function speakingIds(view: GhostSensesView): Set<string> {
  return new Set(
    view
      .voicePeers()
      .filter((p) => p.talking)
      .map((p) => p.id),
  );
}

/**
 * True when the player's torch is pointed at the ghost: the beam catches it.
 */
export function torchOnGhost(view: GhostSensesView): boolean {
  const p = view.player();
  const g = view.ghostState();
  if (!p || !g || !p.flashlightOn) return false;
  const cam = view.camera();
  if (!cam) return false;
  const dx = g.pos.x - cam.position.x;
  const dz = g.pos.z - cam.position.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.001) return true;
  const fx = -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x);
  const fz = -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x);
  const dot = (dx / len) * fx + (dz / len) * fz;
  // Roughly the width of the torch cone.
  return dot > 0.9 && len < 18;
}

/** True when a lit lamp or candle is close to the ghost. */
export function nearLightAtGhost(view: GhostSensesView): boolean {
  const g = view.ghostState();
  if (!g) return false;
  for (const light of view.level()?.lights ?? []) {
    if (light.intensity <= 0) continue;
    const d = Math.hypot(light.pos.x - g.pos.x, light.pos.z - g.pos.z);
    if (d < 4) return true;
  }
  return false;
}
