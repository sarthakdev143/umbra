/**
 * The enter-match middle, moved out of enterMatch() in main.ts.
 *
 * Between the objective item placement and the player spawn, a late joiner
 * receives the host-published props, flights and door states and applies them
 * to the freshly built level group. The host hands in a view of the live state
 * each read goes through, so this module needs nothing back from main.ts.
 *
 * Order matters: landed props are seeded before they are applied, flights are
 * resumed after, and doors are snapped after props; unknown prop or door ids
 * are skipped. The host calls this once per entry, between placing the
 * objective item and spawning the player, so a later state sync cannot fight
 * the local props or doors.
 */

import type { Object3D } from 'three';
import type { DoorDef } from './data/schema';
import { snapDoor } from './level/doors.js';
import type { FlightSnapshot, LandedTransform, ThrownProps } from './props/thrown.js';

/** The building slice whose doors are snapped to the published states. */
export interface EnterMatchMiddleLevel {
  readonly doors: DoorDef[];
}

/** The host state and sinks the enter-match middle reads. */
export interface EnterMatchMiddleView {
  /** The throwable-prop system, when the level built one. */
  thrown(): ThrownProps | null | undefined;
  /** The host-published landed prop transforms, when synced. */
  landedProps(): Record<string, LandedTransform> | null | undefined;
  /** The host-published flights in the air, when synced. */
  flights(): readonly FlightSnapshot[] | null | undefined;
  /** The scene the props resolve and move in. */
  scene(): Object3D | null | undefined;
  /** The building standing, whose doors are snapped. */
  level(): EnterMatchMiddleLevel | null | undefined;
  /** The host-published door states, when synced. */
  doors(): readonly { id: string; open: boolean }[] | null | undefined;
}

/**
 * Apply the published late-join prop fidelity: seed landed props, apply them
 * to the scene, resume flights in the air, then snap each published door to
 * its host-recorded state.
 *
 * @param view the host state and sinks
 */
export function runEnterMatchMiddle(view: EnterMatchMiddleView): void {
  const thrown = view.thrown();
  const scene = view.scene();
  const props = view.landedProps();
  // Late-join prop fidelity (wave 66), applied ONCE here: enterMatch
  // runs once per match entry (phase/entering guard above), so seeding
  // landed props and resuming flights cannot fight live local flights
  // on later state syncs. The level group is already in the scene, so
  // prop objects resolve by name. A fresh host build carries no
  // published props in its own match yet, so this is a no-op there.
  if (thrown && props) {
    thrown.seedLanded(props);
    if (scene) thrown.applyLanded(scene);
  }
  const flights = view.flights();
  if (thrown && flights && scene) {
    for (const snap of flights) {
      thrown.restoreFlight(scene, snap);
    }
  }
  // Door states (wave 69), same once-only apply: swing each published
  // door to its host-recorded state; unknown ids are skipped.
  const doors = view.doors();
  const level = view.level();
  if (doors && level) {
    for (const snap of doors) {
      const door = level.doors.find((d) => d.id === snap.id);
      if (door) snapDoor(door, snap.open);
    }
  }
}
