/**
 * Shared domain types. This file is the single contract between all modules.
 * It depends on nothing. Data modules own the literal unions for ToolId/EvidenceId/GhostId.
 */

export type Vec3 = { x: number; y: number; z: number };
export type Vec2 = { x: number; z: number };
export type PlayerId = string;
export type Phase = 'lobby' | 'loading' | 'in_game' | 'post_game';
export type Difficulty = 'easy' | 'medium' | 'insane' | 'challenge';

/** Literal union lives in src/game/data/equipment.ts */
export type ToolId = string;
/** Literal union lives in src/game/data/ghosts.ts */
export type GhostId = string;
/** Literal union lives in src/game/data/evidence.ts */
export type EvidenceId = string;

export interface PlayerInfo {
  id: PlayerId;
  name: string;
  color: string;
  isHost: boolean;
  isBot: boolean;
  ready: boolean;
}

export interface PlayerState {
  id: PlayerId;
  pos: Vec3;
  yaw: number;
  pitch: number;
  crouch: boolean;
  sprint: boolean;
  sanity: number;
  stamina: number;
  flashlightOn: boolean;
  dead: boolean;
  carrying: ToolId | null;
}

export interface JournalEntry {
  evidence: EvidenceId;
  tool: ToolId;
  value: number | string;
  tick: number;
  playerId: PlayerId;
  /**
   * True when the tier made this reading unreliable.
   *
   * A misleading reading never rules the ghost out of the board: the board
   * shows it greyed and the deduction leaves it out of the ruling, so the
   * contract is still winnable on the harder tiers.
   */
  unreliable?: boolean;
}

export type GhostMode = 'roam' | 'stalk' | 'hunt' | 'retreat' | 'event' | 'frozen';

/** The three moments a ghost has a voice for. */
export type GhostVoiceMoment = 'idle' | 'hunt' | 'event';

/** The colour of the breath in a ghost's voice. */
export type GhostVoiceNoise = 'white' | 'pink' | 'brown';

/** The shape of a ghost's voice. */
export type GhostVoiceTimbre =
  'growl' | 'wail' | 'clatter' | 'whisper' | 'scream' | 'gurgle' | 'hum';

/**
 * One ghost voice, as the numbers that make it.
 *
 * This is the wire form. It is plain numbers and short strings and it carries
 * no roster id: the host knows which ghost is in the building, and everybody
 * else is told what that ghost sounds like. The numbers are the ones the
 * synthesiser reads, so a machine can make the sound without ever being told
 * the name of the ghost that makes it.
 */
export interface GhostAudioCue {
  /** Which of the three moments this voice is. */
  readonly moment: GhostVoiceMoment;
  /** The register of the voice, in Hz. */
  readonly register: number;
  /** The colour of the breath in the voice. */
  readonly noise: GhostVoiceNoise;
  /** How long the voice rings, in seconds. */
  readonly decay: number;
  /** The shape of the voice. */
  readonly timbre: GhostVoiceTimbre;
  /** How long the voice takes to reach its peak, in seconds. */
  readonly attack: number;
  /** The peak gain of the voice. */
  readonly peak: number;
  /** How far the pitch travels, in Hz. */
  readonly sweep: number;
  /** The first formant, in Hz. */
  readonly f1: number;
  /** The second formant, in Hz. */
  readonly f2: number;
  /** The rate of the growl or tremble in the voice, in Hz. */
  readonly growl: number;
  /** How many discrete hits the voice makes (the clattering ones). */
  readonly hits: number;
  /** How long the voice lasts, in seconds. */
  readonly length: number;
}

/** The three voices of one ghost, as the wire carries them. */
export type GhostAudioView = Readonly<Record<GhostVoiceMoment, GhostAudioCue>>;

export interface GhostSnapshot {
  id: GhostId;
  mode: GhostMode;
  pos: Vec3;
  yaw: number;
  visible: boolean;
  /**
   * True when a camera can see the ghost right now.
   *
   * Some ghosts cannot be filmed, and filming one makes it vanish for a
   * while, so the host publishes the answer with the snapshot.
   */
  cameraVisible?: boolean;
  activity: number;
  targetId: PlayerId | null;
  /**
   * The evidence this ghost can leave.
   *
   * The host publishes the answer with the snapshot, so a machine that is not
   * the host knows what the ghost in the building is capable of without being
   * told which ghost it is.
   */
  evidence?: readonly EvidenceId[];
  /** What the ghost sounds like, with no roster id anywhere in it. */
  audio?: GhostAudioView;
}

/**
 * Every world event the game can raise.
 *
 * The list is the single source of truth: the type below is derived from it,
 * so a kind that is not named here cannot be written into a `WorldEvent`
 * without the compiler noticing. The set used to be a hand-written union that
 * had fallen behind the code — the equipment system raised `spiritBox` and
 * `emfRead`, the objective system raised `objectiveDestroyed`, and none of the
 * three was in it. The mismatch was hidden by casting the kind to `never` on
 * the way out, so the compiler could not catch it, and `objectiveDestroyed`
 * reached the audio director, found no rule for itself and made no sound at
 * all.
 *
 * The list is also a runtime value, so a validator can check that every kind
 * in it resolves to a sound. See tools/inspect-events.ts.
 */
export const WORLD_EVENT_KINDS = [
  'footstep',
  'door',
  'objectThrow',
  'objectBreak',
  'lightFlicker',
  'ghostEvent',
  'heartbeat',
  'breath',
  'playerDeath',
  'ghostDeath',
  'freeze',
  'smudge',
  /** A salt pile the ghost walked over, and broke. */
  'saltBreak',
  /** A pile of salt poured out on the floor. */
  'saltScatter',
  /** An investigator raised a crucifix. */
  'crucifix',
  'photograph',
  'temperature',
  'sanityDrain',
  /** The investigator is near the hidden objective. */
  'objectiveHint',
  /** A pickup was refused because the relic's seal needs more readings. */
  'objectiveSealed',
  /** A carried urn has been sprinted too long and is about to shatter. */
  'objectiveWarn',
  /** The ghost pushed a ball across the floor. */
  'ghostBall',
  /** The ghost put a lit candle or lamp out. */
  'ghostCandle',
  /** The ghost manifested the voodoo doll. */
  'ghostDoll',
  /** The school bell was rung over the building. */
  'bell',
  /** The spirit box answered, or the EMF needle ticked to a new level. */
  'spiritBox',
  'emfRead',
  /** The investigator picked the objective up, or put it down again. */
  'objectivePickup',
  'objectiveDrop',
  /** The ghost destroyed the objective the investigator was carrying. */
  'objectiveDestroyed',
] as const;

/**
 * The kind of a world event.
 *
 * Derived from WORLD_EVENT_KINDS, so the two cannot drift apart.
 */
export type WorldEventKind = (typeof WORLD_EVENT_KINDS)[number];

/**
 * True when a string names a world event.
 *
 * The guard for the places where a kind arrives as a string rather than as a
 * literal: a message off the wire, or a rule read out of a table.
 */
export function isWorldEventKind(value: unknown): value is WorldEventKind {
  return (
    typeof value === 'string' &&
    (WORLD_EVENT_KINDS as readonly string[]).includes(value)
  );
}

export interface WorldEvent {
  kind: WorldEventKind;
  pos?: Vec3;
  id?: string;
  data?: Record<string, unknown>;
}

export interface PlayerInput {
  seq: number;
  mx: number;
  mz: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  interact: boolean;
}

export interface MatchResult {
  outcome: 'win' | 'loss' | 'abort';
  ghost: GhostId | null;
  money: number;
  reason: string;
  durationMs: number;
  objectivesCompleted: string[];
}

export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';

export interface PostFxParams {
  sanity: number;
  time: number;
  vignette: number;
  grain: number;
  aberration: number;
  hallucination: number;
  flash: number;
}
