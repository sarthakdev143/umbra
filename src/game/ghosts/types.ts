/**
 * Ghost AI contract. Implemented by src/game/ghosts/index.ts.
 */

import type {
  GhostId,
  GhostSnapshot,
  PlayerId,
  PlayerState,
  Vec3,
  WorldEvent,
} from '../../core/types';
import type { GhostDef } from '../data/schema';
import type { LevelData } from '../level/types';

export interface GhostContext {
  players: PlayerState[];
  level: LevelData;
  dt: number;
  time: number;
  /** A* path finder supplied by the level module. */
  findPath: (from: Vec3, to: Vec3) => Vec3[] | null;
  /** Emit a world event so clients can play the matching sound/effect. */
  emit: (event: WorldEvent) => void;
  /** Deterministic random in [0,1). */
  random: () => number;
  /** True when the player holds a crucifix that protects this position. */
  protectedAt?: (pos: Vec3) => boolean;
  /** The reach of the raised crucifix, in metres. */
  protectedRadius?: number;
  /** Salt piles currently on the floor; a ghost may find and scatter them. */
  saltPiles?: readonly { pos: Vec3; radius: number; remote?: boolean }[];
  /**
   * The crucifixes raised by the investigators, wherever they are standing.
   * The ghost is held off by any of them, not only by the one it can see.
   */
  protectedSpots?: readonly { pos: Vec3; radius: number }[];
  /** Mark a salt pile as scattered. */
  scatterSalt?: (pos: Vec3) => void;
  /**
   * Smudges burning on the floor. A ghost that walks into one is blinded and
   * pushed back out, for as long as the smudge keeps burning.
   */
  smudgePiles?: readonly { pos: Vec3; radius: number; secondsLeft: number }[];
  /** Equipment in the players' hands, keyed by player id. */
  carrying?: ReadonlyMap<PlayerId, string>;
  /**
   * The player the view follows. The ghost measures itself against them:
   * how far away they are decides whether it can be seen at all.
   */
  playerPos?: Vec3;
  /** True when that player holds a working torch. */
  playerFlashlightOn?: boolean;
  /** True when the player's torch is pointed at the ghost. */
  torchOnGhost?: boolean;
  /** Lights near the ghost, e.g. a lamp or candle. */
  nearLight?: boolean;
}

export interface GhostController {
  update(dt: number, ctx: GhostContext): void;
  readonly state: GhostSnapshot;
  readonly def: GhostDef;
  readonly ghostId: GhostId;
  /** Choose (or clear) the player the ghost is stalking. */
  setTarget(id: PlayerId | null): void;
  /** Force an immediate hunt (used by scripted events). */
  forceHunt(): void;
  /** Called when a player dies. */
  onPlayerDeath(id: PlayerId): void;
  /** Live evidence signal strengths, e.g. { emf5: 0.8 }. */
  readonly evidenceSignals: ReadonlyMap<string, number>;
  /** Current position. */
  readonly position: Vec3;
}
