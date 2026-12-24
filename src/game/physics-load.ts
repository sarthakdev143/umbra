/**
 * The first-use physics load, moved out of main.ts.
 *
 * Rapier (via the physics world) and the player controller load lazily on
 * the first match: both host and client funnels pass through enterMatch,
 * so this runs once and later matches reuse the cached world and class.
 * A failed load latches nothing: the world and class stay unset and the
 * next start attempt retries.
 *
 * The host hands in its live physics world, controller class and foot
 * offset by view on each call, so this module owns the load order and the
 * retry-on-failure rule and needs nothing back from main.ts.
 */

import type { PhysicsWorld } from '../physics/world';
import type { PlayerController } from './player/controller';

/** The player controller class once its chunk has loaded. */
export type PlayerControllerClass = typeof PlayerController;

/** The host state the first-use physics load reads or writes. */
export interface PhysicsLoadView {
  /** The physics world, once built. */
  physics(): PhysicsWorld | null;
  /** Store the built physics world. */
  setPhysics(world: PhysicsWorld): void;
  /** The controller class, once its chunk has loaded. */
  playerControllerClass(): PlayerControllerClass | null;
  /** Store the loaded controller class and its foot offset. */
  setPlayerControllerClass(cls: PlayerControllerClass, footOffset: number): void;
}

/**
 * Load the physics world and controller class on first use.
 *
 * @param view the host state the load reads or writes
 * @returns true when physics and the controller class are ready
 */
export async function ensurePhysicsLoaded(view: PhysicsLoadView): Promise<boolean> {
  if (view.physics() && view.playerControllerClass()) return true;
  try {
    if (!view.physics()) {
      const { PhysicsWorld } = await import('../physics/world');
      view.setPhysics(await PhysicsWorld.create());
    }
    if (!view.playerControllerClass()) {
      const mod = await import('./player/controller');
      view.setPlayerControllerClass(mod.PlayerController, mod.PLAYER_FOOT_OFFSET);
    }
    return true;
  } catch (err) {
    console.warn('[main] physics unavailable, match not started', err);
    return false;
  }
}
