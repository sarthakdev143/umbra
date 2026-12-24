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
  /**
   * Where the local investigator raised their crucifix.
   *
   * The protection is measured from here, so every ghost measures the reach
   * of a raised crucifix from the same place.
   */
  protectedHolder?: Vec3 | null;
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
   * The temperature of the place the ghost is standing, in degrees Celsius.
   *
   * The game has no thermostat the ghost can read, so the ghost layer falls
   * back on the kind of room it is in. A host that knows the real temperature
   * of the building can supply it here and the ghost will use that instead.
   */
  roomTemperature?: (pos: Vec3) => number;
  /**
   * The investigators who are talking right now.
   *
   * The ghost cannot hear who is speaking on its own, so the voice state
   * comes in on the context. The Yokai listens for it: a team that talks in
   * its room is a team it comes for.
   */
  speaking?: ReadonlySet<PlayerId>;
  /**
   * The rooms the building says its ghost prefers.
   *
   * The map table carries them (MapSpec.activityRooms), and a building that
   * names its own rooms says so for every ghost in it. A host that knows
   * which building it is hands them over here; a ghost that is left without
   * them asks the building what it is, and falls back to its own rooms when
   * the building cannot say.
   */
  activityRooms?: readonly string[];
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
  /**
   * Incense blinds the ghost for a moment and pushes it out of the smoke.
   *
   * The tool layer cannot see the controller, so the host calls this for it.
   */
  blind(pos: Vec3, seconds?: number): void;
  /** Called when a player dies. */
  onPlayerDeath(id: PlayerId): void;
  /** Live evidence signal strengths, e.g. { emf5: 0.8 }. */
  readonly evidenceSignals: ReadonlyMap<string, number>;
  /** Evidence signals measured from one investigator: what their tools read. */
  evidenceSignalsFor(playerId: PlayerId): ReadonlyMap<string, number>;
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
   * How strongly the ghost is resolved right now, 0..1.
   *
   * Zero is nothing there at all. One is a ghost standing in front of the
   * player in full. Everything between is the fade: the picture has something
   * to move between, so the ghost resolves as the torch beam catches it
   * instead of popping in and out.
   */
  readonly visibility: number;
  /** How long it waits before it works the world over again, in seconds. */
  readonly eventIntervalSeconds: number;
  /** The pace it would hunt at right now, in m/s. */
  readonly huntSpeedNow: number;
  /** The pace it walks at right now, in m/s. */
  readonly roamSpeedNow: number;
  /** How long it has to wait before it may hunt again, in seconds. */
  readonly huntCooldownSeconds: number;
  /**
   * True while the ghost is in its enraged state.
   *
   * The Gallu rages while the team uses its tools and calms down again after
   * a hunt. While it is raged it walks over salt without disturbing it.
   */
  readonly enraged: boolean;
  /**
   * How many unique props the investigators have moved.
   *
   * The Deildegast slows by a tenth of a metre a second for each of them.
   */
  readonly propsMoved: number;
  /**
   * The investigators this ghost has cursed.
   *
   * The Moroi curses whoever asked it a question, and a cursed investigator
   * loses their nerve faster than anybody else.
   */
  readonly cursed: ReadonlySet<PlayerId>;
  /**
   * The average team sanity at or below which this ghost will hunt right now.
   *
   * This is the number the brain is using, not the one on the ghost's card:
   * the Yokai raises it while the team is talking, the Onryo lets it go
   * after the third death, and the Thaye lowers it as it ages.
   */
  readonly huntThreshold: number;

  /**
   * Why the ghost is held still right now, or null when it is free.
   *
   * 'light' - the beam on it holds it still. That is the promise the Onryo's
   *   own card makes. The hold is a change of speed and not of state: a
   *   ghost that is hunting when the beam catches it keeps the body it had,
   *   and it goes on hunting with it.
   * 'smudge' - the smoke blinds it: it cannot see, and it cannot stay there.
   *
   * The reason is published so that whatever is watching the game can say
   * *why* a ghost is standing still instead of guessing at it. The capture
   * script is one such watcher: a picture of an empty room is worth nothing
   * unless the log says the beam was holding the ghost still.
   */
  readonly frozenBy: 'light' | 'smudge' | null;
}
