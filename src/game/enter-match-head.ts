/**
 * The enter-match head, moved out of enterMatch() in main.ts.
 *
 * The host hands in a view of the state each step reads or writes (the phase
 * and entering guard, the physics-load kickoff, the level-build view, the
 * controller class, the toast sink, the floor plan and the player sinks), so
 * this module owns the entry guard, the overlapped physics load and level
 * build, the refusal path, the floor-plan projection, the inside spawn, the
 * player placement and the opening view aim, and needs nothing back from
 * main.ts.
 *
 * Order matters: the physics promise is created before buildLevel starts and
 * awaited after it, so the Rapier load overlaps level generation; a failed
 * physics load or a missing controller or level clears entering and toasts
 * the same refusal; the spawn point and placed player come before the opening
 * view aim, and the tail runs after the host has synced its shared state.
 */

import type { Phase, Vec3 } from '../core/types';
import type { PhysicsWorld } from '../physics/world';
import type { RenderSystem } from '../render/renderer';
import type { PlanLevel } from '../ui/map';
import type { InputManager } from './input';
import type { PlayerController } from './player/controller';
import { t } from './text';
import {
  buildLevel,
  faceIntoTheBuilding,
  insideSpawn,
  planLevel,
  type LevelBuildView,
  type LevelLike,
} from './level-build';

/** The floor plan sink the new building is projected onto. */
export interface EnterMatchHeadMap {
  setLevel(level: PlanLevel | null): void;
}

/** The host state and sinks the enter-match head reads or writes. */
export interface EnterMatchHeadView {
  /** The current game phase. */
  phase(): Phase;
  /** Whether a match entry is already running. */
  entering(): boolean;
  /** Set the entering guard once the level is ready or refused. */
  setEntering(entering: boolean): void;
  /** Start the first-use physics load. */
  ensurePhysics(): Promise<boolean>;
  /** The level-build state the building reads or writes. */
  levelBuild(): LevelBuildView;
  /** The controller class once its chunk has loaded. */
  playerControllerClass(): typeof PlayerController | null;
  /** Toast a message where the player can see it. */
  toast(message: string): void;
  /** The building currently standing. */
  level(): LevelLike | null | undefined;
  /** The floor plan the building is projected onto. */
  map(): EnterMatchHeadMap | null | undefined;
  /** Commit the inside spawn point to host state. */
  setSpawnPoint(point: Vec3): void;
  /** Commit the placed player to host state. */
  setPlayer(player: PlayerController): void;
  /** The physics world, when loaded. */
  physics(): PhysicsWorld | null | undefined;
  /** The renderer, when booted. */
  render(): RenderSystem | null | undefined;
  /** The input manager. */
  input(): InputManager;
  /** The controller chunk's player foot offset. */
  footOffset(): number;
}

/** What the level build phase of entry produced. */
export type EnterMatchHeadOutcome = 'ready' | 'already' | 'failed';

/**
 * Guard entry, overlap the physics load with the level build, and refuse a
 * failed load or missing class or building the same way as before.
 *
 * @param view the host state and sinks
 * @param mapId the map being entered
 * @param seed the shared seed the level is rebuilt from
 * @returns ready when the level is built, already when entry is in progress,
 *          failed when the match could not start
 */
export async function beginEnterMatchHead(
  view: EnterMatchHeadView,
  mapId: string,
  seed: number,
): Promise<EnterMatchHeadOutcome> {
  if (view.phase() === 'in_game' || view.entering()) return 'already';
  view.setEntering(true);
  // Start the physics loads now so the Rapier chunk fetch and world
  // creation overlap buildLevel's independent fronts (the level-data
  // import and generation, which need no physics). buildLevel awaits
  // the promise before it touches physics or the scene, and the check
  // below keeps the old failure outcome: no match, same toast.
  const physicsReady = view.ensurePhysics();
  const levelBuildView = view.levelBuild();
  await buildLevel(levelBuildView, mapId, seed, physicsReady);
  if (!(await physicsReady) || view.playerControllerClass() === null) {
    view.setEntering(false);
    view.toast(t('toast.levelGeneratorUnavailable'));
    return 'failed';
  }
  if (!view.level()) {
    view.setEntering(false);
    view.toast(t('toast.levelGeneratorUnavailable'));
    return 'failed';
  }
  return 'ready';
}

/**
 * Project the plan, spawn the investigator inside the new building, place
 * them with the controller chunk's foot offset and aim the opening view.
 *
 * @param view the host state and sinks
 */
export function spawnEnterMatchPlayer(view: EnterMatchHeadView): void {
  const PlayerCtor = view.playerControllerClass();
  const level = view.level();
  if (!PlayerCtor || !level) return;

  // The plan follows the level: the same rooms the generator placed.
  view.map()?.setLevel(planLevel(level));

  const levelBuildView = view.levelBuild();
  const spawn = insideSpawn(levelBuildView);
  view.setSpawnPoint(spawn);
  const player = new PlayerCtor(view.physics()!, view.render()!, view.input(), spawn);
  view.setPlayer(player);
  player.placeAt({
    x: spawn.x,
    y: spawn.y + view.footOffset(),
    z: spawn.z,
  });
  faceIntoTheBuilding(levelBuildView, spawn);
}
