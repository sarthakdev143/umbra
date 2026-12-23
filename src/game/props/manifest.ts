/**
 * The spawnable prop registry.
 *
 * The game layer never builds a prop itself: it asks this registry for one by
 * id and puts it into the scene. That keeps every prop's geometry, materials
 * and lighting inside this module, where the ghost's tells can rely on them.
 *
 * USING IT
 *
 *   import { PROP_FACTORIES } from './game/props/index.js';
 *
 *   const prop = PROP_FACTORIES['doll']?.();
 *   prop?.setPosition(event.pos);
 *   G.render?.scene.add(prop!.group);
 *
 * Every prop is independent: it owns its geometry and its materials, and
 * dispose() gives them back. Nothing is shared between two props, so the game
 * layer can spawn as many as it likes and throw them away one by one.
 */

import type * as THREE from 'three';
import { createBall } from './ball.js';
import { createCandle } from './candle.js';
import { createDoll } from './doll.js';

/**
 * A prop the game layer can put into the world at runtime.
 */
export interface SpawnableProp {
  /** The kind of prop, e.g. 'doll'. Matches the key in PROP_FACTORIES. */
  id: string;
  /** The visual. Add it to the scene with `scene.add(prop.group)`. */
  group: THREE.Group;
  /** Position in world space. */
  setPosition(p: { x: number; y: number; z: number }): void;
  /** 0..1 — how visible/alive the prop is (a candle going out fades it). */
  setPresence(v: number): void;
  dispose(): void;
}

/**
 * Every prop the game layer can spawn, by id.
 *
 *   doll    Voodoo Doll evidence — the doll the ghost manifests on 'ghostDoll'
 *   candle  Flame evidence — a burning candle the ghost can put out on 'ghostCandle'
 *   ball    Ghost Orb evidence — the ball the ghost pushes on 'ghostBall'
 */
export const PROP_FACTORIES: Record<string, () => SpawnableProp> = {
  doll: createDoll,
  candle: createCandle,
  ball: createBall,
};
