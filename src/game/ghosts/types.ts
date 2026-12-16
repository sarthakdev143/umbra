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
  /**
   * The investigators who are talking right now.
   *
   * The ghost cannot hear who is speaking on its own, so the voice state
   * comes in on the context. The Yokai listens for it: a team that talks in
   * its room is a team it comes for.
   */
  speaking?: ReadonlySet<PlayerId>;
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
  /**
   * How many seconds of post-filming invisibility are left on the ghost.
   *
   * The Phantom disappears when it is photographed or filmed; this is the
   * clock on that disappearance.
   */
  readonly vanishSeconds: number;
  /**
   * Notes that the ghost was photographed or filmed.
   *
   * The Phantom disappears when it is filmed: it stays invisible for a few
   * seconds, to the camera and to the naked eye. Every other ghost carries
   * on as if nothing happened, so the call is safe to make for any ghost
   * that was in front of the camera.
   *
   * @param seconds how long the ghost stays invisible. Leave it out and the
   * ghost's own rule decides; a ghost that does not vanish when filmed
   * ignores the call.
   */
  noteFilmed(seconds?: number): void;
  /**
   * How many flames this ghost has put out.
   *
   * The Onryo counts them: every third one lets it hunt at any sanity.
   */
  readonly flamesBlown: number;
  /**
   * The average team sanity at or below which this ghost will hunt right now.
   *
   * This is the number the brain is using, not the one on the ghost's card:
   * the Yokai raises it while the team is talking, the Onryo lets it go
   * after the third death, and the Thaye lowers it as it ages.
   */
  readonly huntThreshold: number;
}
