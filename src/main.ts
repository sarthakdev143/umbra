import { RenderSystem, detectQuality } from './render/renderer';
import {
  AdaptiveQuality,
  FRAME_BUDGET,
  FrameMeter,
  QUALITY_ORDER,
  applyAction,
  collectLevelLights,
  cullLevelLights,
  formatPerf,
  ruleFor,
} from './render/perf/index';
import type { LevelLight, QualityAction } from './render/perf/index';
import { CONFIG } from './core/config';
import type { PhysicsWorld } from './physics/world';
import { InputManager } from './game/input';
import { UIController, type Settings } from './ui/ui';
import {
  FloorPlanMap,
  floorName,
  ghostSightingMarker,
  type GhostSighting,
  type MapMarker,
  type PlanLevel,
} from './ui/map';
import { ThrownProps } from './game/props/thrown';
import { WsTransport } from './net/ws-transport';
import { makeRoomCode, type Transport } from './net/protocol';
import { GameSession } from './game/session';
import type { PlayerController } from './game/player/controller';
import { RemoteAvatar } from './game/player/avatar';
import { GhostAvatar } from './game/player/ghost-avatar';
import {
  deductionProgress,
  identifyGhost,
  narrowGhosts,
  reliableEvidence,
  usefulEvidence,
} from './game/deduction';
import { DEFAULT_LOADOUT } from './game/equipment';
import { createEvidenceDecal, createToolMesh } from './game/equipment/meshes';
import { t } from './game/text';
import { loreFor } from './game/data/lore';
import type { SpawnableProp } from './game/props';
import type { MaterialLibrary } from './game/level/materials';
import {
  OBJECTIVE_LABELS,
  objectivePool,
  type ObjectiveKind,
  type PublishedContract,
} from './game/match';
import * as THREE from 'three';
import type { Group } from 'three';
import { getTool } from './game/data/equipment.js';
import { applyUpgrades, createEquipmentSystem } from './game/equipment/index.js';
import { lightLevelAt } from './game/sanity.js';
import {
  DOOR_SLAM_SECONDS,
  doorTargetOpen,
  nearestDoorAt,
  snapDoor,
  swingDoor,
  toggleDoor,
  updateDoors,
} from './game/level/doors.js';
import type {
  GhostMode,
  GhostSnapshot,
  JournalEntry,
  Phase,
  PlayerState,
  Vec3,
  WorldEvent,
  Difficulty,
  WorldEventKind,
  QualityLevel,
} from './core/types';

/* The sub-systems below are produced by parallel build agents. They are loaded at
 * runtime so a missing module degrades gracefully instead of breaking the boot. */
/**
 * Structural interfaces for the optional sub-systems. main.ts stays independent of the
 * exact module shapes so the app boots even while a sub-module is still being built.
 */
interface NavLike {
  cell: number;
  origin: Vec3;
  width: number;
  depth: number;
  walkable: Uint8Array;
}
interface LevelLike {
  /** The seed the night was built from, when it was built from one. */
  seed?: number;
  /** The map the building was made from, when it was made from one. */
  mapId?: string;
  group: Group;
  /** The materials the group was built from; disposed with the building. */
  materials?: MaterialLibrary;
  bounds: { min: Vec3; max: Vec3 };
  colliders: { pos: Vec3; half: Vec3; rotY: number }[];
  nav: NavLike;
  /** The walkable navigation grid of every floor, ground floor first. */
  navFloors?: NavLike[];
  /** Stair flights joining the floors, for the floor plan. */
  stairs?: {
    fromFloor: number;
    toFloor: number;
    bottom: { x: number; z: number };
    top: { x: number; z: number };
  }[];
  spawnPoints: Vec3[];
  props: unknown[];
  lights: { pos: Vec3; color: number; intensity: number; distance: number }[];
  /**
   * The fitting in every room: the light the investigator stands under.
   *
   * The rules read a shorter list on purpose, so the nerve has to read both.
   */
  practicals?: {
    pos: Vec3;
    color: number;
    intensity: number;
    distance: number;
    flame?: boolean;
  }[];
  rooms: {
    pos: Vec3;
    type: string;
    name?: string;
    floor?: number;
    /** The room's footprint on the floor plane, for the floor plan. */
    rect?: { minX: number; maxX: number; minZ: number; maxZ: number };
    /** The height of the room's floor, for the floor plan. */
    baseY?: number;
  }[];
  doors: {
    id: string;
    pos: Vec3;
    rotY: number;
    width: number;
    height: number;
    open: boolean;
    theta?: number;
  }[];
  /** Where the truck is parked. */
  vanSpawn?: Vec3;
}
interface LevelApi {
  generateLevel(spec: unknown, seed: number): LevelLike;
  findPath(nav: unknown, from: Vec3, to: Vec3): Vec3[] | null;
  /** Apply the level's own fog and background to the scene. */
  applyLevelAtmosphere?: (scene: unknown, level: never) => void;
  MENU_LEVEL_SEED: number;
}
interface AudioApi {
  init(): Promise<void>;
  /** Resume the context — must be called from a user gesture. */
  resume(): Promise<void>;
  setMasterVolume(v: number): void;
  setAmbience(id: string, active: boolean, gain?: number): void;
  playOneShot(id: string, opts?: { gain?: number; rate?: number }): void;
  playSpatial(
    id: string,
    pos: Vec3,
    opts?: { gain?: number; rate?: number; loop?: boolean },
  ): unknown;
  setListener(pos: Vec3, forward: Vec3, up: Vec3): void;
}
interface EvidenceLike {
  evidence: string;
  tool: string;
  value: number | string;
  label: string;
  negative?: boolean;
  /**
   * True when the tier made this reading lie.
   *
   * The reading is still shown and still recorded, but the board leaves it
   * out of the ruling, so it can never rule out the ghost that is in the
   * building.
   */
  unreliable?: boolean;
}
interface EquipmentLike {
  use(tool: string, ctx: unknown): EvidenceLike | null;
  setLoadout(items: string[]): void;
  /** Apply the player's upgrade levels to the loadout. */
  setUpgrades(levels: Record<string, number>): void;
  /** True when a crucifix protects this position. */
  protectedAt?: (pos: Vec3) => boolean;
  /** The reach of the raised crucifix, in metres. */
  readonly protectionRadius?: number;
  /**
   * Where the crucifix was raised.
   *
   * The protection is measured from here, so every ghost measures the reach
   * of a raised crucifix from the same place.
   */
  readonly holderPosition?: Vec3 | null;
  /** The ghost walked over a pile: the salt is gone. */
  scatterSaltAt?: (pos: Vec3) => void;
  /** Salt piles currently on the floor. */
  readonly saltPilePositions?: Vec3[];
  /** The salt piles on the floor, with the mass and the floor each one covers. */
  readonly saltPileStates?: readonly {
    pos: Vec3;
    radius: number;
    broken: boolean;
  }[];
  /** The smudges burning on the floor, and how long each one has left. */
  readonly smudgeStates?: readonly { pos: Vec3; radius: number; t: number }[];
  equip(id: string): void;
  /** Move the selection along the loadout, wrapping at the ends. */
  cycleSelection(delta: number): void;
  tick(dt: number, ctx: unknown): void;
  /**
   * A reading the ghost itself left, if it left one this frame.
   *
   * The host is the only machine that simulates the ghost, so it is the only
   * one that can tell whether the ghost disturbed the salt or put a flame out.
   */
  takeGhostReading?: () => {
    evidence: string;
    tool: string;
    value: number;
    label: string;
    /** True when the tier made the reading lie. */
    unreliable?: boolean;
  } | null;
  /** The ghost scattered a salt pile another investigator poured. */
  noteSaltDisturbed?: (ctx: unknown) => void;
  readonly carrying: string | null;
  readonly inventory: string[];
  readout(): { label: string; value: string; level?: number } | null;
}
/**
 * A ghost as the roster writes it.
 *
 * The board needs the name and the evidence; the simulation needs the speed,
 * the aggression and the threshold. The contract's ghost is rebuilt from this
 * when a room changes hands, so the whole description has to be here.
 */
interface GhostDefLike {
  id: string;
  name: string;
  evidence: string[];
  /** Roaming speed in m/s. */
  speed: number;
  /** 0..1, how eagerly the ghost hunts. */
  aggression: number;
  /** The team sanity at or below which it hunts. */
  huntSanityThreshold: number;
  /** 1..5, the ghost's own difficulty rating. */
  difficulty: number;
  /** How often it comes on its own, 0..1. */
  huntFrequency?: number;
  /** The tier the contract is played on. */
  tier?: TierProfileLike;
}

interface GhostLike {
  update(dt: number, ctx: unknown): void;
  /** Live evidence signal strengths from the ghost, e.g. { emf5: 0.8 }. */
  readonly evidenceSignals: ReadonlyMap<string, number>;
  /** Evidence signals measured from one investigator: what their tools read. */
  evidenceSignalsFor?: (playerId: string) => ReadonlyMap<string, number>;
  /**
   * Notes that the ghost was photographed or filmed.
   *
   * The Phantom disappears when it is filmed; every other ghost carries on as
   * if nothing happened.
   */
  noteFilmed?: (seconds?: number) => void;
  /** Seconds of post-filming invisibility left on the ghost. */
  readonly vanishSeconds?: number;
  /** The team sanity at or below which this ghost hunts right now. */
  readonly huntThreshold?: number;
  readonly state: {
    id: string;
    mode: GhostMode;
    pos: Vec3;
    yaw: number;
    visible: boolean;
    activity: number;
    targetId: string | null;
  };
  setTarget(id: string | null): void;
  forceHunt(): void;
  onPlayerDeath(id: string): void;
  /** Where the ghost is standing right now. */
  position: Vec3;
}
interface GhostApi {
  createGhostController(def: unknown, ctx: unknown): GhostLike;
  /** Drive the ghost out of a room with a burning smudge. */
  applySmudge?: (controller: unknown, pos: Vec3, seconds?: number) => void;
  /**
   * True when a camera can see the ghost right now.
   *
   * Some ghosts cannot be filmed, and filming one makes it vanish for a
   * while, so the camera has to ask the ghost rather than the other way
   * round.
   */
  isVisibleToCamera?: (controller: unknown) => boolean;
}
interface VoicePeerLike {
  id: string;
  talking: boolean;
  level: number;
}
interface VoiceControllerLike {
  readonly supported: boolean;
  readonly talking: boolean;
  readonly enabled: boolean;
  enable(): Promise<void>;
  disable(): void;
  setPushToTalk(on: boolean): void;
  readonly peers: readonly VoicePeerLike[];
  onSpeakingChange(cb: (peerId: string, talking: boolean) => void): () => void;
  onLevel(cb: (level: number) => void): () => void;
  onStatus(cb: (state: string, detail?: string) => void): () => void;
  onPeerLinkFailed?(
    cb: (peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void,
  ): () => void;
  retryPlayback?(): void;
  dispose(): void;
}
interface DirectorLike {
  update(ctx: unknown): void;
  dispose(): void;
  readonly activeLoops: readonly string[];
}
interface ObjectiveItemLike {
  id: string;
  kind: string;
  pos: Vec3;
  mesh: unknown;
  carried: boolean;
  carrierId: string | null;
  destroyed: boolean;
}
interface ObjectiveSystemLike {
  spawn(
    kind: string,
    level: unknown,
    seed: number,
    place?: Vec3,
  ): ObjectiveItemLike | null;
  update(dt: number, ctx: unknown): void;
  tryPickup(playerId: string, pos: Vec3): boolean;
  drop(playerId: string, pos: Vec3): boolean;
  restoreCarrier(playerId: string, pos: Vec3, kind?: string): boolean;
  isDelivered(pos: Vec3, radius?: number): boolean;
  destroyed(): boolean;
  readonly item: ObjectiveItemLike | null;
  readonly carrierId: string | null;
}
interface DifficultyProfileLike {
  aggression: number;
  ghostSpeed: number;
  huntFrequency: number;
  huntThresholdBonus: number;
  eventFrequency: number;
  sanityDrain: number;
  evidenceMislead: number;
  itemDecay: number;
  reward: number;
  permadeath: boolean;
  fullLoadout: boolean;
  /** True when the medicine restores nothing on this tier. */
  noMedication: boolean;
  /** The kit a challenge contract hands out. */
  startLoadout?: string[];
  /** What this tier changes, in the lobby's own words. */
  description?: string;
}
/**
 * The tier numbers the ghost and the equipment share.
 *
 * The rules module owns the table; this is the small contract that reaches
 * the two systems that play by it.
 */
interface TierProfileLike {
  /** How often the ghost works the world over. */
  eventFrequency: number;
  /** How fast the ghost bleeds the investigators' nerve. */
  sanityDrain: number;
  /** How likely a reading is to mislead the team. */
  evidenceMislead: number;
  /** How quickly consumables are used up. */
  itemDecay: number;
  /** True when the ghost never stops hunting. */
  permanentHunt: boolean;
  /** True when medicine cannot restore the nerve. */
  noMedication: boolean;
}
/**
 * A contract, as the generator builds it.
 *
 * The host does not read the whole promise: it reads the ghost, the award
 * and the place the objective item goes, and it refuses the contracts the
 * generator cannot prove.
 */
interface ContractLike {
  id: string;
  mapId: string;
  difficulty: string;
  objective: string;
  ghostId: string;
  ghostName: string;
  /** What the night pays. */
  award: { total: number };
  /** The object in the world, when the contract has one. */
  item: { kind: string; room: string; pos: Vec3; reachable: boolean } | null;
  /** The four proofs, in the order they were checked. */
  proofs: { id: string; ok: boolean; detail: string }[];
}

/** A contract, or the reason there is not one. */
interface ContractResultLike {
  ok: boolean;
  contract?: ContractLike;
  refusal?: { code: string; reason: string };
}

interface ContractModuleApi {
  generateContract(
    request: {
      seed: number;
      difficulty: string;
      mapId?: string;
      ghostId?: string;
      objective?: string;
      survivors?: number;
    },
    options?: { maxAttempts?: number },
  ): ContractResultLike;
}

interface RulesModuleApi {
  getDifficultyProfile(d: string): DifficultyProfileLike;
  /**
   * The tier numbers for a difficulty.
   *
   * Optional because the rules module is loaded at runtime: a build without
   * it plays by the base rules rather than crashing.
   */
  tierFor?(d: string): TierProfileLike;
  /**
   * Every tier the lobby offers, with the name the table gives it.
   *
   * Optional for the same reason as tierFor: a build without the rules
   * module has no tier table to read the names out of.
   */
  tierOptions?(): readonly {
    value: string;
    label: string;
    description: string;
  }[];
  contractReward(
    difficulty: string,
    objective: string,
    ghostDifficulty: number,
    survived: boolean,
    playersAlive: number,
  ): {
    base: number;
    difficulty: number;
    objective: number;
    ghost: number;
    survival: number;
    total: number;
  };
  /**
   * What a night was worth, decided by the way the night ended.
   *
   * The host builds its payout from this, so the report, the wallet and the
   * rules layer all read one model of the money.
   */
  contractOutcomeReward(
    outcome: 'win' | 'loss' | 'abort',
    difficulty: string,
    objective: string,
    ghostDifficulty: number,
    playersAlive: number,
  ): {
    outcome: 'win' | 'loss' | 'abort';
    breakdown: {
      base: number;
      difficulty: number;
      objective: number;
      ghost: number;
      survival: number;
      total: number;
    };
    total: number;
    paid: boolean;
    statement: string;
  };
}
interface EconomyLike {
  readonly money: number;
  readonly owned: Record<string, number>;
  readonly upgrades: Record<string, number>;
  buy(id: string, tier?: { readonly noMedication?: boolean }): boolean;
  upgrade(id: string, tier?: { readonly noMedication?: boolean }): boolean;
  levelOf(id: string): number;
  priceOf(id: string): number;
  upgradeCost(id: string): number;
  canAfford(id: string): boolean;
  award(amount: number): void;
  /**
   * Take this machine's share of a published payout.
   *
   * The contract id is part of the payload: the wallet refuses to pay the
   * same night twice.
   */
  applyPayout(
    payout: {
      total: number;
      shares: Record<string, number>;
      contractId: string;
    },
    playerId: string,
  ): number;
  /**
   * The contracts this wallet has already been paid for.
   *
   * The list is what the wallet stores between visits, so a reload cannot pay
   * the same night a second time.
   */
  paidContractList(): readonly string[];
  /**
   * Grant a set of tools without payment.
   *
   * The challenge tier hands the team the whole kit at the start of the
   * contract, so the tools have to be in the wallet as well as in the hand.
   * The ids the grant refused are returned: a kit that is quietly missing
   * from the wallet is a kit the shop and the loadout disagree about.
   */
  grantKit(ids: readonly string[]): readonly string[];
  /**
   * How many uses of a consumable the player has left.
   *
   * The wallet owns the consumables, so this is the counter the investigator
   * throws from: what the player has is what they can throw.
   */
  usesLeft(toolId: string): number;
  /** Spend one use of a consumable. False when there is none left. */
  spend(toolId: string): boolean;
  /** Tool id -> how many uses of that consumable are left. */
  readonly uses: Record<string, number>;
  snapshot(): {
    money: number;
    owned: Record<string, number>;
    uses: Record<string, number>;
    upgrades: Record<string, number>;
    paidContracts: readonly string[];
    granted?: readonly string[];
  };
}
/** The plain-JSON state of a player's economy, as it is stored between visits. */
interface EconomySnapshot {
  money: number;
  owned: Record<string, number>;
  /**
   * The uses of the consumables the player has left.
   *
   * The wallet owns the consumables, so the uses come back with the rest of
   * the wallet: a reload cannot take the salt away.
   */
  uses?: Record<string, number>;
  upgrades: Record<string, number>;
  /**
   * The contracts this wallet has already been paid for.
   *
   * Without them, a reload in the middle of a night pays the same night
   * again.
   */
  paidContracts?: string[];
  /**
   * The tool ids a kit grant has already handed this wallet, ever.
   *
   * Grant-once-ever: without them, a reload after selling a granted tool
   * would let the next grant hand it straight back for free.
   */
  granted?: string[];
}

/** One night, as it goes on the career record. */
interface CareerEntryLike {
  contractId: string;
  ghostId: string;
  ghostName: string;
  difficulty: Difficulty;
  objective: string;
  outcome: 'win' | 'loss' | 'abort';
  paid: number;
  seconds: number;
  identified: boolean;
  teamSize: number;
  survivors: number;
  place?: string;
}

/** The career record, as the game layer uses it. */
interface CareerLike {
  record(entry: CareerEntryLike): boolean;
}

/** The storage the career record is kept in; localStorage has this shape. */
interface CareerStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The storage the wallet is kept in; localStorage has this shape. */
interface WalletStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface EconomyModuleApi {
  createEconomy(initial?: number | EconomySnapshot): EconomyLike;
  /** The kit the truck hands out at the start of a contract. */
  TRUCK_KIT: readonly string[];
  /**
   * The wallet as it is read back from storage.
   *
   * The economy layer owns the stored form of the wallet, so the rule that
   * separates a wallet that has never been paid from a wallet that cannot
   * prove what it was paid for lives in one place and not in the boot
   * script.
   */
  readStoredWallet(storage: WalletStorageLike, startingMoney?: number): EconomySnapshot;
  /** Write the wallet down, with the nights it has been paid for. */
  writeStoredWallet(storage: WalletStorageLike, economy: EconomyLike): void;
  /** Split a payout between the investigators and publish it. */
  publishPayout(
    total: number,
    players: { id: string; alive: boolean }[],
    contractId: string,
    survivalComponent?: number,
  ): { total: number; shares: Record<string, number>; contractId: string };
  UPGRADE_CATALOGUE: readonly { tool: string; level: number }[];
  /** The nights the player has played, read back from storage. */
  loadCareer(storage: CareerStorageLike): CareerLike;
  /** Write the career record down. */
  saveCareer(career: CareerLike, storage: CareerStorageLike): void;
  /**
   * The career record in the game's own voice.
   *
   * The sentences live in the text layer; these four put the numbers into
   * them so the screen never counts a night or formats money itself.
   */
  careerHeadline(career: CareerLike): string;
  careerJournal(career: CareerLike): string[];
  careerGhostsHtml(career: CareerLike): string;
  careerTotal(career: CareerLike): number;
}
interface BotController {
  readonly id: string;
  readonly name: string;
  readonly state: PlayerState;
  update(dt: number, ctx: unknown): void;
  /** Give the investigator back some nerve, as a pill does. */
  restoreSanity(amount: number): boolean;
}
interface DataApi {
  GHOST_ROSTER: GhostDefLike[];
  TOOL_DEFS: {
    id: string;
    name: string;
    description: string;
    price: number;
    maxCarry: number;
  }[];
  EVIDENCE_DEFS: { id: string; name: string }[];
  MAP_SPECS: { id: string; name: string; subtitle: string }[];
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;

const POSE_KEY = 'pose';

/** The ghost cannot destroy the objective in the opening moments of a contract. */
const OBJECTIVE_GRACE_SECONDS = 25;

/**
 * How far the ghost is heard, in metres.
 *
 * The bots do not track the ghost, they hear it, and its voice carries twelve
 * metres — the same range the presence mix and the rules table give it.
 */
const GHOST_EARSHOT = 12;

/**
 * The ghost's tells are things the player witnesses rather than reads off a tool.
 * Seeing one of them is the evidence.
 */
const TELL_EVIDENCE: Record<string, string> = {
  ghostBall: 'ball',
  ghostCandle: 'candle',
  ghostDoll: 'doll',
  lightFlicker: 'light',
};

/**
 * The tool that could have made each tell.
 *
 * A tell is something the investigator witnessed rather than a reading off an
 * instrument, so it belongs to the tool that would have shown it: the camera
 * for the ghost orb and the doll, the candle for the flame the ghost put
 * out, the torch for the light that flickered. Crediting every one of them to
 * the D.O.T.S. projector put four different ghosts on the board under a tool
 * that never saw them.
 */
const TELL_TOOL: Record<string, 'camera' | 'candle' | 'flashlight' | 'dots'> = {
  ghostBall: 'camera',
  ghostCandle: 'candle',
  ghostDoll: 'camera',
  lightFlicker: 'flashlight',
};

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  sprint: boolean;
  dead: boolean;
  sanity: number;
  stamina: number;
  flashlightOn: boolean;
  carryingItem?: string | null;
  carryingTool?: string | null;
}

/**
 * The payout the host publishes: the whole award, the share each investigator
 * takes, and the breakdown that says where the money came from.
 *
 * The wallet is personal - every machine keeps its own - so the host cannot
 * credit everybody's balance out of its own game. It publishes the split, and
 * every machine takes the share that belongs to it.
 */
interface PayoutPayload {
  /** The whole award, before it was split. */
  total: number;
  /** Player id -> the dollars that player takes. */
  shares: Record<string, number>;
  /**
   * The contract the payout belongs to, so a payout left over from an
   * earlier contract is ignored instead of paid twice.
   */
  contractId: string;
  /** Where the award came from, so the results screen can show the parts. */
  breakdown?: {
    base: number;
    difficulty: number;
    objective: number;
    ghost: number;
    survival: number;
  };
}

const G = {
  render: null as RenderSystem | null,
  physics: null as PhysicsWorld | null,
  input: new InputManager(),
  ui: null as UIController | null,
  audio: null as AudioApi | null,
  transport: null as Transport | null,
  session: null as GameSession | null,
  player: null as PlayerController | null,
  level: null as LevelLike | null,
  levelGen: null as LevelApi | null,
  ghost: null as GhostLike | null,
  ghostFactory: null as GhostApi | null,
  ghostAvatar: null as GhostAvatar | null,
  equipment: null as EquipmentLike | null,
  botFactory: null as {
    createBot(o: unknown): BotController;
    botName(i: number): string;
  } | null,
  voiceFactory: null as {
    createVoiceController(t: Transport): VoiceControllerLike;
  } | null,
  directorFactory: null as {
    createAudioDirector(a: unknown): DirectorLike;
  } | null,
  objectiveFactory: null as {
    createObjectiveSystem(): ObjectiveSystemLike;
  } | null,
  rulesModule: null as RulesModuleApi | null,
  /** The data namespace as loaded at boot, so later readers need not import it again. */
  dataModule: null as DataApi | null,
  /** The contract generator, loaded at runtime like the other sub-systems. */
  contractFactory: null as ContractModuleApi | null,
  /** The contract of the night being played, if it was proved. */
  contract: null as ContractLike | null,
  profile: null as DifficultyProfileLike | null,
  economyModule: null as EconomyModuleApi | null,
  economy: null as EconomyLike | null,
  /** The career record: every night the player has played. */
  career: null as CareerLike | null,
  voice: null as VoiceControllerLike | null,
  director: null as DirectorLike | null,
  objectives: null as ObjectiveSystemLike | null,
  objectiveKind: 'identify' as ObjectiveKind,
  bots: [] as BotController[],
  /**
   * Each bot's own equipment system, keyed by bot id. Sharing the host
   * player's instance let one investigator's tick overwrite another's
   * crucifix anchor and held tool (holderPos follows whoever ticks).
   */
  botEquipment: new Map<
    string,
    ReturnType<typeof createEquipmentSystem> & {
      readonly saltPileStates: readonly {
        pos: Vec3;
        radius: number;
        broken: boolean;
      }[];
      readonly smudgeStates: readonly { pos: Vec3; radius: number; t: number }[];
    }
  >(),
  avatars: new Map<string, RemoteAvatar>(),
  ghostState: null as GhostSnapshot | null,
  /** Last ghost frame held when a takeover could not rebuild the ghost. */
  frozenGhostFrame: null as GhostSnapshot | null,
  lastGhostPos: null as Vec3 | null,
  phase: 'lobby' as Phase,
  last: performance.now(),
  selfId: '',
  name: '',
  color: '#ffb454',
  mapId: 'mansion',
  difficulty: 'medium' as 'easy' | 'medium' | 'insane' | 'challenge',
  objective: t('hud.objective.default'),
  journalEntries: [] as JournalEntry[],
  ambienceLayers: ['amb_wind'] as string[],
  contractComplete: false,
  /**
   * The investigators the host has seen die.
   *
   * The award is split by who was still standing at the end, and the host is
   * the only machine that hears every death, so the host keeps the list.
   */
  deadPlayers: new Set<string>(),
  /** The payout the host published, and the share this machine took. */
  payout: null as PayoutPayload | null,
  /** The wallet before this night's payout was applied (results before→after). */
  walletBeforePayout: null as number | null,
  /** The contract this machine has already been paid for. */
  paidContractId: null as string | null,
  /** The objective this machine has already reported to the host. */
  objectiveReported: null as 'done' | 'lost' | null,
  objectivePhotographed: false,
  objectiveSmudged: false,
  /** Actors corroborated for the photo objective (derived in handleWorldEvents). */
  photographedBy: new Set<string>(),
  /** Actors corroborated for the smudge objective (derived in handleWorldEvents). */
  smudgedBy: new Set<string>(),
  menuLevel: null as LevelLike | null,
  /** The floor plan, drawn from the level's own rooms. */
  map: null as FloorPlanMap | null,
  /** The objects the ghost throws. */
  thrown: null as ThrownProps | null,
  menuMapId: '',
  menuCam: { x: 0, y: 1.7, z: 0, yaw: 0, pitch: 0 },
  menuTime: 0,
  levelLights: [] as LevelLight[],
  propFactories: null as Record<string, () => SpawnableProp> | null,
  liveProps: [] as {
    prop: SpawnableProp;
    life: number;
    hold: number;
    fadeIn: number;
    target: number;
  }[],
  /**
   * The tool in the local player's hand, built from the equipment meshes
   * and parented to the camera. The meshes rest on y = 0 (placed-tool
   * convention), so the anchor lifts them into a held pose per tool.
   */
  heldTool: null as { id: string; group: THREE.Group } | null,
  /** Salt piles poured this contract, as decals at their poured spots. */
  saltDecals: [] as { pos: Vec3; group: THREE.Group }[],
  contractElapsed: 0,
  entering: false,
  ghostLinger: 0,
  spawnPoint: null as Vec3 | null,
  fallRescues: 0,
  carrying: new Map<string, string>(),
  pendingEvents: [] as WorldEvent[],
  /** The sound the investigator made for themselves, heard on the next frame. */
  localSound: undefined as { kind: string } | undefined,
  /**
   * The moments that bracket a contract, waiting to be heard.
   *
   * The van door, the radio in the truck, the school bell over Brownstone
   * High School: they are the sounds the night is framed by, and nothing
   * raised them, so the director had six sounds nobody ever heard.
   */
  localSounds: [] as { kind: string }[],
  /** Salt piles other investigators have poured out, for the ghost to walk over. */
  remoteSalt: [] as { pos: Vec3; radius: number }[],
  /**
   * Crucifixes other investigators have raised, and where they stand.
   *
   * The list holds what the investigators are holding right now: a crucifix
   * that burned down near the ghost is taken off it, so the ghost is not held
   * off by a tool nobody is holding any more.
   */
  remoteCrucifix: [] as { pos: Vec3; radius: number; by: string }[],
  evidenceDefs: [] as { id: string; name: string }[],
  ghostRoster: [] as {
    id: string;
    name: string;
    evidence: string[];
    /** 1..5, the ghost's own difficulty rating. It pays the contract. */
    difficulty: number;
  }[],
  /** The whole roster, the way the simulation needs it. */
  ghostDefs: [] as GhostDefLike[],
  maps: [] as { id: string; name: string; subtitle: string }[],
  toolCatalogue: [] as {
    id: string;
    name: string;
    description: string;
    price: number;
    maxCarry: number;
  }[],
};

/* ------------------------------------------------------------------ boot */

/**
 * The night a caller wants to play, or nothing for a fresh random one.
 *
 * The host's seed makes every contract a different building and every CI run
 * a different night. A caller that needs a deterministic night for tests or
 * capture passes `?seed=N`; the seed is then the same on every machine and
 * the same every run, which is what makes a red or green verdict mean
 * something.
 */
function sessionSeed(): number | undefined {
  const raw = new URLSearchParams(location.search).get('seed');
  if (raw === null || raw === undefined) return undefined;
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0 && n <= 0x7fffffff) return n;
  console.warn('[main] ?seed ignored: expected a positive integer, got', raw);
  return undefined;
}

/** True once the game has finished starting and the systems are in place. */
let ready = false;

async function boot(): Promise<void> {
  const ui = new UIController({
    onCreateRoom: () => void createRoom(false),
    onSolo: () => void createRoom(true),
    onOpenCareer: () => openCareer(),
    onJoinRoom: (code) => void joinRoom(code),
    onStart: () => void startMatch(),
    onLeave: () => leaveRoom(),
    onReturnToTruck: () => returnToTruck(),
    onOpenShop: () => openShop(),
    onLeaveContract: () => {
      leaveRoom({ keepResults: true });
      void finishMatch('abort', t('results.reason.abandoned'));
    },
    onCloseJournal: () => {
      if (G.phase === 'in_game') G.input.requestLock();
    },
    onCloseMap: () => {
      G.ui?.setMapOpen(false);
      if (G.phase === 'in_game') G.input.requestLock();
    },
    onResume: () => {
      // The pause screen took the mouse, so the game asks for it back. The
      // look and the loadout wheel follow the game's intent and not the
      // browser's permission, so they must not stay dead until the player
      // clicks the world.
      if (G.phase === 'in_game') G.input.requestLock();
    },
    onChatInput: (text) => {
      // The line goes to the room.
      G.session?.chat(text, G.selfId);
    },
    onIdentify: (ghostId) => {
      // The team says which ghost it is. The ghost lives on the host, so the
      // act travels there; the session echoes it here, so the investigator
      // who submitted it sees the contract they won.
      console.info('[umbra] identify submitted', ghostId, G.phase);
      G.session?.act('identify', { ghostId });
    },
    onOpenJournal: () => {
      // The board has buttons on it, and a locked pointer cannot press
      // them: the click goes to the canvas the lock is on. The mouse is
      // handed back for as long as the board is open.
      G.input.releaseLock();
      if (!G.session) return;
      const roster = G.ghostRoster;
      // The board is given the readings themselves, not just their names:
      // a reading the tier made lie is shown on the board but does not
      // narrow it, so it can never rule the ghost that is in the building
      // out of the contract.
      const found = G.journalEntries;
      const candidates = narrowGhosts(roster, found);
      const solved = identifyGhost(roster, found);
      const extra: { id: string; name: string }[] = candidates.map((g) => ({
        id: 'ghost:' + g.id,
        name: g.name,
      }));
      // What to look for next: the readings that would rule the most ghosts out.
      const hints = usefulEvidence(roster, found)
        .slice(0, 3)
        .map((id) => G.evidenceDefs.find((e) => e.id === id)?.name ?? id);
      G.ui?.showJournal(
        G.journalEntries,
        G.evidenceDefs,
        extra,
        solved?.id ?? null,
        roster.length,
        hints,
        deductionProgress(roster, found),
      );
      if (solved) G.ui?.toast(t('toast.identifiedGhost', { name: solved.name }));
    },
    onSettings: (s: Settings) => applySettings(s),
    onCopyCode: () => {
      const code = G.transport?.roomId ?? '';
      void navigator.clipboard?.writeText(code);
      G.ui?.toast(t('toast.inviteCodeCopied'));
    },
    onCopyLink: () => {
      // The link carries the way the host is connected as well as the room.
      // It used to carry only the room, so a friend who opened it looked
      // for the room on the other transport, where the host is not, and the
      // two of them never met.
      const params = new URLSearchParams(location.search);
      params.set('room', G.transport?.roomId ?? '');
      const link = location.origin + location.pathname + '?' + params.toString();
      void navigator.clipboard?.writeText(link);
      G.ui?.toast(t('toast.inviteLinkCopied'));
    },
    onClickWorld: () => {
      // Browsers only allow audio to start from a user gesture.
      void G.audio?.resume();
      // Remote voice streams may have been refused autoplay; retry them now.
      G.voice?.retryPlayback?.();
      if (G.phase === 'in_game') G.input.requestLock();
    },
  });
  G.ui = ui;

  // The floor plan is a tool, not a picture, so it is built once and follows
  // whichever level is loaded.
  const mapCanvas = document.getElementById('map-canvas');
  if (mapCanvas) G.map = new FloorPlanMap(mapCanvas as HTMLCanvasElement);
  G.thrown = new ThrownProps();

  ui.setLoading(6, t('loading.renderer'));
  const render = new RenderSystem();
  const override = new URLSearchParams(location.search).get('quality');
  const quality =
    override === 'low' ||
    override === 'medium' ||
    override === 'high' ||
    override === 'ultra'
      ? override
      : detectQuality();
  await render.init(canvas, quality);
  G.render = render;
  // The governor drives the renderer: it is the one thing that knows what the
  // frame costs and what the renderer may be asked to give up.
  governor = new AdaptiveQuality(render);

  // Physics (Rapier) loads at the first match start, not at boot: the menu
  // never steps it. See ensurePhysics() at the enterMatch funnel.

  ui.setLoading(34, t('loading.audio'));
  try {
    const audioMod = await import('./audio/index.js');
    const engine = audioMod.createAudioEngine();
    await engine.init();
    G.audio = engine;
    // The audio engine asks the physics world what stands between the listener
    // and a sound, so a voice through a wall is muffled and one in the same
    // room is not. Without this the directional audio has no walls in it.
    engine.setOcclusionProvider((from, to) => G.physics?.occlusion(from, to) ?? 0);
  } catch (err) {
    console.warn('[main] audio unavailable', err);
  }

  ui.setLoading(52, t('loading.environment'));
  await render.applyEnv('assets/hdri/moonless_golf_1k.hdr');

  ui.setLoading(70, t('loading.subsystems'));
  await loadOptionalModules();

  ui.setLoading(88, t('loading.location'));
  await buildMenuScene();

  ui.setLoading(96, t('loading.ready'));
  G.input.attach(canvas);
  G.input.onLockChange = (locked) => {
    if (G.phase === 'in_game') G.ui?.setLockHint(!locked);
  };
  window.addEventListener('resize', () => G.render?.resize());

  // Browsers only allow audio after a user gesture, and the first thing a player
  // touches is a menu button, not the canvas behind it.
  const unlockAudio = () => {
    void G.audio?.resume();
    G.audio?.setMasterVolume(G.ui?.settings.volume ?? 0.8);
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  ui.setLoading(100, t('loading.ready'));
  await sleep(320);
  ui.showMenu();

  const params = new URLSearchParams(location.search);
  const room = params.get('room');
  if (room) {
    ui.toast(t('toast.joiningRoom'));
    await joinRoom(room);
  }

  requestAnimationFrame(frame);
}

/**
 * Transport factory.
 *
 * Default is Trystero: direct WebRTC, no server to run. Passing ?relay=<ws-url> switches
 * to the relay in server/index.mjs, which is what CI uses so the multiplayer test does
 * not depend on public signalling relays being reachable.
 */
async function makeTransport(code: string, host: boolean): Promise<Transport> {
  const params = new URLSearchParams(location.search);
  const relay = params.get('relay');
  if (relay) {
    const ws = new WsTransport({
      url: relay,
      room: code,
      name: G.name,
      color: G.color,
      // The machine that opens a room is alone in it for a moment, and that
      // is right. The machine that joins one has to find it already there:
      // a code that names a room nobody is in names no room, and the relay
      // makes one on request, so a joiner would sit in a room of their own
      // for ever. The transport refuses that, and it can only refuse it if
      // it is told which of the two it is doing.
      opening: host,
    });
    // A relay that cannot be reached used to resolve exactly like one that
    // had been reached, so the player sat in a room that was never going to
    // happen and was told nothing. It fails out loud now.
    await new Promise<void>((resolve, reject) => {
      const off = ws.on('status', (s) => {
        if (s.state === 'connected') {
          off();
          resolve();
        } else if (s.state === 'failed') {
          off();
          reject(new Error(s.detail ?? t('menu.join.error.relayUnreachable')));
        }
      });
      // A runner with a full load on it can take a while to answer, and so
      // can a player on a slow connection. Six seconds was short enough to
      // fail a join that was about to work, and twenty was short enough to
      // fail one that had already worked on a loaded machine.
      setTimeout(() => {
        off();
        reject(new Error(t('menu.join.error.relayTimeout')));
      }, 60000);
    }).catch((err: unknown) => {
      // A join that failed left its socket open, so the relay held a
      // connection for a room nobody was ever going to be in.
      ws.close();
      throw err;
    });
    return ws;
  }
  // Trystero is loaded on first use, not at boot: it is a few hundred kB
  // of WebRTC plumbing the menu never needs. A chunk that fails to load
  // rejects exactly like an unreachable transport, into the same join
  // error the relay path produces — never a boot failure.
  const trystero = await import('./net/trystero-transport').catch(() => {
    throw new Error(t('menu.join.error.unreachable'));
  });
  return trystero.TrysteroTransport.create({
    baseRoomId: code.split('~')[0],
    joinRoomId: code,
    host,
    maxUsers: 4,
  });
}

async function loadOptionalModules(): Promise<void> {
  try {
    G.levelGen = (await import('./game/level/index.js')) as unknown as LevelApi;
  } catch (e: unknown) {
    console.warn('[main] no level module', e);
  }
  try {
    G.economyModule =
      (await import('./game/economy/index.js')) as unknown as EconomyModuleApi;
    G.economy = G.economyModule.createEconomy(loadWallet());
  } catch (e: unknown) {
    console.warn('[main] no economy module', e);
  }
  try {
    if (!G.economyModule) throw new Error('the economy module is unavailable');
    G.career = G.economyModule.loadCareer(localStorage);
  } catch (e: unknown) {
    console.warn('[main] no career record', e);
  }
  try {
    const botMod = (await import('./bot/index.js')) as unknown as {
      createBot(o: unknown): BotController;
      botName(i: number): string;
    };
    G.botFactory = botMod;
  } catch (e: unknown) {
    console.warn('[main] no bot module', e);
  }
  try {
    const propsMod = (await import('./game/props/index.js')) as unknown as {
      PROP_FACTORIES: Record<string, () => SpawnableProp>;
    };
    G.propFactories = propsMod.PROP_FACTORIES;
  } catch (e: unknown) {
    console.warn('[main] no props module', e);
  }
  try {
    G.voiceFactory = (await import('./game/voice/index.js')) as unknown as {
      createVoiceController(t: Transport): VoiceControllerLike;
    };
  } catch (e: unknown) {
    console.warn('[main] no voice module', e);
  }
  try {
    G.directorFactory = (await import('./game/audio-director/index.js')) as unknown as {
      createAudioDirector(a: unknown): DirectorLike;
    };
  } catch (e: unknown) {
    console.warn('[main] no audio director', e);
  }
  try {
    G.objectiveFactory = (await import('./game/objectives/index.js')) as unknown as {
      createObjectiveSystem(): ObjectiveSystemLike;
    };
  } catch (e: unknown) {
    console.warn('[main] no objectives module', e);
  }
  try {
    G.rulesModule =
      (await import('./game/rules/index.js')) as unknown as RulesModuleApi;
    applyDifficultyProfile();
  } catch (e: unknown) {
    console.warn('[main] no rules module', e);
  }
  try {
    G.contractFactory =
      (await import('./game/contracts/index.js')) as unknown as ContractModuleApi;
  } catch (e: unknown) {
    console.warn('[main] no contract generator', e);
  }
  try {
    G.ghostFactory = (await import('./game/ghosts/index.js')) as unknown as GhostApi;
  } catch (e: unknown) {
    console.warn('[main] no ghost module', e);
  }
  try {
    const data = (await import('./game/data/index.js')) as unknown as DataApi;
    G.dataModule = data;
    G.evidenceDefs = data.EVIDENCE_DEFS.map((e: { id: string; name: string }) => ({
      id: e.id,
      name: e.name,
    }));
    G.ghostDefs = data.GHOST_ROSTER.map((g) => ({ ...g }));
    G.ghostRoster = data.GHOST_ROSTER.map(
      (g: { id: string; name: string; evidence: string[]; difficulty: number }) => ({
        id: g.id,
        name: g.name,
        evidence: g.evidence,
        difficulty: g.difficulty,
      }),
    );
    G.toolCatalogue = data.TOOL_DEFS.map(
      (t: {
        id: string;
        name: string;
        description: string;
        price: number;
        maxCarry: number;
      }) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        price: t.price,
        maxCarry: t.maxCarry,
      }),
    );
    G.maps = data.MAP_SPECS.map(
      (m: { id: string; name: string; subtitle: string }) => ({
        id: m.id,
        name: m.name,
        subtitle: m.subtitle,
      }),
    );
    if (G.maps.length && !G.maps.some((m) => m.id === G.mapId)) {
      G.mapId = G.maps[0].id;
    }
  } catch (e: unknown) {
    console.warn('[main] no data module', e);
  }
}

/**
 * The wallet survives a reload, the way it does in the real game.
 *
 * Everything the shop sold is kept, not only the money: a tool that was bought
 * and an upgrade that was paid for are both part of the player's progress and
 * have to come back when the page is reloaded.
 */
function loadWallet(): EconomySnapshot {
  const module = G.economyModule;
  // The economy layer owns the stored form of the wallet, and with it the
  // one rule this call used to get wrong: a player with NO saved wallet is
  // a new player and is paid from their first night, while a wallet that
  // was saved before the game kept a list of paid nights cannot prove what
  // it was paid for. The two used to be the same thing here, and the first
  // night every new player ever won paid nothing: the host awarded it, the
  // report showed it, and the wallet refused it as a replay.
  if (module?.readStoredWallet) return module.readStoredWallet(localStorage, 250);
  // No economy module: the wallet cannot be restored, so it starts fresh.
  return {
    money: 250,
    owned: {},
    uses: {},
    upgrades: {},
    paidContracts: [],
    granted: [],
  };
}

function saveWallet(): void {
  const module = G.economyModule;
  if (!module?.writeStoredWallet || !G.economy) return;
  // The record carries the nights already paid for, so a reload in the
  // middle of a night cannot pay it twice, and the grant-once set, so a
  // reload cannot resurrect a granted tool that was sold. The economy layer
  // writes the record, so what is stored and what is read back cannot drift
  // apart.
  module.writeStoredWallet(localStorage, G.economy);
}

/**
 * Write the career record down, the way the wallet is written.
 *
 * A record that cannot be written is still the one in memory: the player
 * keeps their night rather than losing it to a full or blocked store.
 */
function saveCareerRecord(): void {
  if (!G.career || !G.economyModule?.saveCareer) return;
  try {
    G.economyModule.saveCareer(G.career, localStorage);
  } catch {
    /* storage may be unavailable */
  }
}

/**
 * The career record screen: every night on the record, as the economy
 * module's voice layer writes it.
 *
 * The record is the module's and the screen only lays it out, so main asks
 * the module for the sentences and hands the model over. Without a record
 * there is nothing to show, and the click is a no-op.
 */
function openCareer(): void {
  const career = G.career;
  const mod = G.economyModule;
  if (!career || !mod) return;
  G.ui?.showCareer({
    title: t('career.title'),
    eyebrow: t('career.eyebrow'),
    headline: mod.careerHeadline(career),
    journal: mod.careerJournal(career),
    ghostsHtml: mod.careerGhostsHtml(career),
    total: mod.careerTotal(career),
  });
}

/**
 * Queue a sound the investigator hears where they are standing.
 *
 * The sounds of a night are not all made by the player: the van door, the
 * radio in the truck and the bell over the school are things that happen to
 * them. The director plays one queued moment per frame.
 */
function cueSound(kind: string): void {
  G.localSounds.push({ kind });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/* --------------------------------------------------------------- session */

async function createRoom(solo: boolean): Promise<void> {
  const base = makeRoomCode();
  G.ui?.setBusy(true);
  try {
    const transport = await makeTransport(base, true);
    G.transport = transport;
    G.selfId = transport.selfId;
    startSession(transport);
    G.ui?.setBusy(false);
    G.ui?.toast(solo ? t('toast.soloStarted') : t('toast.roomCreated'));
  } catch (err) {
    console.error('[main] create room failed', err);
    G.ui?.setBusy(false);
    G.ui?.toast(t('toast.couldNotCreateRoom'));
  }
}

async function joinRoom(code: string): Promise<void> {
  try {
    const transport = await makeTransport(code, false);
    G.transport = transport;
    G.selfId = transport.selfId;
    startSession(transport);
    G.ui?.setBusy(false);
  } catch (err) {
    console.error('[main] join failed', err);
    const message =
      err instanceof Error && err.message
        ? err.message
        : t('menu.join.error.unreachable');
    G.ui?.setJoinError(message);
    G.ui?.setBusy(false);
    G.ui?.toast(t('toast.couldNotJoinRoom'));
  }
}

function startSession(transport: Transport): void {
  // A connection that dies has to say so.
  //
  // The player used to be left in a room that was never going to happen, with
  // nothing to say and nothing to do about it.
  transport.on('status', (s) => {
    if (s.state !== 'failed' && s.state !== 'closed') return;
    // A contract that is still running is worth a warning. Leaving a
    // contract on purpose is not a disconnection.
    if (G.phase !== 'in_game' && G.phase !== 'lobby') return;
    // The room can be had again. The machine comes back under the same
    // player id and the room tells it where the contract is, so a dropped
    // connection does not end the night. The warning is for the case where
    // the room cannot be had again.
    void G.session?.reconnect().catch((err: unknown) => {
      console.warn('[main] could not rejoin the room', err);
      G.ui?.setLobbyError(t('lobby.error.connectionLost'));
      G.ui?.toast(t('toast.connectionLost'));
    });
  });
  // The voice channel follows the room, so joining the room joins the channel.
  G.voice = G.voiceFactory ? G.voiceFactory.createVoiceController(transport) : null;
  if (G.voice) {
    G.voice.onStatus((state) => {
      if (state === 'live') G.ui?.toast(t('toast.microphoneLive'));
      else if (state === 'denied') G.ui?.toast(t('toast.microphoneBlocked'));
    });
    // A peer's voice link died. The net layer already guarantees this
    // fires once per episode, so no debounce lives here.
    G.voice.onPeerLinkFailed?.((peerId, reason) => {
      const name =
        G.session?.match.players[peerId]?.name ?? t('toast.voiceReason.teammate');
      const why = t(
        reason === 'offer-unanswered'
          ? 'toast.voiceReason.offerUnanswered'
          : 'toast.voiceReason.connectionFailed',
      );
      G.ui?.toast(t('toast.voiceLinkFailed', { name, reason: why }));
    });
    void G.voice.enable().catch(() => undefined);
  }
  G.session = new GameSession(
    transport,
    {
      // The room says what the network is doing when it changes, so a night
      // played over a struggling connection says so rather than pretending.
      onNet: (status) => {
        if (status.stale) G.ui?.toast(t('toast.connectionStruggling'));
        else if (status.congested) G.ui?.toast(t('toast.connectionBackedUp'));
      },
      onState: (state) => {
        G.objective = state.objective?.label ?? t('hud.objective.default');
        // The host chose the objective, so every client must use the same one.
        if (state.objective?.kind) {
          G.objectiveKind = state.objective.kind as ObjectiveKind;
        }
        // The tier the room is playing by.
        //
        // The host chose it, so the host keeps it: its own state comes back to
        // it, and the tier in that state is the one it chose - but a state that
        // named another tier would be the room handing it one it never agreed
        // to. A client takes the tier the room is playing by, because the ghost
        // runs on the host's tier and a client on another tier would burn its
        // consumables at a different rate and read the rules by different
        // numbers.
        if (
          !G.transport?.isHost &&
          state.difficulty &&
          state.difficulty !== G.difficulty &&
          (state.difficulty === 'easy' ||
            state.difficulty === 'medium' ||
            state.difficulty === 'insane' ||
            state.difficulty === 'challenge')
        ) {
          G.difficulty = state.difficulty;
          applyDifficultyProfile();
        }
        // The building the night is played in, told by the same state that tells
        // the client the night has started: a client that kept its own choice
        // would rebuild a different building from the host's seed.
        if (
          !G.transport?.isHost &&
          state.mapId &&
          G.maps.some((m) => m.id === state.mapId)
        ) {
          G.mapId = state.mapId;
        }
        G.journalEntries = state.journal ?? [];
        refreshLobby();
        if (state.phase === 'in_game' && G.phase !== 'in_game') {
          // A client rebuilds the host's level deterministically from the shared seed.
          void enterMatch(state.mapId, state.seed);
        }
        // The host ends the contract and publishes the result, so every
        // machine reads the same outcome off the same state. The machine that
        // asks for the outcome does not get to decide it.
        if (state.phase === 'post_game' && G.phase !== 'post_game') {
          // The payout travels with the state as well as in its own message,
          // so a machine that hears one and not the other is still paid once.
          if (state.payout) {
            G.payout = state.payout;
            applyPayout(state.payout);
          }
          void finishMatch(
            state.outcome ?? 'loss',
            state.resultReason ?? t('results.reason.over'),
          );
        }
      },
      onJournal: (entries) => {
        G.journalEntries = entries;
      },
      onPayout: (payout) => {
        // The host published the split; this machine takes the share that
        // belongs to it and nobody else's. A payout left over from an earlier
        // contract is not this night's, so it is not kept as this night's.
        if (payout.contractId === contractIdOf()) G.payout = payout;
        applyPayout(payout);
      },
      onEvent: (event) => {
        if (G.pendingEvents.length < 64) G.pendingEvents.push(event);
        // The event was raised on this machine, so it is shown here rather than
        // waiting for the snapshot to come back around.
        handleWorldEvents([event]);
        // Somebody died. This is how the ghost says so.
        //
        // The snapshot carries the dead flag of the player who is reading that
        // same snapshot, so waiting for it meant the investigator never fell
        // over: in a game of one the ghost could take you and nothing at all
        // happened.
        if (event.kind === 'playerDeath') {
          const who = typeof event.id === 'string' ? event.id : null;
          // The host is the only machine that hears every death, and the award
          // is split by who was still standing, so the list lives here.
          if (who) G.deadPlayers.add(who);
          if (who === G.selfId) {
            killLocalPlayer();
            return;
          }
          const bot = G.bots.find((b) => b.id === who);
          if (bot) {
            bot.state.dead = true;
            // Permadeath: a bot has no sender path to tell the host - it is
            // host-side already - so the host ends a Challenge night here,
            // through the same finishMatch loss the human permadeath act
            // takes. finishMatch dedupes on phase. On every other tier the
            // bot simply stays dead and the night continues, as before.
            if (G.transport?.isHost && G.profile?.permadeath && G.phase === 'in_game') {
              void finishMatch('loss', t('results.reason.caughtLast'));
            }
          }
          return;
        }
        // Some objectives are completed by an act rather than by evidence.
        // Producers stamp the actor on the event (WorldEvent.id: equipment
        // ctx playerId for photograph, the recorded lighter for smudge
        // expiry, the validated sender for a remote smudge act). A stamped
        // id that names a known player corroborates THAT actor directly;
        // the nearest-player derivation below remains only for unstamped
        // legacy emits. The booleans stay for this machine's own
        // objectiveComplete; the sets are what the host trusts from another
        // machine in onAct.
        const stampedActor = (): string | null => {
          const id =
            typeof event.id === 'string' && event.id.length > 0 ? event.id : null;
          if (!id) return null;
          if (id === G.selfId || G.bots.some((b) => b.id === id)) return id;
          return G.session?.remotePoses()[id] ? id : null;
        };
        const nearestActorTo = (target: Vec3, maxDist: number): string | null => {
          let best: string | null = null;
          let bestDist = maxDist;
          const consider = (id: string, pos: Vec3 | undefined): void => {
            if (!pos) return;
            const d = Math.hypot(pos.x - target.x, pos.z - target.z);
            if (d <= bestDist) {
              best = id;
              bestDist = d;
            }
          };
          consider(G.selfId, G.player?.position);
          for (const bot of G.bots) consider(bot.id, bot.state.pos);
          for (const [id, pose] of Object.entries(G.session?.remotePoses() ?? {})) {
            consider(id, pose);
          }
          return best;
        };
        if (event.kind === 'photograph') {
          G.objectivePhotographed = true;
          // 11 m is BASE_RANGE.camera (src/game/equipment/upgrades.ts:154),
          // the range the camera fired within (equipment/system.ts:746).
          if (event.pos) {
            const actor = event.id ? stampedActor() : nearestActorTo(event.pos, 11);
            if (actor) G.photographedBy.add(actor);
          }
          // The ghost was in front of the camera. A ghost that vanishes when
          // it is filmed does so here, on the machine that runs the ghost.
          G.ghost?.noteFilmed?.();
        } else if (event.kind === 'smudge') {
          const ghost = G.ghostState?.pos;
          if (
            ghost &&
            event.pos &&
            Math.hypot(ghost.x - event.pos.x, ghost.z - event.pos.z) < 6
          ) {
            G.objectiveSmudged = true;
            const actor = event.id ? stampedActor() : nearestActorTo(event.pos, 6);
            if (actor) G.smudgedBy.add(actor);
          }
        }

        // A raised crucifix only protects the investigator who raised it if the
        // ghost can hear about it, and the ghost lives on the host.
        if (event.kind === 'crucifix' && event.pos && !G.transport?.isHost) {
          G.transport?.send('all', {
            t: 'act',
            kind: 'crucifix',
            payload: {
              pos: event.pos,
              radius: G.equipment?.protectionRadius ?? 4,
            },
          });
        }

        // The objective makes itself known when the investigator is close.
        // The hint is for the investigator who is near it, not for the whole room.
        if (event.kind === 'objectiveHint' && event.pos && G.player) {
          const near = Math.hypot(
            event.pos.x - G.player.position.x,
            event.pos.z - G.player.position.z,
          );
          if (near < 8) G.ui?.toast(t('toast.somethingClose'));
        }

        // A tell the player actually witnessed is evidence.
        const witnessed = TELL_EVIDENCE[event.kind];
        // A ghost leaves only the evidence its own roster gives it. The tell
        // was written for any ghost near a light, so a ghost that cannot leave
        // that reading was ruled out by a reading it never left.
        const tellGhost = (event.data as { ghost?: string } | undefined)?.ghost;
        const canLeave =
          !witnessed ||
          (G.ghostState?.evidence
            ? G.ghostState.evidence.includes(witnessed)
            : !tellGhost ||
              G.ghostRoster.some(
                (g) => g.id === tellGhost && g.evidence.includes(witnessed),
              ));
        if (witnessed && canLeave) {
          spawnWitnessProp(event.kind, event.pos);
          // The marks the ghost leaves in the world, beside its props.
          if (event.kind === 'ghostEvent') {
            const type = (event.data as { type?: string } | undefined)?.type;
            if (type === 'writing') spawnEvidenceDecal('writing', event.pos);
          }
          if (event.kind === 'freeze') spawnEvidenceDecal('freezing', event.pos);
          const pos = event.pos ?? G.ghostState?.pos;
          const near =
            !pos ||
            !G.player ||
            Math.hypot(pos.x - G.player.position.x, pos.z - G.player.position.z) < 7;
          if (near) {
            // The reading has to reach the host, which owns the journal: a
            // broadcast never echoes back to its sender, so the witness records
            // it here as well. Without the broadcast a reading a client
            // witnessed never reached the board and the next state wiped it.
            G.transport?.send('all', {
              t: 'evidence',
              id: witnessed,
              tool: TELL_TOOL[event.kind] ?? 'dots',
              value: 1,
            });
            G.session?.recordEvidence(
              witnessed,
              TELL_TOOL[event.kind] ?? 'dots',
              1,
              G.selfId,
            );
            G.ui?.toast(t('toast.sawIt', { what: witnessed }));
          }
        }
        // A death is applied where the event arrives, not here: the host never
        // receives its own snapshot, and the snapshot's own events never carried
        // a death anyway.
      },
      onEvidence: () => {
        // The reading is on the board. When the readings leave one ghost, the
        // board offers to submit it, and the contract is won when an
        // investigator says so rather than when the board notices.
        if (!G.transport?.isHost) return;
        if (G.phase !== 'in_game') return;
        if (G.objectiveKind !== 'identify') return;
        const solved = identifyGhost(G.ghostRoster, G.journalEntries);
        if (solved) {
          G.ui?.toast(t('toast.boardNames', { name: solved.name }));
        }
      },
      onAct: (from, kind, payload) => {
        // Host-side validation for network acts: numbers must be finite, and a
        // position must be where the host already believes the sender stands
        // (their published pose), within what they could have moved since.
        const finiteVec = (p: unknown): p is Vec3 => {
          if (!p || typeof p !== 'object') return false;
          const v = p as Vec3;
          return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
        };
        const senderPose = (id: string): { pos: Vec3; slack: number } | null => {
          if (id === G.selfId) {
            const here = G.player?.position;
            return here ? { pos: here, slack: 0 } : null;
          }
          const pose = G.session?.remotePoses()[id];
          if (!pose) return null;
          // Slack, sourced: top speed is the sprint speed 4.6 m/s
          // (CONFIG.player.sprintSpeed, src/core/config.ts:19) times the pose
          // age plus one second of transit, plus a 2 m placement margin
          // (tools are used at the sender feet; poses sample at 30 Hz).
          return { pos: pose, slack: 4.6 * (pose.age / 1000 + 1) + 2 };
        };
        const nearSender = (id: string, pos: Vec3): boolean => {
          const known = senderPose(id);
          // No pose yet is not proof of cheating: the host simply has not
          // heard from this machine since it joined (poses sample at 30 Hz,
          // but a runner at a frame a second may not have delivered one when
          // the first act arrives). Accept the act's own position; the
          // distance check below still applies once a pose is known.
          if (!known) return true;
          return (
            Math.hypot(pos.x - known.pos.x, pos.y - known.pos.y, pos.z - known.pos.z) <=
            known.slack
          );
        };
        const reject = (what: string): void => {
          console.warn('[host] rejected ' + what + ' act from ' + from);
        };
        const clampNum = (v: number, max: number): number =>
          Math.min(Math.max(v, 0), max);
        if (kind === 'objective') {
          // The investigator who carried the bone out of the building knows the
          // objective is done, but the host owns the outcome and the money, so
          // the news travels there and the host ends the contract.
          const act = payload as { state?: string } | undefined;
          if (!G.transport?.isHost) return;
          if (G.phase !== 'in_game') return;
          // The identify has its own act: it is won by naming the ghost, and
          // it must not be won by a machine that says so.
          if (G.objectiveKind === 'identify') return;
          if (act?.state === 'done' || act?.state === 'lost') {
            // Only the carrier may end the night this way. The host objectives
            // system only ever records this machine as carrier (pickup is
            // self-only at the KeyE handler, and no objectivePickup event is
            // consumed here), so a remote carrier is corroborated physically:
            // host-known pose at the delivery point for the carry kinds, or
            // the host-observed completion facts for photo/smudge.
            let corroborated =
              from === G.selfId || from === (G.objectives?.carrierId ?? null);
            if (!corroborated && act.state === 'done') {
              const pose = senderPose(from);
              const van = G.level?.spawnPoints[0];
              const ghostPos = G.ghostState?.pos;
              if (
                pose &&
                van &&
                (G.objectiveKind === 'bone' ||
                  G.objectiveKind === 'urn' ||
                  G.objectiveKind === 'relic' ||
                  G.objectiveKind === 'escape')
              ) {
                // 2.5 m is VAN_RADIUS (src/game/objectives/system.ts:147), the
                // same delivery radius objectiveComplete uses.
                corroborated =
                  Math.hypot(pose.pos.x - van.x, pose.pos.z - van.z) <=
                  2.5 + pose.slack;
              } else if (pose && ghostPos && G.objectiveKind === 'photo') {
                // 11 m is BASE_RANGE.camera (src/game/equipment/upgrades.ts:154).
                // Set membership is actor-scoped (nearest player to the ghost
                // at the shutter moment, derived in handleWorldEvents); the
                // boolean alone would let anyone claim after any photograph.
                corroborated =
                  G.photographedBy.has(from) ||
                  Math.hypot(pose.pos.x - ghostPos.x, pose.pos.z - ghostPos.z) <=
                    11 + pose.slack;
              } else if (pose && ghostPos && G.objectiveKind === 'smudge') {
                // 6 m is the distance the smudge completion flag already uses
                // in handleWorldEvents above.
                corroborated =
                  G.smudgedBy.has(from) ||
                  Math.hypot(
                    pose.pos.x - ghostPos.x,
                    pose.pos.y - ghostPos.y,
                    pose.pos.z - ghostPos.z,
                  ) <=
                    6 + pose.slack;
              }
            }
            if (!corroborated && act.state === 'lost') {
              corroborated = G.objectives?.destroyed() === true;
            }
            if (!corroborated) {
              reject('objective ' + act.state);
              return;
            }
          } else {
            return;
          }
          if (act?.state === 'done') {
            void finishMatch('win', objectiveWonText());
          } else if (act?.state === 'lost') {
            void finishMatch('loss', t('results.reason.objectiveLost'));
          }
          return;
        }
        if (kind === 'permadeath') {
          // Permadeath: the investigator who was caught is out for the night.
          // The host ends the contract for everyone, so the news travels there
          // rather than one machine declaring the night over on its own.
          if (!G.transport?.isHost) return;
          if (G.phase !== 'in_game') return;
          // Only a sender the host already believes dead may end the night:
          // a playerDeath the host ghost raised (deadPlayers, onEvent), the
          // published dead pose, or this machine dead.
          const believedDead =
            G.deadPlayers.has(from) ||
            G.session?.remotePoses()[from]?.dead === true ||
            (from === G.selfId && G.player?.dead === true);
          if (!believedDead) {
            reject('permadeath');
            return;
          }
          void finishMatch('loss', t('results.reason.caughtLast'));
          return;
        }
        if (kind === 'identify') {
          // Somebody submitted the ghost. The ghost lives on the host, so the
          // host ends the contract and publishes the result.
          //
          // The machine that submitted the name hears the act echoed back to
          // itself, and it used to end its own contract when it did: it showed
          // a win that the host had not agreed to, and it paid itself the
          // whole award. The host decides, and everybody reads the outcome off
          // the state it publishes.
          const ghostId = (payload as { ghostId?: string } | undefined)?.ghostId;
          console.info('[umbra] identify act', ghostId, 'phase', G.phase);
          if (!G.transport?.isHost) return;
          if (typeof ghostId !== 'string') return;
          if (G.phase !== 'in_game') return;
          // The ghost in the building is the one that counts: the board can
          // narrow to a ghost that is not in this house, and the results must
          // not say so.
          const real = G.session?.match.ghostId;
          if (real && real !== ghostId) {
            G.ui?.toast(t('toast.notTheGhost'));
            return;
          }
          const name = G.ghostRoster.find((g) => g.id === ghostId)?.name;
          void finishMatch(
            'win',
            name
              ? t('results.reason.identified', { name })
              : t('results.reason.identifiedUnknown'),
          );
          return;
        }
        if (kind === 'saltScatter') {
          // The host says the ghost walked over this pile.
          const act = payload as { pos?: Vec3 } | undefined;
          // Finite only, no pose check: the sender here is the host ghost
          // context reporting a pile it scattered, so the pile position is
          // legitimately far from any player pose.
          if (!finiteVec(act?.pos)) {
            reject('saltScatter');
            return;
          }
          G.equipment?.scatterSaltAt?.(act.pos);
          G.session?.emit({ kind: 'saltBreak', pos: act.pos });
          return;
        }
        // The ghost is simulated on the host, so an act by another investigator has
        // to be applied here rather than on the machine that raised it.
        if (!G.transport?.isHost) return;
        if (from === G.selfId) return;

        if (kind === 'crucifix') {
          const act = payload as
            { pos?: Vec3; radius?: number; down?: boolean } | undefined;
          // The investigator's crucifix burned down near the ghost: the spot it
          // held is not held any more, and a host that goes on protecting it
          // holds the ghost off with a tool that was put away minutes ago.
          if (act?.down) {
            dropRemoteCrucifix(from);
            return;
          }
          if (!finiteVec(act?.pos) || !nearSender(from, act.pos)) {
            reject('crucifix');
            return;
          }
          if (act.radius !== undefined && !Number.isFinite(act.radius)) {
            reject('crucifix');
            return;
          }
          // A fresh raise is a fresh crucifix: the old one is gone.
          dropRemoteCrucifix(from);
          // Radius ceiling, sourced: base 4 m (CRUCIFIX_BASE_RADIUS,
          // equipment/upgrades.ts:180) plus the full track at level 5:
          // per-level 0.5 m x 4 plus (0.5 + 0.5 finale merged) = 3 m
          // (TRACK_LENGTH 5, economy/upgrades.ts:116; track :191-192;
          // mergeEffects sums same-kind deltas, :245-259). Total 7 m.
          G.remoteCrucifix.push({
            pos: act.pos,
            radius: act.radius === undefined ? 4 : clampNum(act.radius, 7),
            by: from,
          });
          return;
        }
        if (kind === 'smudge') {
          const act = payload as { pos?: Vec3; seconds?: number } | undefined;
          if (!finiteVec(act?.pos) || !nearSender(from, act.pos)) {
            reject('smudge');
            return;
          }
          if (act.seconds !== undefined && !Number.isFinite(act.seconds)) {
            reject('smudge');
            return;
          }
          // Seconds ceiling, sourced: base 60 s (SMUDGE_BASE_BURN,
          // equipment/upgrades.ts:182) plus the full track at level 5:
          // 12 s x 4 plus (12 + 12 finale merged) = 72 s, i.e. a 132 s stat
          // maximum (economy/upgrades.ts:196-197; mergeEffects sums, :245-259).
          // The wire value is consumableLifetime(stat) = stat / itemDecay
          // (src/game/rules/difficulty.ts:460-461), so the ceiling is
          // tier-aware: 132 / max(0.05, decay) at the host difficulty
          // (G.difficulty via currentTier()). Easy guests (decay 0.75,
          // difficulty.ts:139) legitimately send up to 176 s; with no tier
          // loaded, 176 (132 / 0.75) is the hard ceiling.
          const smudgeMaxSeconds = ((): number => {
            const decay = currentTier()?.itemDecay;
            return decay !== undefined && Number.isFinite(decay) && decay > 0
              ? 132 / Math.max(0.05, decay)
              : 176;
          })();
          G.ghostFactory?.applySmudge?.(
            G.ghost as never,
            act.pos,
            act.seconds === undefined ? 6 : clampNum(act.seconds, smudgeMaxSeconds),
          );
          // Everyone should see the smoke, not only the investigator who lit it.
          G.session?.emit({ kind: 'smudge', pos: act.pos, id: from });
        } else if (kind === 'salt') {
          const act = payload as { pos?: Vec3; radius?: number } | undefined;
          if (!finiteVec(act?.pos) || !nearSender(from, act.pos)) {
            reject('salt');
            return;
          }
          if (act.radius !== undefined && !Number.isFinite(act.radius)) {
            reject('salt');
            return;
          }
          // Radius ceiling, sourced: 1.2 m base coverage + 0.8 m/kg
          // (equipment/system.ts:152-155) at the maximum salt amount:
          // 0.5 kg base (equipment/upgrades.ts:174) + 0.15 x 4 + (0.15 +
          // 0.25 finale merged) = 1.5 kg (economy/upgrades.ts:166-167;
          // mergeEffects sums, :245-259), i.e. 1.2 + 1.0 x 0.8 = 2 m.
          G.remoteSalt.push({
            pos: act.pos,
            radius: act.radius === undefined ? 1.2 : clampNum(act.radius, 2),
          });
        }
      },
      onChat: (id, text) => G.ui?.chat(id, text),
      onPlayersChanged: (players) => {
        // The board and the chat say who spoke, and the lobby is closed during a
        // contract, so the names have to come from here.
        G.ui?.setPlayerNames(players);
        refreshLobby();
      },
      onSnapshot: (players, ghost, events) => {
        // The frame the host publishes with no ghost in it still clears the one
        // a client was drawing, so the next beat does not leave it standing.
        G.ghostState = ghost;
        // The host raised these events itself and has already handled them through
        // onEvent, so replaying them here would play every sound twice.
        if (events && !G.transport?.isHost) {
          for (const ev of events) {
            if (G.pendingEvents.length < 64) G.pendingEvents.push(ev);
          }
          handleWorldEvents(events);
        }
        for (const p of players) {
          // Bots arrive through the snapshot rather than through peer state.
          if (p.id !== G.selfId) {
            const existed = G.avatars.has(p.id);
            const a = ensureAvatar(p.id);
            if (!existed) {
              const info = G.session?.match.players[p.id];
              if (info) a.setIdentity(info.name, info.color);
            }
            a.setTarget(p.pos.x, p.pos.y, p.pos.z, p.yaw);
            a.setDead(p.dead);
            a.setVisible(true);
            a.setCarrying(p.carrying ?? null);
          }
          if (p.dead && G.player && p.id === G.selfId && !G.player.dead) {
            killLocalPlayer();
          }
        }
      },
    },
    {
      // The host names the night; a caller can fix it for deterministic tests
      // and capture with ?seed=N. The seed is published in the state, so the
      // same night is the same building on every machine.
      seed: sessionSeed(),
    },
  );

  // The tier is the room's: the owner picks it in the lobby and every machine
  // plays by it, so the state the room publishes has to name it. The owner
  // names it before anybody reads the state, or a client reads the default
  // and plays the wrong rules.
  G.session?.setDifficulty(G.difficulty);

  transport.on('peer-join', ({ id }) => {
    transport.send(id, { t: 'hello', name: G.name, color: G.color });
    if (G.session && transport.isHost) {
      G.session.match.players[id] = {
        id,
        name: t('common.player.defaultName'),
        color: '#8fa3b8',
        isHost: false,
        isBot: false,
        ready: false,
      };
      G.session.publishState();
    }
  });
  transport.on('self-change', ({ id }) => {
    // The relay can count this machine as gone and give it a new id. The
    // wallet, the journal and the split are all keyed by that id, so the
    // game has to know the new one.
    G.selfId = id;
  });
  transport.on('peer-leave', ({ id }) => {
    G.avatars.get(id)?.dispose();
    G.avatars.delete(id);
    // The investigator is gone, and so is the crucifix they were holding.
    dropRemoteCrucifix(id);

    // The host owns the simulation. When the host leaves, the room's next
    // peer takes the room over and the contract carries on: the ghost, the
    // journal and the objective all move to the new host. The contract used
    // to end there, which is a fine thing for a game and a poor thing for a
    // night four people were in the middle of.
    const wasHost = G.session?.match.players[id]?.isHost;
    if (wasHost && G.phase === 'in_game') {
      if (G.transport?.isHost) takeOverContract(id);
      else G.ui?.toast(t('toast.hostLeft'));
    } else if (wasHost) {
      // The host left before the night began. Nobody is left who can start
      // the contract as the room was set up, and the player has to be told:
      // the room used to sit there with no way to begin and no reason why.
      // The next peer takes the room over, so the host-left line is also the
      // hand-over told in the lobby.
      G.ui?.setLobbyError(t('toast.hostLeft'));
    }
    // Drop the investigator from the roster so the lobby stays accurate.
    if (G.session && G.session.match.players[id]) {
      delete G.session.match.players[id];
      G.session.publishState();
    }
    refreshLobby();
  });
  transport.onUserValue(POSE_KEY, (id) => {
    if (id === G.selfId) return;
    ensureAvatar(id);
  });

  // The host is an investigator too: register it in the room straight away.
  if (transport.isHost && G.session) {
    G.session.match.players[G.selfId] = {
      id: G.selfId,
      name: G.name || t('common.player.defaultName'),
      color: G.color,
      isHost: true,
      isBot: false,
      ready: true,
    };
    G.session.publishState();
  }

  transport.send('all', { t: 'hello', name: G.name, color: G.color });
  refreshLobby();
}

function ensureAvatar(id: string): RemoteAvatar {
  let a = G.avatars.get(id);
  if (!a) {
    a = new RemoteAvatar(0x8fa3b8, t('common.player.defaultName'));
    a.group.visible = false;
    G.render?.scene.add(a.group);
    G.avatars.set(id, a);
  }
  return a;
}

function refreshLobby(): void {
  if (!G.transport || !G.session) return;
  // During a match the lobby is replaced by the HUD.
  if (G.phase === 'in_game' || G.phase === 'post_game') return;
  const maps = listMaps();
  const speaking = new Set(
    (G.voice?.peers ?? []).filter((p) => p.talking).map((p) => p.id),
  );
  G.ui?.showLobby(
    G.transport.roomId,
    G.session.match.players,
    G.transport.isHost,
    maps,
    speaking,
    // The tier says what the night is: the lobby shows the rule the
    // investigators are playing by, not just its name.
    G.profile?.description,
  );
  const mapSel = document.getElementById('lobby-map') as HTMLSelectElement | null;
  if (mapSel) {
    mapSel.value = G.mapId;
    mapSel.onchange = () => {
      G.mapId = mapSel.value;
    };
  }
  const objSel = document.getElementById('lobby-objective') as HTMLSelectElement | null;
  if (objSel) {
    refreshObjectiveOptions();
    objSel.onchange = () => {
      G.objectiveKind = objSel.value as ObjectiveKind;
    };
  }
  const diffSel = document.getElementById('lobby-diff') as HTMLSelectElement | null;
  if (diffSel) {
    refreshTierOptions(diffSel);
    diffSel.value = G.difficulty;
    // The owner picks the tier. The other machines are told which tier it is,
    // so the pick is the owner's and nobody else's.
    diffSel.disabled = !G.transport.isHost;
    diffSel.onchange = () => {
      G.difficulty = diffSel.value as typeof G.difficulty;
      applyDifficultyProfile();
      // The room is told, so every machine plays by the tier the owner chose.
      G.session?.setDifficulty(G.difficulty);
      // A harder tier changes which contracts are on offer.
      refreshObjectiveOptions();
    };
  }
}

/**
 * The contracts on offer.
 *
 * The tier decides which contracts a team can take, and the pool says so. The
 * lobby ignored it and offered every objective at every tier, so the harder
 * contracts carried the ones the rules meant to keep out of them.
 */
let objectiveOptionsSignature = '';
function refreshObjectiveOptions(): void {
  const objSel = document.getElementById('lobby-objective') as HTMLSelectElement | null;
  if (!objSel) return;
  const pool = objectivePool(G.difficulty);
  const host = G.transport?.isHost ?? false;
  // The host chooses the contract. On the other machines it is the host's
  // choice that is shown, even when it is not one the local tier allows.
  const kinds =
    host || pool.includes(G.objectiveKind) ? pool : [...pool, G.objectiveKind];
  const signature = kinds.join('|');
  if (signature !== objectiveOptionsSignature) {
    objectiveOptionsSignature = signature;
    objSel.innerHTML = '';
    for (const kind of kinds) {
      const o = document.createElement('option');
      o.value = kind;
      o.textContent = OBJECTIVE_LABELS[kind];
      objSel.appendChild(o);
    }
  }
  // A tier that no longer allows the chosen contract takes it back.
  if (host && !pool.includes(G.objectiveKind)) {
    G.objectiveKind = pool[0] ?? 'identify';
  }
  objSel.value = G.objectiveKind;
}

/**
 * The tiers on offer.
 *
 * The rules table owns the tier names, so the lobby is rebuilt from it rather
 * than reading a list the page kept, which could say another thing.
 */
let tierOptionsSignature = '';
function refreshTierOptions(sel: HTMLSelectElement): void {
  const options = G.rulesModule?.tierOptions?.() ?? [];
  // Without the rules module there is no table to read the tiers out of.
  if (options.length === 0) return;
  const signature = options.map((o) => o.value + ':' + o.label).join('|');
  if (signature !== tierOptionsSignature) {
    tierOptionsSignature = signature;
    sel.innerHTML = '';
    for (const option of options) {
      const o = document.createElement('option');
      o.value = option.value;
      o.textContent = option.label;
      sel.appendChild(o);
    }
  }
}

/**
 * The locations on offer. Read from the authored map table when the data module is
 * available, with a small fallback so the lobby is never empty.
 */
/**
 * Re-read the difficulty profile. The rules module is loaded asynchronously, so the
 * profile is refreshed whenever the difficulty changes rather than captured once.
 */
function applyDifficultyProfile(): void {
  try {
    G.profile = G.rulesModule?.getDifficultyProfile(G.difficulty) ?? null;
  } catch (e: unknown) {
    console.warn('[main] difficulty profile unavailable', e);
  }
}

/**
 * Build the location that sits behind the menu.
 *
 * A washed-out environment image reads as a stock gradient; a dark corridor with the
 * torch off reads as the game it is. The camera drifts slowly down it.
 */
async function buildMenuScene(): Promise<void> {
  if (!G.levelGen || !G.render) return;
  try {
    const data = (G.dataModule ??
      (await import('./game/data/index.js'))) as unknown as {
      MAP_SPECS: { id: string; name: string; subtitle: string; spec?: unknown }[];
    };
    const first = data.MAP_SPECS[0];
    if (!first) return;
    const spec = first.spec ?? first;
    // The menu's building is a preview of a place, not the night. It is
    // built from the seed the level layer names, so the menu and the
    // contract cannot call the same seed by different names.
    const level = G.levelGen.generateLevel(spec, G.levelGen.MENU_LEVEL_SEED);
    if (G.menuLevel) {
      G.render.scene.remove(G.menuLevel.group);
      G.menuLevel.materials?.dispose();
    }
    G.menuLevel = level;
    G.menuMapId = first.id;
    G.render.scene.add(level.group);
    level.group.traverse((obj) => {
      const mesh = obj as { isMesh?: boolean; castShadow?: boolean };
      if (mesh.isMesh) mesh.castShadow = false;
    });
    // Frame the menu shot from the level itself: the largest ground-floor
    // room that has a practical, from the corner farthest from its doors,
    // aimed across the room at its centre. The old placement sat the
    // camera at the room centre, directly under its pendant, so the lamp
    // filled the top of the frame cropped and the room sat in void.
    const lit = level.rooms.filter((r) => {
      const rect = r.rect;
      if (!rect || r.floor !== 0) return false;
      return (level.practicals ?? []).some(
        (p) =>
          p.pos.x >= rect.minX - 0.3 &&
          p.pos.x <= rect.maxX + 0.3 &&
          p.pos.z >= rect.minZ - 0.3 &&
          p.pos.z <= rect.maxZ + 0.3,
      );
    });
    const pool = lit.length > 0 ? lit : level.rooms;
    const room = pool.reduce<(typeof pool)[number] | undefined>((best, r) => {
      if (!best) return r;
      const area = (x: (typeof pool)[number]) =>
        ((x.rect?.maxX ?? 0) - (x.rect?.minX ?? 0)) *
        ((x.rect?.maxZ ?? 0) - (x.rect?.minZ ?? 0));
      return area(r) > area(best) ? r : best;
    }, undefined);
    if (room?.rect) {
      const baseY = room.baseY ?? 0;
      const corners = [
        { x: room.rect.minX + 0.7, z: room.rect.minZ + 0.7 },
        { x: room.rect.minX + 0.7, z: room.rect.maxZ - 0.7 },
        { x: room.rect.maxX - 0.7, z: room.rect.minZ + 0.7 },
        { x: room.rect.maxX - 0.7, z: room.rect.maxZ - 0.7 },
      ];
      const doorClear = (c: { x: number; z: number }): number =>
        level.doors.reduce(
          (m, d) => Math.min(m, Math.hypot(d.pos.x - c.x, d.pos.z - c.z)),
          Infinity,
        );
      const corner = corners.reduce((best, c) =>
        doorClear(c) > doorClear(best) ? c : best,
      );
      const eyeY = baseY + 1.62;
      const targetY = baseY + 1.55;
      const dx = room.pos.x - corner.x;
      const dz = room.pos.z - corner.z;
      G.menuCam = {
        x: corner.x,
        y: eyeY,
        z: corner.z,
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(targetY - eyeY, Math.hypot(dx, dz)),
      };
    }
    // The menu is darker and colder than a contract.
    G.render.setFog(0x05070c, 0.04);
  } catch (e: unknown) {
    console.warn('[main] menu scene unavailable', e);
  }
}

/**
 * Puts the menu's building back behind the menu.
 *
 * The building leaves the scene when the night starts, because the night's
 * own building stands in the same place and two buildings inside each other
 * is neither of them. When the night ends the truck is the menu again, and
 * the menu has a building behind it, so it goes back where it was.
 */
function restoreMenuScene(): void {
  const render = G.render;
  if (!render) return;
  // The night's ghost goes with the night's building: the frame loop
  // only poses the avatar inside a contract, so without this it would
  // stand frozen in the menu's building.
  G.ghostAvatar?.despawn();
  // The held tool and poured salt belong to the night, not the menu.
  clearSaltDecals();
  syncHeldTool();
  // The menu building keeps its authored fill: a torch switched off at
  // the end of the contract must not leave the menu graded dark.
  render.setTorchLit(true);
  // The night's building goes first: it stands where the menu's building
  // stands.
  if (G.level?.group) {
    render.scene.remove(G.level.group);
  }
  G.level?.materials?.dispose();
  G.level = null;
  G.levelLights = [];
  // The ground belongs to the night's building.
  const ground = render.scene.getObjectByName('exterior:ground') as
    THREE.Mesh | undefined;
  if (ground) {
    render.scene.remove(ground);
    ground.geometry.dispose();
    (ground.material as THREE.Material).dispose();
  }
  const menu = G.menuLevel;
  if (menu?.group && !menu.group.parent) {
    render.scene.add(menu.group);
  }
  // The menu is darker and colder than a contract.
  render.setFog(0x05070c, 0.04);
}

function listMaps(): { id: string; name: string }[] {
  if (G.maps.length) return G.maps;
  return [
    { id: 'grafton', name: 'Grafton Farmhouse' },
    { id: 'tanglewood', name: 'Tanglewood Drive' },
  ];
}

/* ----------------------------------------------------------- match start */

/**
 * The contract of the night being played.
 *
 * It is built from the seed, the map, the tier, the objective and the ghost,
 * and every one of those is known to the whole room, so the host and every
 * client build the same contract and put the objective item in the same
 * place. The generator refuses a contract it cannot prove, and a refused
 * contract is not played.
 */
function contractOf(mapId: string, seed: number): ContractLike | null {
  if (!G.contractFactory) return null;
  const result = G.contractFactory.generateContract({
    seed,
    difficulty: G.difficulty,
    mapId,
    ghostId: G.session?.match.ghostId ?? undefined,
    objective: G.objectiveKind,
    survivors: Math.max(1, survivorsCount()),
  });
  if (!result.ok) return null;
  return result.contract ?? null;
}

/**
 * Publish the contract of the night.
 *
 * The host is the machine that proved the contract, so the host is the one
 * that says where the objective item goes. The clients are told before the
 * night starts, so the bone stands in the same place on every machine.
 *
 * @param seed the seed the night was built from
 * @param mapId the building the night is played in
 */
function publishContract(seed: number, mapId: string): void {
  const item = G.contract?.item ?? null;
  const published: PublishedContract = {
    seed,
    mapId,
    objective: G.objectiveKind,
    item: item ? { kind: item.kind as ObjectiveKind, pos: { ...item.pos } } : null,
  };
  // The placement travels inside the state, so the same publication that
  // tells a machine the night also tells it where the objective item goes.
  if (G.session) {
    G.session.match.contract = published;
    G.session.publishState();
  }
}

/**
 * Keep the published placement honest about the item's live state.
 *
 * The published contract is a copy made at publish time (its item pos was
 * copied out of the proof contract), so refreshing its carrierId/pos here
 * cannot disturb the proof or any machine that already spawned its item
 * from it. The host calls this when the item changes hands or is lost;
 * the next state publication — this helper's caller publishes right
 * after — carries it to the room, and a takeover adopts from it.
 */
function syncContractItem(): void {
  const published = G.session?.match.contract;
  const live = G.objectives?.item;
  if (!published?.item || !live) return;
  published.item.carrierId = G.objectives?.carrierId ?? null;
  published.item.pos = { ...live.pos };
}

/**
 * The contract for the night being played, when the room told us one.
 *
 * The host publishes the contract before the night begins, so the placement
 * is here by the time the state says the match has started. A contract for
 * another night is no contract for this one.
 *
 * @param mapId the building this night is played in
 * @param seed the seed this night was built from
 * @returns the published contract, or null when the room has not said
 */
function placementFor(mapId: string, seed: number): PublishedContract | null {
  // The state is the room's word and it arrives off the wire, so the placement
  // is read the way the state is read: the shape this machine can stand an item
  // in, or nothing. There is no other place the placement lives.
  const published = G.session?.match.contract;
  if (!published) return null;
  if (published.seed !== seed || published.mapId !== mapId) return null;
  if (!OBJECTIVE_LABELS[published.objective]) return null;
  const item = published.item;
  if (item) {
    if (!OBJECTIVE_LABELS[item.kind]) return null;
    const p = item.pos;
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
      return null;
    }
  }
  return published;
}

async function startMatch(): Promise<void> {
  if (!G.transport?.isHost || !G.session) return;
  G.ui?.toast(t('toast.preparingLocation'));

  const seed = G.session.match.seed || Date.now();
  G.session.match.mapId = G.mapId;
  // A new night is a new placement: the last one is not this night's, and the
  // contract is published again below.
  G.session.match.contract = null;
  // The contract is built on the tier the room plays by, and the room is
  // told which tier that is before the night begins.
  G.session.setDifficulty(G.difficulty);

  // The roster, and the ghost this night is about, are settled before the
  // building is made: the contract names the ghost, and a contract has to be
  // proved before the night starts.
  let def: ReturnType<typeof ghostDef> | null = null;
  try {
    const data = (G.dataModule ??
      (await import('./game/data/index.js'))) as unknown as {
      GHOST_ROSTER: {
        id: string;
        name: string;
        evidence: string[];
        speed: number;
        aggression: number;
        huntSanityThreshold: number;
        difficulty: number;
      }[];
      MAP_SPECS: { id: string; name: string; subtitle: string }[];
    };
    const roster = data.GHOST_ROSTER;
    G.ghostRoster = roster.map(
      (g: { id: string; name: string; evidence: string[]; difficulty: number }) => ({
        id: g.id,
        name: g.name,
        evidence: g.evidence,
        difficulty: g.difficulty,
      }),
    );
    if (!G.maps.length) {
      G.maps = data.MAP_SPECS.map(
        (m: { id: string; name: string; subtitle: string }) => ({
          id: m.id,
          name: m.name,
          subtitle: m.subtitle,
        }),
      );
    }
    if (G.maps.length && !G.maps.some((m) => m.id === G.mapId)) {
      G.mapId = G.maps[0].id;
    }
    const base = roster[Math.floor(Math.random() * roster.length)];
    // The difficulty profile scales how the ghost behaves.
    def = ghostDef(base);
    G.session.match.ghostId = def.id;
  } catch (err) {
    console.warn('[main] ghost unavailable', err);
  }

  // The contract is one thing: the building, the ghost, the tier, the
  // objective and the money, with four proofs that it can be finished, that
  // it can be solved, that the ghost has a home there and that it is paid
  // right. A contract that cannot be proved is not offered.
  const contract = G.contractFactory
    ? G.contractFactory.generateContract({
        seed,
        difficulty: G.difficulty,
        mapId: G.mapId,
        ghostId: def?.id ?? undefined,
        objective: G.objectiveKind,
        survivors: Math.max(1, survivorsCount()),
      })
    : null;
  if (contract && !contract.ok) {
    // The night is not played, and the player is told why in the lobby
    // rather than being dropped into a contract that cannot be kept.
    const refused = contract.refusal?.reason ?? t('lobby.error.contractRefused');
    G.ui?.setLobbyError(refused);
    G.ui?.toast(refused);
    return;
  }
  G.contract = contract?.contract ?? null;
  // The contract travels to the clients before the night begins: the objective
  // item has to stand in the same place on every machine, and the place is
  // the one the contract names.
  publishContract(seed, G.mapId);

  if (!(await enterMatch(G.mapId, seed))) return;

  // The ghost is made once the building is there: it needs the level to
  // walk in.
  if (def && G.ghostFactory) {
    try {
      G.ghost = G.ghostFactory.createGhostController(def, ghostContext());
    } catch (err) {
      console.warn('[main] ghost unavailable', err);
    }
  }

  G.session.match.phase = 'in_game';
  G.session.match.startedAt = Date.now();
  // A new contract is a new night: the money, the dead and the outcome of
  // the last one are gone.
  G.deadPlayers.clear();
  G.payout = null;
  G.walletBeforePayout = null;
  G.paidContractId = null;
  G.objectiveReported = null;
  G.session.match.payout = undefined;
  G.session.match.outcome = undefined;
  G.session.match.resultReason = undefined;
  G.session.setObjective({
    id: G.objectiveKind,
    kind: G.objectiveKind,
    label: OBJECTIVE_LABELS[G.objectiveKind],
    state: 'active',
  });
  G.objective = OBJECTIVE_LABELS[G.objectiveKind];
  G.session.publishState();
}

/** PlayerController class once its chunk has loaded; null until the first match. */
let PlayerControllerClass: typeof PlayerController | null = null;
/** PLAYER_FOOT_OFFSET from the lazily loaded controller module; read only in_game. */
let playerFootOffset = 0;

/**
 * Loads Rapier (via the physics world and the player controller) on first use.
 * Both host and client funnels pass through enterMatch, so this runs once;
 * later matches reuse G.physics and the cached class. A failed load latches
 * nothing: G.physics/class stay null and the next start attempt retries.
 *
 * @returns true when physics and the controller class are ready
 */
async function ensurePhysics(): Promise<boolean> {
  if (G.physics && PlayerControllerClass) return true;
  try {
    if (!G.physics) {
      const { PhysicsWorld } = await import('./physics/world');
      G.physics = await PhysicsWorld.create();
    }
    if (!PlayerControllerClass) {
      const mod = await import('./game/player/controller');
      PlayerControllerClass = mod.PlayerController;
      playerFootOffset = mod.PLAYER_FOOT_OFFSET;
    }
    return true;
  } catch (err) {
    console.warn('[main] physics unavailable, match not started', err);
    return false;
  }
}

/**
 * Enter the running match: build the level, spawn the player, and switch the HUD on.
 * The host calls this directly; clients call it when the shared state says the match
 * has started, which rebuilds the identical level from the shared seed.
 *
 * @returns true when the match was entered (or is being entered by another call)
 */
async function enterMatch(mapId: string, seed: number): Promise<boolean> {
  if (G.phase === 'in_game' || G.entering) return true;
  G.entering = true;
  // Start the physics loads now so the Rapier chunk fetch and world
  // creation overlap buildLevel's independent fronts (the level-data
  // import and generation, which need no physics). buildLevel awaits
  // the promise before it touches physics or the scene, and the check
  // below keeps the old failure outcome: no match, same toast.
  const physicsReady = ensurePhysics();
  await buildLevel(mapId, seed, physicsReady);
  if (!(await physicsReady) || PlayerControllerClass === null) {
    G.entering = false;
    G.ui?.toast(t('toast.levelGeneratorUnavailable'));
    return false;
  }
  const PlayerCtor = PlayerControllerClass;
  if (!G.level) {
    G.entering = false;
    G.ui?.toast(t('toast.levelGeneratorUnavailable'));
    return false;
  }

  // Place the objective item, if this contract needs one.
  //
  // The placement is the host's: the contract the host proved says where the
  // item goes, and the room was told, so the bone stands in the same place on
  // every machine. In multiplayer (a session exists) a missing placement is
  // never regenerated locally: local inputs can diverge from the host's,
  // so warn loudly and skip the item this pass - an absent item beats a
  // wrong-place item. Regenerating via contractOf is solo-only (no session).
  const published = placementFor(mapId, seed);
  const kind = (published?.objective ?? G.objectiveKind) as ObjectiveKind;
  G.objectives = G.objectiveFactory ? G.objectiveFactory.createObjectiveSystem() : null;
  if (
    G.objectives &&
    (kind === 'bone' || kind === 'urn' || kind === 'relic' || kind === 'escape')
  ) {
    // The contract says where the item goes: the generator put it in a room
    // the investigators can walk to, so the objective can be finished.
    const publishedPos = published?.item?.pos;
    const place =
      publishedPos ?? (!G.session ? contractOf(mapId, seed)?.item?.pos : undefined);
    if (!place && G.session) {
      console.warn(
        '[main] host contract carried no objective-item placement for ' +
          kind +
          '; skipping item spawn rather than regenerating locally and diverging from the host',
      );
    } else {
      const item = G.objectives.spawn(kind, G.level, seed, place);
      const mesh = item?.mesh as { isObject3D?: boolean } | undefined;
      if (mesh && mesh.isObject3D) G.render?.scene.add(mesh as never);
    }
  }

  // Late-join prop fidelity (wave 66), applied ONCE here: enterMatch
  // runs once per match entry (phase/entering guard above), so seeding
  // landed props and resuming flights cannot fight live local flights
  // on later state syncs. The level group is already in the scene, so
  // prop objects resolve by name. A fresh host build carries no
  // published props in its own match yet, so this is a no-op there.
  if (G.thrown && G.session?.match.props) {
    G.thrown.seedLanded(G.session.match.props);
    if (G.render?.scene) G.thrown.applyLanded(G.render.scene);
  }
  if (G.thrown && G.session?.match.flights && G.render?.scene) {
    for (const snap of G.session.match.flights) {
      G.thrown.restoreFlight(G.render.scene, snap);
    }
  }
  // Door states (wave 69), same once-only apply: swing each published
  // door to its host-recorded state; unknown ids are skipped.
  if (G.session?.match.doors && G.level) {
    for (const snap of G.session.match.doors) {
      const door = G.level.doors.find((d) => d.id === snap.id);
      if (door) snapDoor(door, snap.open);
    }
  }

  // The plan follows the level: the same rooms the generator placed.
  G.map?.setLevel(planLevel(G.level));

  const spawn = insideSpawn();
  G.spawnPoint = spawn;
  G.player = new PlayerCtor(G.physics!, G.render!, G.input, spawn);
  G.player.placeAt({
    x: spawn.x,
    y: spawn.y + playerFootOffset,
    z: spawn.z,
  });
  faceIntoTheBuilding(spawn);

  applyDifficultyProfile();

  // Equipment loadout.
  G.equipment = createEquipmentSystem();
  // A new contract is a new investigator: no crucifix is raised yet.
  crucifixUp = false;
  // The truck hands out the kit: the nine tools the investigator starts
  // with, and the crucifix that holds a hunting ghost off. The tool that
  // holds a hunting ghost off belongs to every investigator, because the
  // ghost is simulated on the host and an investigator who cannot raise one
  // cannot help the team hold it off.
  //
  // The kit goes into the wallet as well as into the hand, so the shop, the
  // wallet and the loadout agree about what the player owns. That matters
  // most for the consumables: the salt in the kit comes with the uses the
  // shop's own copy promises, and the counter the investigator throws from
  // is the wallet's, so buying salt raises the salt they have.
  const starterKit = G.economyModule?.TRUCK_KIT ?? [...DEFAULT_LOADOUT, 'crucifix'];
  const starterRefused = G.economy?.grantKit(starterKit) ?? [];
  if (starterRefused.length > 0) {
    // The loadout below is built from the kit lists whether the wallet
    // granted them or not, so a silent refusal is inventory/wallet
    // divergence. Named in the console and shown to the player as a
    // count - the ids themselves are wallet-internal.
    console.warn('[main] truck kit refused by the wallet:', starterRefused.join(', '));
    G.ui?.toast(t('toast.kitRefused', { count: starterRefused.length }));
  }
  saveWallet();
  // The loadout is what the player owns, not a fixed list.
  // The loadout is the standard kit PLUS whatever the player bought, so buying a
  // tool adds to the loadout instead of replacing it.
  const owned = Object.entries(G.economy?.owned ?? {})
    .filter(([, n]) => n > 0)
    .map(([id]) => id);
  // A challenge contract hands out the whole kit: the team starts with
  // every tool it needs, and without the pills it could not undo a bad
  // sanity run even if it wanted to.
  const tierKit = G.profile?.startLoadout ?? [];
  // The kit goes into the wallet as well as into the hand, so the shop and
  // the loadout agree about what the team has. The wallet takes it from the
  // tier table itself, so the wallet and the tier cannot be told different
  // kits.
  if (tierKit.length) {
    // grantKit is the single grant path (there is no tier wrapper to
    // swallow its refusal list): tierKit is the profile's own list, off
    // the tier table, so wallet and tier cannot be told different kits.
    const tierRefused = G.economy?.grantKit(tierKit) ?? [];
    if (tierRefused.length > 0) {
      console.warn('[main] tier kit refused by the wallet:', tierRefused.join(', '));
      G.ui?.toast(t('toast.kitRefused', { count: tierRefused.length }));
    }
    // The kit is in the wallet now, so the wallet is written down now: a
    // reload before the shop is visited must not take the kit away again.
    saveWallet();
  }
  const kit = Array.from(
    new Set([...DEFAULT_LOADOUT, ...starterKit, ...(owned as string[]), ...tierKit]),
  );
  G.equipment?.setLoadout(kit);
  G.equipment?.equip('flashlight');

  // The player's upgrade levels change how the tools behave.
  const levels = G.economy?.upgrades ?? {};
  if (Object.keys(levels).length) {
    G.equipment?.setUpgrades(levels as Record<string, number>);
  }

  // The torch's battery is bought in the shop, so the torch in the player's
  // hand has to be given the capacity that was bought.
  const torchStats = applyUpgrades(levels as Record<string, number>);
  const capacity = torchStats['flashlight.batteryCapacity'];
  if (capacity !== undefined) {
    G.player?.setTorchBattery(capacity, torchStats['flashlight.drainRate']);
  }

  // The audio director owns the continuous layers (EMF buzz, spirit box carrier,
  // heartbeat, breathing, the sanity drone) and the world-event sounds.
  if (!G.director && G.directorFactory && G.audio) {
    G.director = G.directorFactory.createAudioDirector(G.audio);
  }

  // Fill empty slots with AI investigators so a group of one is still playable.
  spawnBots();

  G.entering = false;
  // The ghost needs a body so the player can see it coming — wearing THIS
  // match's ghost: every roster entry has its own silhouette, so a body
  // built for the wrong ghost is the wrong monster (CRITIQUE ship-blocker 1).
  if (!G.ghostAvatar && G.render) {
    G.ghostAvatar = new GhostAvatar(
      G.session?.match.ghostId ?? G.ghost?.state.id ?? G.ghostState?.id ?? 'spirit',
    );
    G.render.scene.add(G.ghostAvatar.group);
  }

  G.phase = 'in_game';
  G.contractElapsed = 0;
  G.ghostLinger = 0;
  // A new building: nobody has heard anything in it yet.
  G.lastGhostPos = null;
  G.frozenGhostFrame = null;
  G.objectivePhotographed = false;
  G.objectiveSmudged = false;
  G.photographedBy.clear();
  G.smudgedBy.clear();
  G.ui?.hide('lobby');
  // The shop is in the truck, and the night is not: it closes with the
  // lobby it stands in front of.
  G.ui?.hide('shop');
  G.ui?.showHud(true);
  G.ui?.setLockHint(true);
  G.input.requestLock();

  // Ambience bed for this location.
  //
  // The bed is the map's own layer, not a recorded track chosen for it: the
  // engine has a bed of its own for every layer the eight maps name, and
  // rewriting the layers onto shared tracks made five of them the same
  // sound, so two buildings sounded alike.
  for (const layer of G.ambienceLayers) {
    G.audio?.setAmbience(layer, true);
  }

  // The night is framed by sounds: the van the investigators arrive in, the
  // radio in the truck, and the bell over Brownstone High School. The bell is
  // the school's own, so it belongs to the school and to nowhere else.
  cueSound('van');
  cueSound('truck');
  // The bell is rung in the school tower, and it is heard from there: it is a
  // world event with a position, not a cue in the player's head. The host
  // rings it, so it is rung once, and everybody hears it where it was rung.
  if (G.mapId === 'brownstone' && G.transport?.isHost) {
    const bell = bellPosition();
    // The bell is a world event with a position, and the director's table is
    // what says what a kind sounds like.
    if (bell) G.session?.emit({ kind: 'bell', pos: bell });
  }
  cueSound('contractStart');
  return true;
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
function bellPosition(): Vec3 | null {
  const level = G.level;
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

async function buildLevel(
  mapId: string,
  seed: number,
  physicsReady: Promise<boolean>,
): Promise<void> {
  if (!G.levelGen) return;
  const spec = {
    id: mapId,
    name: mapId,
    subtitle: '',
    buildingStyle: mapId === 'house' ? ('house' as const) : ('mansion' as const),
    rooms: [],
    floors: 2,
    lighting: {
      ambientIntensity: 0.22,
      ambientColor: 0x4d6b9c,
      moonIntensity: 0.4,
      flickerRate: 0.3,
    },
    propDensity: 0.8,
    ambience: ['amb_wind'],
    palette: { wall: 'plaster', floor: 'wood', ceiling: 'plaster', trim: 'wood' },
    activityRooms: [],
  };
  // Prefer the authored map recipe when the data module provides one.
  let resolved: unknown = spec;
  try {
    const data = (G.dataModule ??
      (await import('./game/data/index.js'))) as unknown as {
      MAP_SPECS: { id: string; spec?: unknown; recipe?: unknown }[];
    };
    const match = data.MAP_SPECS.find((m) => m.id === mapId);
    // A MAP_SPECS entry IS a MapSpec; some tables wrap it in a `spec` field.
    const authored = match?.spec ?? match?.recipe ?? match;
    if (authored) {
      resolved = authored;
      const ambience = (authored as { ambience?: string[] }).ambience;
      if (ambience?.length) G.ambienceLayers = ambience;
    }
  } catch (e: unknown) {
    console.warn('[main] using fallback map spec', e);
  }

  // The night is played in the building the contract's seed names. The
  // menu's building is a preview of a place, not the night, so it is never
  // the building the investigators walk into.
  const level: LevelLike = G.levelGen.generateLevel(resolved, seed);
  // Physics is first needed now, before the previous contract's geometry
  // is cleared and this one's colliders are registered — everything
  // above ran without it, which is what let its load overlap. A failed
  // load aborts here, before any scene or physics mutation, exactly as
  // enterMatch's old pre-build check did.
  if (!(await physicsReady)) return;
  // The physics world is built once and reused, so the previous contract's
  // geometry has to go before this one's is measured against it. Left in
  // place, the old walls made every line of sight cross two walls and
  // blocked it, so the ghost could never see a player and every sound was
  // muffled.
  G.physics?.clearLevel();
  // The previous contract's building is still in the scene. It has to go
  // before this one's is added, or the two stand inside each other.
  if (G.level?.group) {
    G.render?.scene.remove(G.level.group);
  }
  G.level?.materials?.dispose();
  // The menu's building is a preview of a place, not the night: it has to
  // leave the scene as well, or it stands in the same coordinates as the
  // building the night is played in.
  if (G.menuLevel?.group) {
    G.render?.scene.remove(G.menuLevel.group);
  }
  G.render?.scene.add(level.group);
  G.level = level;
  // The building says which night it was, and it has to be this one.
  if (level.seed !== undefined && level.seed !== seed) {
    console.warn('[main] the building is not the night', level.seed, seed);
  }
  // Collect the room lights so distant ones can be culled.
  G.levelLights = collectLevelLights(level.group);
  // Only the torch casts shadows. Furniture casting them doubles the shadow cost
  // for no visible gain.
  level.group.traverse((obj) => {
    const mesh = obj as {
      isMesh?: boolean;
      castShadow?: boolean;
      receiveShadow?: boolean;
    };
    if (mesh.isMesh) mesh.castShadow = false;
  });
  for (const c of level.colliders) {
    G.physics?.addStaticBox(c.pos, c.half, c.rotY);
    G.physics?.addOccluder(c.pos, c.half, c.rotY);
  }
  G.render?.setFog(0x05060a, 0.035);
  G.levelGen?.applyLevelAtmosphere?.(G.render!.scene, G.level as never);

  // The ground the house stands on, so the world does not end at a black void.
  addExteriorGround();

  // Behind the loading screen, before the match is revealed: compile the
  // building's shader programs now so the first revealed frames do not
  // hitch on them. Bounded and failure-proof inside preloadScene — a slow
  // or failed precompile never blocks the load.
  await G.render?.preloadScene();
}

/**
 * A large ground plane under the level. Without it the player sees nothing but the
 * building floating in the dark, and the exterior reads as a void.
 */
/**
 * The level, as the floor plan draws it.
 *
 * The plan is drawn from the generator's own rooms and doorways, so it is
 * the building and not a picture of one.
 */
function planLevel(level: LevelLike): PlanLevel {
  return {
    rooms: level.rooms.map((r) => ({
      type: r.type,
      name: r.name ?? r.type,
      floor: r.floor ?? 0,
      baseY: r.baseY ?? 0,
      rect: r.rect ?? {
        minX: r.pos.x - 1,
        maxX: r.pos.x + 1,
        minZ: r.pos.z - 1,
        maxZ: r.pos.z + 1,
      },
    })),
    doors: level.doors.map((d) => ({
      pos: d.pos,
      rotY: d.rotY,
      width: d.width,
      open: d.open,
    })),
    vanSpawn: level.vanSpawn ?? level.spawnPoints[0] ?? { x: 0, y: 0, z: 0 },
    stairs: level.stairs,
    navs: (level.navFloors ?? (level.nav ? [level.nav] : [])).map((nav) => ({
      cell: nav.cell,
      origin: nav.origin,
      width: nav.width,
      depth: nav.depth,
      walkable: nav.walkable,
    })),
  };
}

/**
 * Where the player actually starts.
 *
 * The van is parked outside the building, so the first spawn point sits beyond the
 * walls. The investigator starts in the room nearest the van instead — the entrance
 * hall — which is where a contract begins.
 */
function insideSpawn(): Vec3 {
  const level = G.level;
  const outside = level?.spawnPoints[0];
  if (!level || !outside) return { x: 0, y: 1, z: 0 };

  // The navigation grid knows which cells actually have a floor under them, so the
  // investigator starts on solid ground rather than dropping through a gap.
  const nav = level.nav;
  if (nav && nav.walkable && nav.width && nav.depth) {
    const cell = nav.cell;
    const toCell = (x: number, z: number): { cx: number; cz: number; d: number } => {
      const cx = Math.max(
        0,
        Math.min(nav.width - 1, Math.floor((x - nav.origin.x) / cell)),
      );
      const cz = Math.max(
        0,
        Math.min(nav.depth - 1, Math.floor((z - nav.origin.z) / cell)),
      );
      const wx = nav.origin.x + (cx + 0.5) * cell;
      const wz = nav.origin.z + (cz + 0.5) * cell;
      return { cx, cz, d: Math.hypot(wx - outside.x, wz - outside.z) };
    };

    // The middle of the room the investigator walks into is a better place to
    // start than the nearest walkable cell to the van, which is almost always
    // pressed against a wall.
    //
    // Only the ground floor counts. Every floor shares the same plan, so a
    // room upstairs has the same footprint as the room beneath it, and
    // starting there put the investigator inside the wall below.
    const rooms = (level.rooms ?? []).filter((room) => room.floor === 0);
    let roomBest: Vec3 | null = null;
    let roomBestD = Infinity;
    for (const room of rooms) {
      const d = Math.hypot(room.pos.x - outside.x, room.pos.z - outside.z);
      if (d >= roomBestD) continue;
      const c = toCell(room.pos.x, room.pos.z);
      if (!nav.walkable[c.cz * nav.width + c.cx]) continue;
      roomBestD = d;
      roomBest = { x: room.pos.x, y: nav.origin.y, z: room.pos.z };
    }
    if (roomBest) return roomBest;

    const radius = 14;
    const openRadius = 2;
    const start = toCell(outside.x, outside.z);
    let bestCx = -1;
    let bestCz = -1;
    let bestScore = -Infinity;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = start.cx + dx;
        const cz = start.cz + dz;
        if (cx < 0 || cz < 0 || cx >= nav.width || cz >= nav.depth) continue;
        if (!nav.walkable[cz * nav.width + cx]) continue;
        // How much open floor surrounds this cell.
        let open = 0;
        for (let oz = -openRadius; oz <= openRadius; oz++) {
          for (let ox = -openRadius; ox <= openRadius; ox++) {
            const nx = cx + ox;
            const nz = cz + oz;
            if (nx < 0 || nz < 0 || nx >= nav.width || nz >= nav.depth) continue;
            if (nav.walkable[nz * nav.width + nx]) open += 1;
          }
        }
        if (open < 9) continue;
        const wx = nav.origin.x + (cx + 0.5) * cell;
        const wz = nav.origin.z + (cz + 0.5) * cell;
        const d = Math.hypot(wx - outside.x, wz - outside.z);
        // Openness first, and then how close it is to the front door.
        const score = open * 100 - d;
        if (score > bestScore) {
          bestScore = score;
          bestCx = cx;
          bestCz = cz;
        }
      }
    }
    const chosen = bestCx >= 0 ? { cx: bestCx, cz: bestCz, d: 0 } : null;
    if (chosen) {
      return {
        x: nav.origin.x + (chosen.cx + 0.5) * cell,
        y: nav.origin.y,
        z: nav.origin.z + (chosen.cz + 0.5) * cell,
      };
    }
  }

  const rooms = (level.rooms ?? []).filter((room) => room.floor === 0);
  if (!rooms.length) return outside;
  let best: Vec3 = outside;
  let bestD = Infinity;
  for (const room of rooms) {
    const d = Math.hypot(room.pos.x - outside.x, room.pos.z - outside.z);
    if (d < bestD) {
      bestD = d;
      best = { x: room.pos.x, y: room.pos.y + 0.6, z: room.pos.z };
    }
  }
  return best;
}

/**
 * Point the investigator's initial view into the building rather than at the wall
 * behind the van.
 */
function faceIntoTheBuilding(spawn: Vec3): void {
  if (!G.player) return;

  // The first thing the investigator sees decides what they think of the game,
  // so the view is searched for rather than guessed at.
  //
  // The eye, not the feet: it is the view the player judges the game by. And
  // the search asks how far the eye can actually see, because the old test
  // reported every direction as clear and the investigator always opened on
  // the wall in front of them.
  const eye = {
    x: spawn.x,
    y: spawn.y + CONFIG.world.playerHeight + CONFIG.world.eyeOffset,
    z: spawn.z,
  };
  const physics = G.physics;
  const bounds = G.level?.bounds;
  const centre = bounds
    ? {
        x: (bounds.min.x + bounds.max.x) / 2,
        z: (bounds.min.z + bounds.max.z) / 2,
      }
    : { x: spawn.x, z: spawn.z };
  const toCentreX = centre.x - eye.x;
  const toCentreZ = centre.z - eye.z;
  const toCentreLen = Math.hypot(toCentreX, toCentreZ) || 1;

  const REACH = 14;
  let bestYaw = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < 48; i += 1) {
    const yaw = (i / 48) * Math.PI * 2;
    // The camera looks down -Z at yaw 0, so forward = (-sin(yaw), 0, -cos(yaw)).
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    // How far the eye can see in this direction.
    let reach = 0;
    if (physics) {
      const probe = { x: eye.x + fx * REACH, y: eye.y, z: eye.z + fz * REACH };
      const hit = physics.firstHitDistance(eye, probe);
      reach = Number.isFinite(hit) ? hit : REACH;
    }
    // Depth first, then the pull towards the middle of the building, so two
    // directions with the same view are settled by the one that looks into
    // the house rather than out of a window. A direction that leaves the
    // building without hitting anything (through glass, say) loses to any
    // direction that lands inside it, however long the view out would be.
    const align = (fx * toCentreX + fz * toCentreZ) / toCentreLen;
    const inside = physics && Number.isFinite(reach) && reach < REACH ? 1000 : 0;
    const score = inside + reach + align * 2;
    if (score > bestScore) {
      bestScore = score;
      bestYaw = yaw;
    }
  }
  G.player.yaw = bestYaw;
  // A little downward tilt, so the floor of the room is in the first frame
  // instead of a strip of ceiling.
  G.player.pitch = -0.08;
}
/**
 * Put the object behind a witnessed tell into the world: the doll the ghost manifests,
 * the candle it puts out, the ball it pushes.
 */
function spawnWitnessProp(kind: string, pos?: Vec3): void {
  const factories = G.propFactories;
  if (!factories || !pos) return;
  const id =
    kind === 'ghostDoll'
      ? 'doll'
      : kind === 'ghostCandle'
        ? 'candle'
        : kind === 'ghostBall'
          ? 'ball'
          : null;
  if (!id) return;
  const make = factories[id];
  if (!make) return;
  const prop = make();
  prop.setPosition(pos);
  // A candle has a body that stays when its flame goes out, so it is lit
  // through its own setLit(): the wax, dish and wick are there from the
  // start, and the flame catches over the fade-in.
  const candle = prop as SpawnableProp & { setLit?: (v: number) => void };
  if (typeof candle.setLit === 'function') {
    candle.setLit(0);
  } else {
    prop.setPresence(0);
  }
  G.render?.scene.add(prop.group);
  G.liveProps.push({
    prop,
    life: 0,
    hold: id === 'doll' ? 25 : id === 'candle' ? 12 : 20,
    fadeIn: 0.8,
    target: 1,
  });
}

/**
 * The tool in the local player's hand, as a device in the frame.
 *
 * The equipment meshes rest on y = 0 (their placed convention), so the
 * camera anchor lifts each into a held pose: small tools gripped low-right,
 * long tools (torch, UV, thermometer probe, smudge bundle) angled up from
 * the hand. Rebuilt only when the carried tool changes; disposed with its
 * geometries when swapped or when the contract ends.
 */
const heldPose = {
  baseX: 0,
  baseY: 0,
  baseRotX: 0,
  baseRotY: 0,
  yaw: 0,
  pitch: 0,
  swayYaw: 0,
  swayPitch: 0,
  bobPhase: 0,
  bob: 0,
  crouch: 0,
};

function syncHeldTool(dt = 0): void {
  const camera = G.render?.camera;
  const carrying = G.equipment?.carrying ?? null;
  if (!camera || G.phase !== 'in_game') {
    if (G.heldTool) {
      camera?.remove(G.heldTool.group);
      disposeGroup(G.heldTool.group);
      G.heldTool = null;
    }
    return;
  }
  if (G.heldTool?.id !== carrying) {
    if (G.heldTool) {
      camera.remove(G.heldTool.group);
      disposeGroup(G.heldTool.group);
      G.heldTool = null;
    }
    if (!carrying) return;
    const group = createToolMesh(carrying);
    if (!group) return;
    const long = new Set(['flashlight', 'uv', 'thermometer', 'smudge']);
    const lifted = long.has(carrying);
    // y: underside to a gripped pose; x/z: low-right of the crosshair;
    // rotation: long tools pitch up toward centre, boxy tools show their face.
    heldPose.baseX = lifted ? 0.22 : 0.26;
    heldPose.baseY = lifted ? -0.34 : -0.3;
    heldPose.baseRotX = lifted ? -0.5 : -0.35;
    heldPose.baseRotY = lifted ? 0.32 : 0.45;
    heldPose.yaw = G.player?.yaw ?? 0;
    heldPose.pitch = G.player?.pitch ?? 0;
    heldPose.swayYaw = 0;
    heldPose.swayPitch = 0;
    heldPose.bobPhase = 0;
    heldPose.bob = 0;
    heldPose.crouch = G.player?.crouch ? 1 : 0;
    group.position.set(heldPose.baseX, heldPose.baseY, -0.55);
    group.rotation.set(heldPose.baseRotX, heldPose.baseRotY, 0);
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
    });
    camera.add(group);
    G.heldTool = { id: carrying, group };
  }
  const tool = G.heldTool;
  const p = G.player;
  if (!tool || !p) return;
  tool.group.visible = !p.dead;
  if (dt <= 0) return;

  // Walk bob follows the camera's cadence, capped so the grip never drifts
  // more than ~2cm off its anchor.
  const moving = p.speed > 0.4 && !p.dead;
  const bobTarget = moving ? Math.min(1, p.speed / CONFIG.world.sprintSpeed) : 0;
  heldPose.bob += (bobTarget - heldPose.bob) * Math.min(1, dt * 8);
  heldPose.bobPhase += dt * (moving ? 7.5 + p.speed * 1.6 : 1.2);
  const bobX = Math.sin(heldPose.bobPhase) * 0.012 * heldPose.bob;
  const bobY = Math.sin(heldPose.bobPhase * 2) * 0.012 * heldPose.bob;

  // The tool lags a look turn slightly: offset chases the negated look rate,
  // clamped to ~2 degrees per axis so it never crosses the crosshair.
  const yawRate = (p.yaw - heldPose.yaw) / dt;
  const pitchRate = (p.pitch - heldPose.pitch) / dt;
  heldPose.yaw = p.yaw;
  heldPose.pitch = p.pitch;
  const lagYaw = Math.max(-0.035, Math.min(0.035, -yawRate * 0.02));
  const lagPitch = Math.max(-0.035, Math.min(0.035, -pitchRate * 0.02));
  heldPose.swayYaw += (lagYaw - heldPose.swayYaw) * Math.min(1, dt * 10);
  heldPose.swayPitch += (lagPitch - heldPose.swayPitch) * Math.min(1, dt * 10);

  // Crouching drops the hand with the body; death hides the device.
  const crouchTarget = p.crouch ? 1 : 0;
  heldPose.crouch += (crouchTarget - heldPose.crouch) * Math.min(1, dt * 8);

  tool.group.position.set(
    heldPose.baseX + bobX,
    heldPose.baseY + bobY - heldPose.crouch * 0.05,
    -0.55,
  );
  tool.group.rotation.set(
    heldPose.baseRotX + heldPose.swayPitch,
    heldPose.baseRotY + heldPose.swayYaw,
    Math.sin(heldPose.bobPhase) * 0.006 * heldPose.bob,
  );
}

/** Dispose every geometry/material under a group (held tool, salt decals). */
function disposeGroup(group: THREE.Object3D): void {
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      for (const m of mat) m.dispose();
    } else if (mat) {
      mat.dispose();
    }
  });
}

/**
 * Evidence marks in the world: writing on the book's page, a UV handprint
 * where the ghost touched, footprints leaving the room, breath fogging in
 * the cold. Spawned from witnessed tells beside the props, on the floor at
 * the tell's position, and faded by the witness-prop clock.
 */
function spawnEvidenceDecal(kind: string, pos?: Vec3): void {
  if (!pos) return;
  const group = createEvidenceDecal(kind);
  if (!group) return;
  group.position.set(pos.x, pos.y, pos.z);
  const die = (): void => {
    G.render?.scene.remove(group);
    disposeGroup(group);
  };
  const prop: SpawnableProp = {
    id: `decal:${kind}`,
    group,
    setPosition: (p: Vec3) => group.position.set(p.x, p.y, p.z),
    setPresence: (v: number) => {
      group.visible = v > 0.02;
    },
    dispose: () => die(),
  };
  G.render?.scene.add(group);
  G.liveProps.push({ prop, life: 0, hold: 25, fadeIn: 0.8, target: 1 });
}

/** A salt pile poured at `pos`: the salt decal, resting on that floor. */
function pourSaltDecal(pos: Vec3): void {
  const group = createEvidenceDecal('salt');
  if (!group) return;
  group.position.set(pos.x, pos.y, pos.z);
  G.render?.scene.add(group);
  G.saltDecals.push({ pos: { ...pos }, group });
}

/** The pile at `pos` was walked through: swap it for the disturbed mark. */
function breakSaltDecal(pos: Vec3): void {
  const idx = G.saltDecals.findIndex(
    (d) => Math.hypot(d.pos.x - pos.x, d.pos.z - pos.z) < 0.6,
  );
  if (idx >= 0) {
    const [old] = G.saltDecals.splice(idx, 1);
    G.render?.scene.remove(old.group);
    disposeGroup(old.group);
  }
  spawnEvidenceDecal('salt', pos);
}

/** Remove every salt decal (contract end / new building). */
function clearSaltDecals(): void {
  for (const d of G.saltDecals) {
    G.render?.scene.remove(d.group);
    disposeGroup(d.group);
  }
  G.saltDecals = [];
  if (G.heldTool) {
    G.render?.camera.remove(G.heldTool.group);
    disposeGroup(G.heldTool.group);
    G.heldTool = null;
  }
}

/** Fade the witnessed props in and out over their life. */
function updateWitnessProps(dt: number): void {
  for (let i = G.liveProps.length - 1; i >= 0; i--) {
    const entry = G.liveProps[i];
    entry.life += dt;
    let presence = 0;
    if (entry.life < entry.fadeIn) {
      presence = entry.life / Math.max(0.01, entry.fadeIn);
    } else if (entry.life < entry.fadeIn + entry.hold) {
      presence = entry.target;
    } else {
      const out = (entry.life - entry.fadeIn - entry.hold) / 1.5;
      presence = Math.max(0, entry.target * (1 - out));
    }
    // A candle's body is not what goes out: only its flame and the light it
    // casts gutter away, so a snuffed candle stays in the room as dark wax
    // and wick rather than vanishing with its glow.
    const candle = entry.prop as SpawnableProp & {
      setLit?: (v: number) => void;
      flicker?: (t: number) => void;
    };
    if (typeof candle.setLit === 'function') {
      candle.setLit(presence);
      // The flame breathes every frame; entry.life is this candle's clock.
      candle.flicker?.(entry.life);
    } else {
      entry.prop.setPresence(presence);
    }
    if (entry.life > entry.fadeIn + entry.hold + 1.5) {
      G.render?.scene.remove(entry.prop.group);
      entry.prop.dispose();
      G.liveProps.splice(i, 1);
    }
  }
}

function addExteriorGround(): void {
  const scene = G.render?.scene;
  const bounds = G.level?.bounds;
  if (!scene || !bounds) return;
  // A second contract must not stack a second ground on the first.
  const previous = scene.getObjectByName('exterior:ground') as THREE.Mesh | undefined;
  if (previous) {
    scene.remove(previous);
    previous.geometry.dispose();
    const prevMat = previous.material as THREE.MeshStandardMaterial;
    prevMat.map?.dispose();
    prevMat.normalMap?.dispose();
    prevMat.roughnessMap?.dispose();
    prevMat.dispose();
  }
  const w = 160;
  const cx = (bounds.min.x + bounds.max.x) / 2;
  const cz = (bounds.min.z + bounds.max.z) / 2;
  const geo = new THREE.PlaneGeometry(w, w, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x1b1d1a,
    roughness: 1,
    metalness: 0,
  });
  const ground = new THREE.Mesh(geo, mat);
  ground.position.set(cx, bounds.min.y - 0.02, cz);
  ground.receiveShadow = true;
  ground.name = 'exterior:ground';
  scene.add(ground);
  // The gravel set at the exterior slot's 8 m tile, loaded the same way
  // the material library loads its maps. The library material itself
  // cannot serve here (it expects vertex colours this plane has not got),
  // so the maps go on this plain material directly; any failure leaves
  // the plain ground exactly as it was.
  const gravelLoader = new THREE.TextureLoader();
  const loadGravel = (name: string, srgb: boolean) =>
    new Promise<THREE.Texture | null>((resolve) => {
      gravelLoader.load(
        'assets/textures/gravel/' + name,
        (t) => {
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 8;
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.repeat.set(w / 8, w / 8);
          t.needsUpdate = true;
          resolve(t);
        },
        undefined,
        () => resolve(null),
      );
    });
  void Promise.all([
    loadGravel('Color.png', true),
    loadGravel('NormalGL.png', false),
    loadGravel('Roughness.png', false),
  ]).then(([color, normal, roughness]) => {
    if (!ground.parent) {
      color?.dispose();
      normal?.dispose();
      roughness?.dispose();
      return;
    }
    if (!color) {
      normal?.dispose();
      roughness?.dispose();
      return;
    }
    mat.map = color;
    mat.color.setHex(0x80857e);
    if (normal) {
      mat.normalMap = normal;
      mat.normalScale = new THREE.Vector2(0.15, 0.15);
    }
    if (roughness) {
      mat.roughnessMap = roughness;
      mat.roughness = 1;
    }
    mat.needsUpdate = true;
  });
  // Without a collider the player walks off the edge of the world.
  G.physics?.addStaticBox(
    { x: cx, y: bounds.min.y - 0.2, z: cz },
    { x: w / 2, y: 0.2, z: w / 2 },
  );
}

/**
 * Fill the room with AI investigators. Only the host creates them; they are published in
 * the snapshot exactly like human players, so every client renders them the same way.
 */
/**
 * What the shop says about a tool on the tier the player is on.
 *
 * The copy has to be true for the tier in front of the player: the medicine
 * does nothing on the tier that forbids it, and a row that sells a pill
 * without saying so is the shop lying to the player. The pill still costs
 * what it costs - the wallet is the player's, and the medicine is worth
 * something on any other tier - but the row says what it does tonight.
 */
function shopCopy(toolId: string, description: string): string {
  if (toolId === 'pills' && G.profile?.noMedication) {
    return t('shop.copy.noMedication', { description });
  }
  return description;
}

/**
 * The truck shop. Prices and carry limits come from the authored equipment table and
 * the upgrade tracks from the economy module.
 */
function openShop(): void {
  const eco = G.economy;
  if (!eco) {
    // The shop without a wallet. The player is told, instead of clicking a
    // button that does nothing at all.
    console.warn('[main] no economy, so the truck shop cannot be opened');
    G.ui?.setLobbyError(t('shop.error.noWallet'));
    return;
  }
  const catalogue = G.toolCatalogue;
  const maxLevels = new Map<string, number>();
  for (const u of G.economyModule?.UPGRADE_CATALOGUE ?? []) {
    maxLevels.set(u.tool, Math.max(maxLevels.get(u.tool) ?? 0, u.level));
  }
  const items = catalogue.map((tool) => {
    const level = eco.levelOf(tool.id);
    const maxLevel = maxLevels.get(tool.id) ?? 0;
    const cost = eco.upgradeCost(tool.id);
    return {
      id: tool.id,
      name: tool.name,
      description: shopCopy(tool.id, tool.description),
      price: tool.price,
      owned: eco.owned[tool.id] ?? 0,
      maxCarry: tool.maxCarry,
      upgradeLevel: level,
      maxLevel,
      upgradeCost: cost,
      canAfford: eco.canAfford(tool.id),
      canUpgrade: maxLevel > 0 && level < maxLevel && eco.money >= cost,
    };
  });
  G.ui?.showShop(
    eco.money,
    items,
    (id) => {
      if (G.economy?.buy(id, G.profile ?? undefined)) {
        saveWallet();
        openShop();
        return;
      }
      // A refused buy is named, not swallowed: the buttons are normally
      // disabled into these states, so a refusal reaching here is a state
      // that moved under the click - say which wall it hit.
      const eco = G.economy;
      const tool = catalogue.find((entry) => entry.id === id);
      if (id === 'pills' && G.profile?.noMedication) {
        G.ui?.toast(t('shop.refused.noMedication'));
      } else if (tool && (eco?.owned[id] ?? 0) >= tool.maxCarry) {
        G.ui?.toast(t('shop.refused.maxed'));
      } else if (eco && !eco.canAfford(id)) {
        G.ui?.toast(t('shop.refused.cash'));
      } else {
        G.ui?.toast(t('shop.refused.generic'));
      }
    },
    (id) => {
      if (G.economy?.upgrade(id, G.profile ?? undefined)) {
        saveWallet();
        openShop();
        return;
      }
      const eco = G.economy;
      const maxLevel = maxLevels.get(id) ?? 0;
      if (id === 'pills' && G.profile?.noMedication) {
        G.ui?.toast(t('shop.refused.noMedication'));
      } else if (maxLevel > 0 && eco && eco.levelOf(id) >= maxLevel) {
        G.ui?.toast(t('shop.refused.maxRank'));
      } else if (eco && eco.money < eco.upgradeCost(id)) {
        G.ui?.toast(t('shop.refused.cash'));
      } else {
        G.ui?.toast(t('shop.refused.generic'));
      }
    },
  );
}

/**
 * A handful of walkable spots inside the building, for the AI investigators to
 * start on.
 */
function walkableSpots(count: number): Vec3[] {
  const nav = G.level?.nav;
  if (!nav || !nav.walkable) {
    return (G.level?.spawnPoints ?? []).slice(0, count);
  }
  const out: Vec3[] = [];
  const cell = nav.cell;
  const step = Math.max(
    1,
    Math.floor(Math.sqrt((nav.width * nav.depth) / (count * 8))),
  );
  for (let cz = 1; cz < nav.depth - 1 && out.length < count; cz += step) {
    for (let cx = 1; cx < nav.width - 1 && out.length < count; cx += step) {
      if (!nav.walkable[cz * nav.width + cx]) continue;
      out.push({
        x: nav.origin.x + (cx + 0.5) * cell,
        y: nav.origin.y,
        z: nav.origin.z + (cz + 0.5) * cell,
      });
    }
  }
  return out;
}

function spawnBots(): void {
  G.bots = [];
  G.botEquipment.clear();
  if (!G.botFactory || !G.level) return;
  const humans = G.transport?.peers.size ?? 0;
  const wanted = Math.max(0, 3 - humans);
  // The bots must start on walkable ground inside the building, or they
  // cannot path anywhere and stand still for the whole contract.
  // The same upgrade ranks the host applies to its own kit at loadout:
  // purchases happen truck-side before the contract, so the ranks at
  // spawn are the ranks for the whole night.
  const botLevels = G.economy?.upgrades ?? {};
  const spots = walkableSpots(wanted + 1);
  for (let i = 0; i < wanted; i++) {
    const at = spots[i] ?? { x: 0, y: 1, z: 0 };
    const bot = G.botFactory.createBot({
      id: 'bot-' + i,
      name: G.botFactory.botName(i),
      color: 0x6ea8fe,
      spawn: { x: at.x, y: at.y + 0.4, z: at.z },
      // Bot pills draw on the shared wallet like the human path's do.
      spendPill: () => G.economy?.spend('pills') ?? false,
    });
    G.bots.push(bot);
    // The bot carries its own kit: same loadout as the host player, its
    // own instance, so its tools never rewrite the player's state.
    const botEquipment = createEquipmentSystem();
    botEquipment.setLoadout(G.equipment?.inventory ?? []);
    if (Object.keys(botLevels).length) {
      botEquipment.setUpgrades(botLevels as Record<string, number>);
    }
    // The factory is typed by the narrow interface; the ghost context
    // also reads the pile registry off the same instance.
    G.botEquipment.set(
      bot.id,
      botEquipment as ReturnType<typeof createEquipmentSystem> & {
        readonly saltPileStates: readonly {
          pos: Vec3;
          radius: number;
          broken: boolean;
        }[];
      },
    );
    if (G.session) {
      G.session.match.players[bot.id] = {
        id: bot.id,
        name: bot.name,
        color: '#6ea8fe',
        isHost: false,
        isBot: true,
        ready: true,
      };
      G.session.publishState();
    }
  }
}

/**
 * True while this machine's crucifix is raised.
 *
 * The local crucifix burns down on its own clock, near the ghost, and the
 * host is where the ghost lives: the host's list of raised crucifixes is
 * what holds the ghost off, so the host has to be told when one of them is
 * spent.
 */
let crucifixUp = false;

/**
 * Tell the host when this machine's crucifix is spent.
 *
 * The local crucifix burns down when the ghost comes within reach of it, and
 * the holder is left with nothing. The host holds the raised crucifixes of
 * the whole team, so the host has to hear about it: otherwise it goes on
 * protecting a spot nobody is holding, and the ghost is held off by a tool
 * that was put away minutes ago.
 */
function reportCrucifixSpent(): void {
  const up = G.equipment?.holderPosition != null;
  if (up === crucifixUp) return;
  crucifixUp = up;
  if (up) return;
  if (G.transport?.isHost) return;
  G.transport?.send('all', { t: 'act', kind: 'crucifix', payload: { down: true } });
}

/**
 * Take an investigator's raised crucifix off the host's list.
 *
 * The list holds what the investigators are holding right now. A crucifix
 * that was put away, or that burned down near the ghost, is not on it any
 * more, and the ghost must not be held off by it.
 *
 * @param playerId the investigator whose crucifix is no longer raised
 */
function dropRemoteCrucifix(playerId: string): void {
  for (let i = G.remoteCrucifix.length - 1; i >= 0; i--) {
    if (G.remoteCrucifix[i].by === playerId) G.remoteCrucifix.splice(i, 1);
  }
}

/**
 * The investigators who are talking right now.
 *
 * The voice controller knows who is speaking; the ghost cannot hear it on its
 * own, so the set is handed to it.
 */
function speakingIds(): Set<string> {
  return new Set((G.voice?.peers ?? []).filter((p) => p.talking).map((p) => p.id));
}

/**
 * Reused ghost context (wave 74): the controller no longer retains the
 * full context — update-flow helpers take it as a parameter and only
 * the getter fields are kept between frames — so one object serves
 * every call with all fields overwritten in ghostContext below. The
 * closures capture only live game state, never per-call values.
 */
const ghostCarryingScratch = new Map<string, string>();
const ghostSpeakingScratch = new Set<string>();
const ghostSaltScratch: { pos: Vec3; radius: number; remote?: boolean }[] = [];
const ghostProtectedScratch: { pos: Vec3; radius: number; by?: string }[] = [];
const ghostSmudgeScratch: { pos: Vec3; radius: number; secondsLeft: number }[] = [];
const ghostCtxScratch = {
  players: [] as PlayerState[],
  carrying: ghostCarryingScratch,
  level: G.level,
  dt: 0,
  time: 0,
  findPath: (from: Vec3, to: Vec3) =>
    G.levelGen?.findPath(G.level!.nav, from, to) ?? null,
  emit: (e: WorldEvent) => G.session?.emit(e),
  random: () => G.session?.rng.next() ?? Math.random(),
  protectedAt: (pos: Vec3) => G.equipment?.protectedAt?.(pos) ?? false,
  protectedRadius: 0,
  protectedHolder: null as Vec3 | null,
  playerPos: undefined as Vec3 | undefined,
  playerFlashlightOn: false,
  torchOnGhost: false,
  nearLight: false,
  saltPiles: ghostSaltScratch,
  protectedSpots: ghostProtectedScratch,
  speaking: ghostSpeakingScratch,
  scatterSalt: (pos: Vec3) => {
    // The host is the one that knows which pile the ghost walked over, and it
    // takes the pile off its own list, or the ghost is slowed by it forever.
    const index = G.remoteSalt.findIndex(
      (pile) => Math.hypot(pile.pos.x - pos.x, pile.pos.z - pos.z) < 0.25,
    );
    if (index >= 0) {
      G.remoteSalt.splice(index, 1);
      // The pile is scattered on the host's say-so, so the host also
      // records the disturbed-salt reading; nobody else can.
      G.equipment?.noteSaltDisturbed?.({
        signals: G.ghost?.evidenceSignals ?? new Map<string, number>(),
      });
    }
    G.transport?.send('all', {
      t: 'act',
      kind: 'saltScatter',
      payload: { pos },
    });
  },
  smudgePiles: ghostSmudgeScratch,
};

function ghostContext(playersIn?: PlayerState[]) {
  const players = playersIn ?? collectPlayerStates();
  ghostSmudgeScratch.length = 0;
  for (const s of G.equipment?.smudgeStates ?? []) {
    ghostSmudgeScratch.push({ pos: s.pos, radius: s.radius, secondsLeft: s.t });
  }
  // Bots burn on the host too: their smoke keeps driving the ghost
  // out long after the initial blindness, like the player's does.
  for (const eq of G.botEquipment.values()) {
    for (const s of eq.smudgeStates) {
      ghostSmudgeScratch.push({ pos: s.pos, radius: s.radius, secondsLeft: s.t });
    }
  }
  // What every investigator is holding, so a ghost can react to the tools in
  // their hands and not only to the one it can see.
  ghostCarryingScratch.clear();
  for (const p of players) {
    if (p.carrying) ghostCarryingScratch.set(p.id, p.carrying);
  }
  ghostCtxScratch.players = players;
  ghostCtxScratch.level = G.level;
  ghostCtxScratch.dt = 0;
  ghostCtxScratch.time = performance.now() / 1000;
  ghostCtxScratch.protectedRadius = G.equipment?.protectionRadius ?? 0;
  ghostCtxScratch.protectedHolder = G.equipment?.holderPosition ?? null;
  ghostCtxScratch.playerPos = G.player?.position;
  ghostCtxScratch.playerFlashlightOn = G.player?.flashlightOn ?? false;
  ghostCtxScratch.torchOnGhost = torchOnGhost();
  ghostCtxScratch.nearLight = nearLightAtGhost();
  ghostSaltScratch.length = 0;
  for (const pile of G.equipment?.saltPileStates ?? []) {
    if (!pile.broken) ghostSaltScratch.push({ pos: pile.pos, radius: pile.radius });
  }
  // Bots pour on the host too: their piles slow and scatter under the
  // ghost exactly like the host player's do.
  for (const eq of G.botEquipment.values()) {
    for (const pile of eq.saltPileStates) {
      if (!pile.broken) ghostSaltScratch.push({ pos: pile.pos, radius: pile.radius });
    }
  }
  for (const pile of G.remoteSalt) {
    ghostSaltScratch.push({ pos: pile.pos, radius: pile.radius, remote: true });
  }
  ghostProtectedScratch.length = 0;
  for (const spot of G.remoteCrucifix) ghostProtectedScratch.push(spot);
  // A bot's raised crucifix holds the ghost off where the bot stands.
  for (const [id, eq] of G.botEquipment.entries()) {
    const holder = eq.holderPosition;
    if (holder && eq.protectedAt(holder)) {
      ghostProtectedScratch.push({ pos: holder, radius: eq.protectionRadius, by: id });
    }
  }
  // Who is talking right now. The ghost cannot hear who is speaking on its
  // own, and the Yokai comes for a room that is being talked in.
  ghostSpeakingScratch.clear();
  for (const peer of G.voice?.peers ?? []) {
    if (peer.talking) ghostSpeakingScratch.add(peer.id);
  }
  return ghostCtxScratch;
}

/**
 * True when the player's torch is pointed at the ghost: the beam catches it.
 */
function torchOnGhost(): boolean {
  const p = G.player;
  const g = G.ghostState;
  if (!p || !g || !p.flashlightOn) return false;
  const cam = G.render?.camera;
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
function nearLightAtGhost(): boolean {
  const g = G.ghostState;
  if (!g) return false;
  for (const light of G.level?.lights ?? []) {
    if (light.intensity <= 0) continue;
    const d = Math.hypot(light.pos.x - g.pos.x, light.pos.z - g.pos.z);
    if (d < 4) return true;
  }
  return false;
}

function collectPlayerStates(): PlayerState[] {
  const states: PlayerState[] = [];
  const local = G.player?.frame();
  if (local) {
    states.push({
      id: G.selfId,
      pos: local.pos,
      yaw: local.yaw,
      pitch: local.pitch,
      crouch: local.crouch,
      sprint: local.sprint,
      sanity: local.sanity,
      stamina: local.stamina,
      flashlightOn: local.flashlightOn,
      dead: G.player!.dead,
      carrying: G.player!.carrying,
    });
  }

  // The AI investigators are part of the room, so they appear in the snapshot
  // and every client renders them.
  for (const bot of G.bots) {
    states.push({
      id: bot.id,
      pos: bot.state.pos,
      yaw: bot.state.yaw,
      pitch: 0,
      crouch: false,
      sprint: bot.state.sprint,
      sanity: bot.state.sanity,
      stamina: bot.state.stamina,
      // The bot's own torch, as the host set it. It used to be a constant
      // true here, which put a permanent beam in the room and held any
      // ghost that cannot move in light wherever the bot was looking.
      flashlightOn: bot.state.flashlightOn,
      dead: bot.state.dead,
      carrying: bot.state.carrying,
    });
  }

  const poses = G.session?.remotePoses() ?? {};
  for (const id in poses) {
    if (id === G.selfId) continue;
    const p = poses[id] as Pose;
    states.push({
      id,
      pos: { x: p.x, y: p.y, z: p.z },
      yaw: p.yaw,
      pitch: p.pitch,
      crouch: p.crouch,
      sprint: p.sprint,
      sanity: p.sanity,
      stamina: p.stamina,
      // Their own torch, as their pose says it is: a remote investigator
      // with the torch off is not lighting the room.
      flashlightOn: p.flashlightOn,
      dead: p.dead,
      carrying: p.carryingTool ?? null,
    });
  }
  return states;
}

/* ------------------------------------------------------------------ loop */

let poseAccum = 0;

/**
 * Keep only the nearest room lights switched on.
 *
 * The count of visible lights is held constant so three.js never has to recompile
 * the shaders while the player walks around. Swapping which lights are visible is
 * safe: WebGLPrograms keys the program on the light counts, not on the lights.
 */
function cullLights(): void {
  const lights = G.levelLights;
  if (!lights.length) return;
  const cam = G.render?.camera.position;
  if (!cam) return;
  cullLevelLights(lights, cam, ruleFor(G.render?.getQuality() ?? 'medium'));
}

/**
 * The performance overlay.
 *
 * The frame rate has never been measured on real hardware: every number this
 * repository has produced came from software rendering on a hosted runner.
 * The overlay lets a player read the real ones, and the draw call and
 * triangle counts are the numbers that decide whether a browser can hold a
 * frame rate at all.
 */
let perfOn = false;
let perfAt = 0;

/**
 * The frame meter: what one frame of this machine actually cost.
 *
 * The meter is told when a frame begins and when it ends. The frame time
 * comes from the browser's own frame timestamps, the JavaScript time from the
 * clock around the frame's work, and the draw calls, the triangles and the
 * lights from the renderer that drew the frame. The overlay prints that
 * reading and the budget it was measured against, so the numbers a player
 * reads are the numbers the game took.
 */
const perfMeter = new FrameMeter({
  frameReport: () => G.render?.frameReport() ?? null,
  getQuality: () => G.render?.getQuality() ?? 'medium',
  getRenderScale: () => G.render?.getRenderScale() ?? 1,
});

/**
 * The governor: the renderer follows the frame.
 *
 * It is given the renderer and the reading the meter took, and it says what
 * should change. The resolution goes first, because it is the cheapest thing
 * to lose and the one that costs the most to keep; the quality level goes
 * next, because it takes the post-processing chain and the shadow map with
 * it. Both are given back when the frame is under the budget again, and
 * neither is ever taken past the quality the player asked for.
 *
 * The reading it reads is the one the overlay prints. There is one
 * measurement in the game, and the governor and the player read the same one.
 */
let governor: AdaptiveQuality | null = null;

/**
 * Applies what the governor asks for.
 *
 * @param action what the governor wants changed
 */
function applyQualityAction(action: QualityAction): void {
  const render = G.render;
  if (!render) return;
  const scaleBefore = render.getRenderScale();
  const qualityBefore = render.getQuality();
  applyAction(render, action);
  const scaleAfter = render.getRenderScale();
  const qualityAfter = render.getQuality();
  // Something was given up, so the player is told: the picture is softer now
  // and they should know why. Nothing is said when it is given back.
  if (scaleAfter < scaleBefore) {
    G.ui?.toast(t('toast.resolutionLowered'));
    return;
  }
  if (QUALITY_ORDER.indexOf(qualityAfter) < QUALITY_ORDER.indexOf(qualityBefore)) {
    G.ui?.toast(t('toast.graphicsLowered'));
  }
}

/**
 * Lets the governor look at the frame.
 *
 * @returns what the governor wants changed, if anything
 */
function governQuality(): QualityAction | null {
  const gov = governor;
  if (!gov) return null;
  /** The same reading the overlay prints: one measurement, not two. */
  const reading = perfMeter.latestReading();
  const action = gov.update(reading, reading?.jsMs);
  if (!action) return null;
  applyQualityAction(action);
  return action;
}

/**
 * What the picture does when the investigator's fear changes.
 *
 * The hunt arriving and the investigator going down are the two moments the
 * game needs to say something with light.
 */
const fearState = { mode: '', dead: false };

/**
 * Let the picture show the fear.
 *
 * The colour grade follows the investigator's sanity: the corners close in,
 * the colours bleed apart and the image warps as the sanity goes. The hunt
 * arriving and the investigator dying both flash the screen.
 */
function updateThePicture(): void {
  const render = G.render;
  if (!render) return;
  const sanity = G.player ? Math.max(0, Math.min(100, G.player.sanity)) : 100;
  render.setDread(1 - sanity / 100);

  const mode = G.ghostState?.mode ?? '';
  if (mode === 'hunt' && fearState.mode !== 'hunt') render.triggerFlash(0.26);
  fearState.mode = mode;

  const dead = !!G.player?.dead;
  if (dead && !fearState.dead) render.triggerFlash(0.5);
  fearState.dead = dead;
}

function updatePerf(now: number): void {
  if (now - perfAt < 250) return;
  perfAt = now;
  // The overlay prints the measurement the game took, with its units and the
  // budget every number was measured against.
  G.ui?.setPerf(formatPerf(perfMeter.latestReading(), FRAME_BUDGET));
}

/**
 * The floor plan.
 *
 * The plan opens with M and stays open while the investigator moves, so it
 * is a tool rather than a picture. It shows the floor the investigator is
 * on, the truck, the rest of the team, the ghost while it can be seen and
 * the objective that has been placed in the building.
 */
/** Where this investigator last saw the ghost, and when. */
let ghostSighting: GhostSighting | null = null;

function updateFloorPlan(): void {
  const map = G.map;
  if (!map) return;
  if (G.input.consumePress('KeyM')) {
    if (G.phase === 'in_game') {
      const open = !(G.ui?.isMapOpen() ?? false);
      G.ui?.setMapOpen(open);
      // The plan is read with the mouse, so it takes the pointer back.
      if (open) G.input.releaseLock();
      else G.input.requestLock();
    } else {
      G.ui?.toast(t('toast.planDuringContract'));
    }
  }
  // Remember sightings even while the plan is shut: the mark is where
  // this investigator last saw the ghost, not where the host can see it.
  const seenGhost = G.ghostState;
  if (seenGhost?.visible) {
    ghostSighting = { pos: { ...seenGhost.pos }, at: performance.now() };
  } else if (!seenGhost) {
    ghostSighting = null;
  }
  if (!G.ui?.isMapOpen()) return;

  const markers: MapMarker[] = [];
  const player = G.player;
  if (player) {
    markers.push({ kind: 'player', pos: player.position, yaw: player.yaw });
  }
  // The rest of the team, so nobody gets left behind by accident.
  for (const state of collectPlayerStates()) {
    if (state.id === G.selfId) continue;
    markers.push({ kind: 'ally', pos: state.pos });
  }
  // The ghost, where this investigator last saw it. The snapshot's
  // visibility is computed against the host's own view, so the live
  // position would hand every client the host's sightings; the frozen
  // last-seen mark (and its recency window) is this client's knowledge.
  const ghostMarker = ghostSightingMarker(ghostSighting, performance.now());
  if (ghostMarker) markers.push(ghostMarker);
  // The truck.
  const van = G.level?.vanSpawn;
  if (van) markers.push({ kind: 'van', pos: van });
  // The objective that was placed in the building, but only once the
  // investigator has it: the plan does not hand out where the bone is.
  const item = G.objectives?.item;
  if (item?.pos && G.objectives?.carrierId === G.selfId) {
    markers.push({ kind: 'objective', pos: item.pos, label: G.objectiveKind });
  }

  const floor = player ? map.floorAt(player.position.y) : 0;
  map.draw({ floor, markers });

  const label = document.getElementById('map-summary');
  if (label) {
    const rooms = G.level?.rooms.filter((r) => (r.floor ?? 0) === floor).length ?? 0;
    const floorLabel = floorName(floor);
    label.textContent =
      rooms === 1
        ? t('map.summary.rooms.one', { floor: floorLabel })
        : t('map.summary.rooms', { floor: floorLabel, rooms });
  }
}
/**
 * Per-frame scratch for the bot loop and the sanity light read. Both are
 * filled and consumed synchronously inside frame(): the bot behaviour
 * copies what it keeps (level, carrying, the smudge anchor) and reads
 * the rest only during its update, and lightLevelAt keeps no reference
 * to its list. So one context object serves every bot every frame
 * instead of a fresh literal, four closures, and a fresh teammate
 * snapshot per bot. The loop sets currentBot before each bot's
 * tick/update and clears it after (behaviour calls the delegating
 * closures only inside that update); useTool alone is rebuilt per bot
 * because it captures that bot's own kit.
 */
const FALLBACK_VAN_POS: Vec3 = { x: 0, y: 1, z: 0 };
const EMPTY_TOOLS: readonly string[] = [];
let currentBot: BotController | null = null;
const botRestoreSanity = (amount: number): boolean =>
  currentBot !== null && currentBot.restoreSanity(amount);
const botTeammates: Vec3[] = [];
const botCtxScratch = {
  level: G.level,
  dt: 0,
  ghostPos: G.ghostState?.pos ?? null,
  ghostBlinded: G.ghostState?.mode === 'frozen',
  ghostMode: G.ghostState?.mode,
  ghostVisible: false,
  noMedication: G.profile?.noMedication ?? false,
  lastGhostPos: G.lastGhostPos,
  contractComplete: false,
  vanPos: FALLBACK_VAN_POS,
  findPath: (nav: unknown, from: Vec3, to: Vec3) =>
    G.levelGen?.findPath(nav as never, from, to) ?? null,
  random: () => G.session?.rng.next() ?? Math.random(),
  useTool: (
    _toolId: string,
  ):
    | boolean
    | {
        evidence?: string;
        tool?: string;
        value?: number | string;
        unreliable?: boolean;
        recorded?: boolean;
      } => false,
  say: (text: string): void => {
    if (currentBot) G.session?.chat(text, currentBot.id);
  },
  carrying: null as string | null,
  tools: EMPTY_TOOLS,
  teammatePositions: botTeammates,
};
/** Reused merged light list for the sanity read; the reader keeps no reference. */
const lightScratch: Parameters<typeof lightLevelAt>[0][number][] = [];

/**
 * Wave-73 scratch contexts, each proven transient by retention audit:
 * the objectives system copies readingsCount/vanPos and calls
 * emit/ghostNear inline; the audio director iterates events and reads
 * player/ghost fields during update; equipment reads its context
 * during tick/use, and its emit path reenters only event handling
 * (throwProp/swingDoor/toast), never equipment. The ghost controller
 * is the exception — it retains its context in this.ctx — so
 * ghostContext is deliberately not scratched.
 */
const FALLBACK_POS: Vec3 = { x: 0, y: 0, z: 0 };
const sharedRandom = (): number => G.session?.rng.next() ?? Math.random();
let objectivesDt = 0;
const objectivesGhostNear = (pos: Vec3): boolean => {
  // The ghost must linger on the item before it breaks it, and never in
  // the opening moments of a contract.
  if (G.contractElapsed < OBJECTIVE_GRACE_SECONDS) return false;
  if (
    !G.ghostState ||
    Math.hypot(G.ghostState.pos.x - pos.x, G.ghostState.pos.z - pos.z) > 1.6
  ) {
    G.ghostLinger = 0;
    return false;
  }
  G.ghostLinger += objectivesDt;
  return G.ghostLinger > 1.5;
};
const objectivesEmit = (event: {
  kind: WorldEventKind;
  pos?: Vec3;
  id?: string;
  data?: Record<string, unknown>;
}): void => {
  G.session?.emit({
    kind: event.kind,
    pos: event.pos,
    id: event.id,
    data: event.data,
  });
  // The item changed hands (or was lost): refresh the published
  // placement and republish, so a host takeover adopts the carrier
  // instead of stranding the item at its spawn point.
  if (
    event.kind === 'objectivePickup' ||
    event.kind === 'objectiveDrop' ||
    event.kind === 'objectiveDestroyed'
  ) {
    syncContractItem();
    G.session?.publishState();
  }
};
const objectivesCtxScratch = {
  level: G.level,
  players: [] as PlayerState[],
  dt: 0,
  time: 0,
  vanPos: FALLBACK_VAN_POS,
  ghostPos: null as Vec3 | null,
  ghostNear: objectivesGhostNear,
  readingsCount: 0,
  random: sharedRandom,
  emit: objectivesEmit,
};
/** Distinct reliable evidence ids this frame; dedupe scratch for the count below. */
const reliableScratch: string[] = [];
const directorPlayerScratch = {
  pos: FALLBACK_POS,
  carrying: null as string | null,
  flashlightOn: false,
  sanity: 100,
  moving: false,
  sprinting: false,
  surface: 'wood',
};
const directorGhostScratch: {
  id: string;
  audio: NonNullable<typeof G.ghostState>['audio'] | undefined;
  pos: Vec3;
  mode: string;
  distance: number;
  visible: boolean;
} = {
  id: '',
  audio: undefined,
  pos: FALLBACK_POS,
  mode: '',
  distance: Infinity,
  visible: false,
};
const directorEventsList: typeof G.pendingEvents = [];
const directorEventsScratch = {
  events: directorEventsList,
  local: undefined as { kind: string; pos?: Vec3 } | undefined,
};
const directorCtxScratch: {
  player: typeof directorPlayerScratch;
  ghost: typeof directorGhostScratch | null;
  active: boolean;
  events: typeof directorEventsScratch;
  dt: number;
} = {
  player: directorPlayerScratch,
  ghost: null,
  active: true,
  events: directorEventsScratch,
  dt: 0,
};

function frame(now: number): void {
  requestAnimationFrame(frame);
  // The meter is told when the frame begins: the frame time is the time
  // between the browser's own frames, not the game's clamped clock.
  perfMeter.beginFrame(now);
  // The raw frame time, before it is clamped for the simulation, is what the
  // overlay reports.
  const raw = (now - G.last) / 1000;
  const dt = Math.min(0.05, raw);
  G.last = now;
  G.menuTime += dt;

  // F3 shows what a frame actually costs on this machine.
  if (G.input.consumePress('F3')) {
    perfOn = !perfOn;
    G.ui?.setPerf(perfOn ? 'measuring' : null);
  }
  if (perfOn) updatePerf(now);
  // The session keeps the room's clock: it republishes the contract on a
  // timer and interpolates the investigators between the frames the wire
  // delivers, so the ghost moves smoothly instead of jumping.
  G.session?.advance(dt);
  updateThePicture();
  updateFloorPlan();
  G.thrown?.update(dt);
  updateDoors(dt, G.player?.position);

  // Push to talk works anywhere: hold V.
  if (G.voice) {
    const talking = G.input.isDown('KeyV');
    if (talking !== G.voice.talking) G.voice.setPushToTalk(talking);
    // The indicator follows the talk state, in the lobby and in a contract alike.
    G.ui?.setVoice(G.voice.talking);
  }

  // Escape opens the pause menu, and the game only advances when it is closed.
  if (G.input.escapePressed) {
    G.input.escapePressed = false;
    if (G.phase === 'in_game') {
      // Escape closes the evidence board first; only then does it pause.
      if (G.ui?.isVisible('journal')) {
        G.ui?.hideJournal();
      } else {
        G.ui?.togglePause();
        if (G.ui?.isPaused()) G.input.releaseLock();
      }
    }
  }

  // Only the nearest room lights are lit. Every extra light costs a shading
  // pass per pixel, and a building has a lot of them.
  cullLights();
  updateWitnessProps(dt);

  // The menu shows the building itself: the framed room, drifting a
  // little around the corner it was framed from.
  if (G.phase === 'lobby' && G.menuLevel && G.render) {
    const cam = G.render.camera;
    cam.position.set(
      G.menuCam.x + Math.sin(G.menuTime * 0.12) * 0.45,
      G.menuCam.y,
      G.menuCam.z + Math.cos(G.menuTime * 0.09) * 0.45,
    );
    cam.rotation.set(0, 0, 0);
    cam.rotateY(G.menuCam.yaw + Math.sin(G.menuTime * 0.07) * 0.16);
    cam.rotateX(G.menuCam.pitch + Math.sin(G.menuTime * 0.05) * 0.02);
  }

  if (G.phase === 'in_game' && !G.ui?.isPaused()) {
    G.contractElapsed += dt;
    // How much of the level's own light reaches the investigator, so the
    // sanity rule can tell a lamp-lit room from a dark corridor.
    const at = G.player?.position;
    if (G.player && at) {
      // Every light that reaches the investigator: the fitting in the room
      // and the flames and the moonlight. The rules read a shorter list on
      // purpose, so the nerve has to read both.
      lightScratch.length = 0;
      if (G.level) {
        for (const practical of G.level.practicals ?? []) lightScratch.push(practical);
        for (const light of G.level.lights) lightScratch.push(light);
      }
      G.player.lightLevel = lightLevelAt(lightScratch, at);
    }
    G.player?.update(dt);
    G.physics?.stepWorld(dt);
    updateAudio(dt);
    handleActions(dt);

    // Publish our own pose so other peers can render this avatar, at the
    // configured input rate (CONFIG.net.inputHz): accumulator-gated so
    // high-refresh clients do not churn the relay several-fold, with
    // the remainder carried so cadence holds at any frame rate. One
    // publish per frame maximum, so a stalled frame cannot burst.
    poseAccum += dt;
    const poseStep = 1 / CONFIG.net.inputHz;
    if (poseAccum >= poseStep && G.player) {
      poseAccum -= poseStep;
      // Late-join prop fidelity (wave 66): the host keeps the published
      // match prop/flight truth current at pose cadence, so the next
      // session state publish carries it to late joiners. A takeover
      // host runs this same block, so no special case is needed.
      if (G.transport?.isHost && G.thrown && G.session) {
        G.session.match.props = G.thrown.landedTransforms();
        G.session.match.flights = G.thrown.flightSnapshots();
        G.session.match.doors = (G.level?.doors ?? []).map((d) => ({
          id: d.id,
          open: d.open,
        }));
      }
      const f = G.player.frame();
      G.transport?.setUserValue(POSE_KEY, {
        x: f.pos.x,
        y: f.pos.y,
        z: f.pos.z,
        yaw: f.yaw,
        pitch: f.pitch,
        crouch: f.crouch,
        sprint: f.sprint,
        dead: G.player.dead,
        sanity: f.sanity,
        stamina: f.stamina,
        flashlightOn: f.flashlightOn,
        // The device actually in this investigator's hand.
        carryingTool: G.equipment?.carrying ?? null,
        // Carrier claim (wave 55): publish the objective item kind only
        // while this machine's objectives system records us as carrier,
        // so a future host can adopt it after a takeover.
        carryingItem:
          G.objectives?.carrierId === G.selfId
            ? (G.objectives?.item?.kind ?? G.objectiveKind)
            : null,
      } satisfies Pose);
    }

    // Host simulates the ghost and publishes the frame. A host without a
    // ghost still publishes, with no ghost in the frame, so the others keep
    // receiving the players and the events instead of freezing.
    if (G.transport?.isHost) {
      const players = collectPlayerStates();
      if (G.ghost) {
        const ctx = ghostContext(players);
        ctx.dt = dt;
        ctx.players = players;
        G.ghost.update(dt, ctx);
        // The host never receives its own snapshot, so it must read the ghost's state
        // directly. Without this the host cannot see its own ghost, photograph it, or
        // play its sounds in the right place.
        G.ghostState = G.ghost.state;
        // The bots hear the ghost rather than track it: its voice carries twelve
        // metres, so the team only learns where it was while somebody alive is
        // that close, and the last place they heard it is where they look.
        const ghostAt = G.ghostState.pos;
        for (const state of ctx.players) {
          if (state.dead) continue;
          if (
            Math.hypot(state.pos.x - ghostAt.x, state.pos.z - ghostAt.z) <=
            GHOST_EARSHOT
          ) {
            G.lastGhostPos = { x: ghostAt.x, y: ghostAt.y, z: ghostAt.z };
            break;
          }
        }
      }
      // The host is the only machine that knows whether a camera can see
      // the ghost, so the answer travels with the snapshot.
      const ghost = G.ghost;
      G.session?.publishSnapshot(
        players,
        ghost
          ? { ...ghost.state, cameraVisible: cameraCanSeeGhost() }
          : G.frozenGhostFrame
            ? { ...G.frozenGhostFrame, cameraVisible: false }
            : null,
      );
    }

    // Equipment keeps running so the EMF needle and the thermometer stay live.
    // The frame the other players receive says what this one is holding, so a
    // ghost can react to the tools in their hands.
    if (G.player && G.equipment) G.player.carrying = G.equipment.carrying;
    syncHeldTool(dt);

    G.equipment?.tick(dt, equipmentContext());

    // The crucifix burns down near the ghost, and the host holds the raised
    // crucifixes of the whole team: the host has to be told when this one is
    // spent.
    reportCrucifixSpent();

    // A tell the ghost left itself: the salt it scattered, the flame it put
    // out. The host is the only machine that simulates the ghost, so it is
    // the only one that can see them happen.
    if (G.transport?.isHost) {
      const reading = G.equipment?.takeGhostReading?.();
      if (reading) {
        G.session?.recordEvidence(
          reading.evidence,
          reading.tool,
          reading.value,
          G.selfId,
          reading.unreliable,
        );
        G.ui?.toast(reading.label);
      }
    }

    // The audio director decides what the player hears.
    const p = G.player;
    directorPlayerScratch.pos = p?.position ?? FALLBACK_POS;
    directorPlayerScratch.carrying = G.equipment?.carrying ?? null;
    directorPlayerScratch.flashlightOn = p?.flashlightOn ?? false;
    directorPlayerScratch.sanity = p?.sanity ?? 100;
    directorPlayerScratch.moving = (p?.speed ?? 0) > 0.4;
    directorPlayerScratch.sprinting = p?.sprint ?? false;
    directorPlayerScratch.surface = p
      ? footstepSurface(G.physics?.surfaceAt(p.position))
      : 'wood';
    if (G.ghostState) {
      // The id lets the director ask the rules table how far this
      // ghost's own voice carries. On the host this reads the
      // controller's own state by certainty (wave 58): the snapshot echo
      // in G.ghostState is wire-shaped with the id stripped for secrecy.
      directorGhostScratch.id = G.ghost?.state.id ?? G.ghostState.id;
      directorGhostScratch.audio = G.ghostState.audio;
      directorGhostScratch.pos = G.ghostState.pos;
      directorGhostScratch.mode = G.ghostState.mode;
      directorGhostScratch.distance = p
        ? Math.hypot(
            G.ghostState.pos.x - p.position.x,
            G.ghostState.pos.z - p.position.z,
          )
        : Infinity;
      directorGhostScratch.visible = G.ghostState.visible;
    }
    directorCtxScratch.ghost = G.ghostState ? directorGhostScratch : null;
    directorEventsList.length = 0;
    for (const ev of G.pendingEvents) directorEventsList.push(ev);
    G.pendingEvents.length = 0;
    // One moment at a time: the tool in the hand first, then the moments
    // that bracket the contract, one per frame.
    directorEventsScratch.local = G.localSound ?? G.localSounds.shift();
    directorCtxScratch.dt = dt;
    G.director?.update(directorCtxScratch);
    // The sound of a tool is heard once, on the frame it was used.
    G.localSound = undefined;

    // The objective item: carried out of the building, or lost to the ghost.
    if (G.objectives && p) {
      objectivesDt = dt;
      // Sealed-relic gate supply: distinct reliable readings on the
      // board, counted in place (the dedupe reliableEvidence does,
      // without its result array).
      reliableScratch.length = 0;
      for (const item of G.journalEntries) {
        const evidenceId =
          typeof item === 'string'
            ? item
            : item && typeof item.evidence === 'string' && !item.unreliable
              ? item.evidence
              : null;
        if (evidenceId !== null && !reliableScratch.includes(evidenceId)) {
          reliableScratch.push(evidenceId);
        }
      }
      objectivesCtxScratch.readingsCount = reliableScratch.length;
      objectivesCtxScratch.level = G.level;
      objectivesCtxScratch.players = collectPlayerStates();
      objectivesCtxScratch.dt = dt;
      objectivesCtxScratch.time = performance.now() / 1000;
      objectivesCtxScratch.vanPos = G.level?.spawnPoints[0] ?? FALLBACK_VAN_POS;
      objectivesCtxScratch.ghostPos = G.ghostState?.pos ?? null;
      G.objectives.update(dt, objectivesCtxScratch);

      // The host ends the contract and pays for it. The machine that
      // finished the objective tells the host, and the host decides.
      if (G.phase === 'in_game') {
        if (G.objectives.destroyed()) {
          reportObjective('lost');
        } else if (objectiveComplete()) {
          reportObjective('done');
        }
      }
    }

    // Safety net: a player who falls out of the world is put back on the floor.
    if (G.player && G.spawnPoint) {
      const p = G.player.position;
      // Compare against the building floor, not the spawn, so a player who walks
      // out of the house is also rescued.
      const floor = G.level?.bounds?.min?.y ?? 0;
      if (p.y < floor - 1.2 || p.y < G.spawnPoint.y - 3) {
        G.player.placeAt({
          x: G.spawnPoint.x,
          y: G.spawnPoint.y + playerFootOffset,
          z: G.spawnPoint.z,
        });
        // Rescue the player quietly; the toast would fire on every step of a gap.
        G.fallRescues++;
      }
    }

    // AI investigators.
    if (G.transport?.isHost) {
      // One snapshot serves every bot's teammate list: positions are the
      // bots' live state vectors, so a bot updated earlier in this loop
      // is seen at its new place through the same references.
      const botFrameStates = collectPlayerStates();
      for (const bot of G.bots) {
        const botEquipment = G.botEquipment.get(bot.id) ?? G.equipment;
        currentBot = bot;
        // The bots carry the torch the way the player does: whether it is
        // lit is the player's business, so the beam that can hold a ghost
        // is the player's beam and not a beam the team cannot switch off.
        // A player who turns their torch off (F) releases every ghost the
        // bots were holding, which is also what the capture script does
        // when it needs the ghost to come.
        bot.state.flashlightOn = G.player?.flashlightOn === true;
        botEquipment?.tick(
          dt,
          equipmentContextAt(bot.state.pos, botRestoreSanity, bot.id),
        );
        // A bot uses a tool where it stands and records what it learns.
        // This closure is rebuilt per bot because it captures that bot's
        // own kit; everything else on the context is the shared scratch.
        botCtxScratch.useTool = (toolId: string) => {
          const eq = botEquipment;
          if (!eq) return false;
          // A pill puts the investigator who took it back on their feet.
          // The team shares its kit, but not its nerves.
          const reading = eq.use(
            toolId,
            equipmentContextAt(bot.state.pos, botRestoreSanity, bot.id),
          );
          if (!reading || reading.negative) return false;
          // Only a reading the journal knows about is evidence. The bot is
          // told WHICH reading was recorded (BotToolResult) so it can name
          // the evidence and the room instead of filing a generic line.
          if (!G.evidenceDefs.some((e) => e.id === reading.evidence)) {
            return {
              evidence: reading.evidence,
              tool: reading.tool,
              value: reading.value,
              unreliable: reading.unreliable,
              recorded: false,
            };
          }
          G.session?.recordEvidence(
            reading.evidence,
            reading.tool,
            reading.value,
            bot.id,
            reading.unreliable,
          );
          return {
            evidence: reading.evidence,
            tool: reading.tool,
            value: reading.value,
            unreliable: reading.unreliable,
            recorded: true,
          };
        };
        // Every field is overwritten before the update reads it; see the
        // scratch declaration above frame() for why reuse is sound.
        botCtxScratch.level = G.level;
        botCtxScratch.dt = dt;
        botCtxScratch.ghostPos = G.ghostState?.pos ?? null;
        botCtxScratch.ghostBlinded = G.ghostState?.mode === 'frozen';
        // Confirmed hunt/manifestation only: without these the bots cannot
        // tell "it is hunting" from "something is close" and cry wolf.
        botCtxScratch.ghostMode = G.ghostState?.mode;
        botCtxScratch.ghostVisible = G.ghostState?.visible === true;
        botCtxScratch.noMedication = G.profile?.noMedication ?? false;
        botCtxScratch.lastGhostPos = G.lastGhostPos;
        botCtxScratch.contractComplete = G.contractComplete;
        botCtxScratch.vanPos = G.level?.spawnPoints[0] ?? FALLBACK_VAN_POS;
        // What the bot is holding, and what it has to hand — from its
        // own kit, not the host player's.
        botCtxScratch.carrying = botEquipment?.carrying ?? 'flashlight';
        botCtxScratch.tools = botEquipment?.inventory ?? EMPTY_TOOLS;
        // Where the rest of the team is, so the bots can group up. The
        // list comes from every investigator in the room, this bot
        // included, so it is filtered: a bot that finds itself as its
        // nearest teammate never regroups and pulls the whole team to
        // its own room.
        botTeammates.length = 0;
        for (const state of botFrameStates) {
          if (!state.dead && state.id !== bot.id) botTeammates.push(state.pos);
        }
        bot.update(dt, botCtxScratch);
      }
      currentBot = null;
    }

    updateRemoteAvatars(dt);

    // The ghost's body follows its simulation. The silhouette is baked at
    // construction, so when the match's ghost id differs from the body's —
    // a later contract, or the id arriving after the body was built — the
    // old body is disposed and rebuilt for the ghost that is actually here.
    if (G.ghostAvatar && G.ghostState && G.render) {
      const wantedGhostId =
        G.session?.match.ghostId ?? G.ghost?.state.id ?? G.ghostState.id;
      if (wantedGhostId && G.ghostAvatar.ghostId !== wantedGhostId) {
        G.render.scene.remove(G.ghostAvatar.group);
        G.ghostAvatar.dispose();
        G.ghostAvatar = new GhostAvatar(wantedGhostId);
        G.render.scene.add(G.ghostAvatar.group);
      }
    }
    if (G.ghostAvatar && G.ghostState) {
      G.ghostAvatar.update(
        G.ghostState.pos,
        G.ghostState.mode,
        G.ghostState.visible,
        dt,
        // The ghost turns to face whoever is looking at it.
        G.player?.position,
      );
    }
  }

  // The HUD is a readout of the game, not part of it, so it is written while
  // the game is paused too: the pause screen names the belt from the same
  // model, and a menu that opens before the first frame of the contract had
  // nothing on it until the player resumed.
  if (G.phase === 'in_game') updateHud();

  G.render?.render();
  // The frame is over: the meter reads the renderer, which has just counted
  // the calls and the triangles this frame submitted.
  perfMeter.endFrame();
  // The frame is measured, so the governor can look at the same reading the
  // overlay prints and decide what the next frame should cost.
  governQuality();
  G.input.endFrame();
}

function updateRemoteAvatars(dt: number): void {
  const poses = G.session?.remotePoses() ?? {};
  for (const id in poses) {
    if (id === G.selfId) continue;
    const a = ensureAvatar(id);
    const p = poses[id] as Pose;
    a.setTarget(p.x, p.y, p.z, p.yaw);
    a.setCrouch(p.crouch);
    a.setDead(p.dead);
    a.setPitch(p.pitch);
    a.setFlashlight(p.flashlightOn);
    a.setCarrying(p.carryingTool ?? null);
    a.setVisible(true);
  }
  for (const a of G.avatars.values()) a.update(dt);
}

/**
 * Per-frame audio: the listener follows the camera, footsteps are triggered by distance
 * travelled (not by a timer) so they always match the movement, and the ambience bed is
 * tied to the map.
 */
let stepAccum = 0;
let lastFoot = { x: 0, y: 0, z: 0 };
/** Wall-clock time at which a dead investigator returns, or 0 when they are up. */
let respawnAt = 0;
/** How long an investigator stays down before returning to the truck. */
const RESPAWN_MS = 8000;

function updateAudio(dt: number): void {
  const audio = G.audio;
  const cam = G.render?.camera;
  if (!audio || !cam) return;

  const p = G.player?.position;
  if (p) {
    const fwd = {
      x: -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x),
      y: -Math.sin(cam.rotation.x),
      z: -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x),
    };
    const up = { x: 0, y: 1, z: 0 };
    audio.setListener(
      { x: cam.position.x, y: cam.position.y, z: cam.position.z },
      fwd,
      up,
    );

    const travelled = Math.hypot(p.x - lastFoot.x, p.z - lastFoot.z);
    stepAccum += travelled;
    const stride = G.player?.sprint ? 1.05 : 0.78;
    if (stepAccum >= stride) {
      stepAccum = 0;
      lastFoot = { x: p.x, y: p.y, z: p.z };
      const surface = footstepSurface(G.physics?.surfaceAt(p));
      audio.playOneShot('footstep:' + surface, {
        gain: 0.42 + Math.random() * 0.14,
        rate: 0.88 + Math.random() * 0.24,
      });
    }
  }

  // Respawn timer: dead players come back at the van unless this is challenge mode.
  // It runs on the wall clock: on a slow machine a frame-clamped timer would keep the
  // investigator dead for minutes.
  if (G.player?.dead && G.difficulty !== 'challenge') {
    if (respawnAt === 0) respawnAt = performance.now() + RESPAWN_MS;
    if (performance.now() >= respawnAt) {
      respawnAt = 0;
      respawnPlayer();
    }
  } else {
    respawnAt = 0;
  }
}

/**
 * End the contract. The host decides the outcome and tells everyone; the results screen
 * then returns the group to the truck for the next contract.
 */
/**
 * Whether the contract's objective has been met.
 *
 * The rules live in src/game/objectives/rules.ts, where every objective the
 * lobby offers has one, and where they can be measured. Every objective the
 * lobby offers must be winnable, otherwise a player can pick one and be
 * unable to finish it.
 */
function objectiveComplete(): boolean {
  const kind = G.objectiveKind;
  if (kind === 'identify') {
    // The contract is won when the team submits the ghost from the board, not
    // the moment the board notices: the reading that names it is the last
    // thing the investigator does, not the last thing the game does.
    return false;
  }
  if (kind === 'bone' || kind === 'urn' || kind === 'relic') {
    return (
      !!G.objectives &&
      G.objectives.carrierId === G.selfId &&
      G.objectives.isDelivered(G.level?.spawnPoints[0] ?? { x: 0, y: 1, z: 0 })
    );
  }
  if (kind === 'photo') {
    return G.objectivePhotographed;
  }
  if (kind === 'smudge') {
    return G.objectiveSmudged;
  }
  if (kind === 'escape') {
    // Getting out of the building with the objective done.
    return (
      !!G.objectives &&
      G.objectives.carrierId === G.selfId &&
      G.objectives.isDelivered(G.level?.spawnPoints[0] ?? { x: 0, y: 1, z: 0 })
    );
  }
  return false;
}

/** The line on the results screen for the objective that was completed. */
function objectiveWonText(): string {
  switch (G.objectiveKind) {
    case 'bone':
    case 'urn':
    case 'relic':
      return t('results.reason.carried');
    case 'photo':
      return t('results.reason.photographed');
    case 'smudge':
      return t('results.reason.smudged');
    case 'escape':
      return t('results.reason.escaped');
    default:
      return t('results.reason.identifiedUnknown');
  }
}

/**
 * The evidence the ghost in the building leaves behind.
 *
 * The ghost publishes every field over a fixed range, so a field at zero
 * means either that the ghost is too far away or that this ghost leaves no
 * such evidence. Only the evidence list tells the two apart, and a tool
 * that reaches further than the published field needs to know.
 */
function currentGhostEvidence(): readonly string[] | undefined {
  if (G.ghostState?.evidence) return G.ghostState.evidence;
  const id = G.session?.match.ghostId;
  if (!id) return undefined;
  return G.ghostRoster.find((g) => g.id === id)?.evidence;
}

/**
 * Whether a camera can see the ghost right now.
 *
 * The ghost lives on the host, so the host is the one that knows: a client
 * reads the answer off the snapshot the host publishes.
 */
function cameraCanSeeGhost(): boolean {
  if (G.transport?.isHost && G.ghost) {
    return G.ghostFactory?.isVisibleToCamera?.(G.ghost) ?? true;
  }
  return G.ghostState?.cameraVisible ?? true;
}

/**
 * The ghost's definition for this contract: the roster entry with the tier
 * applied to it.
 *
 * The difficulty profile scales how the ghost behaves - how fast it roams, how
 * eagerly it hunts, the sanity it hunts at, how often it comes on its own and
 * the tier it plays by - and the same definition is built again when a room
 * changes hands, so the ghost that takes over is the ghost that was there.
 */
function ghostDef(base: GhostDefLike): GhostDefLike {
  const profile = G.profile;
  return {
    ...base,
    speed: base.speed * (profile?.ghostSpeed ?? 1),
    aggression: Math.min(1, base.aggression * (profile?.aggression ?? 1)),
    // The roster threshold passes through untouched: the ghost brain adds
    // the tier bonus itself, on every threshold path, so conditional
    // ghosts cannot silently ignore the tier.
    huntSanityThreshold: base.huntSanityThreshold,
    // How often the ghost is allowed to come for somebody on its own, when
    // the team has not yet broken.
    huntFrequency: profile?.huntFrequency ?? 0.6,
    // The tier the contract is played on, so the ghost plays by it: how
    // often it works the world over, how fast it bleeds the nerve, and
    // whether it ever stops hunting.
    tier: currentTier(),
  };
}

/**
 * Take the contract over from a host that has left.
 *
 * The room's next peer owns the room now, and the contract goes with it: the
 * same ghost, the same tier, the same journal and the same objective, and the
 * ghost carries on from where it was standing.
 */
function takeOverContract(whoLeft: string): void {
  const session = G.session;
  if (!session) return;
  const me = session.match.players[G.selfId];
  if (me) me.isHost = true;
  delete session.match.players[whoLeft];
  // The tier goes with the room: the new owner plays the tier the night was
  // started on, whatever its own lobby said. The tier is in the state the
  // room published, so the new owner reads it off there.
  const tier = session.match.difficulty;
  if (
    (tier === 'easy' ||
      tier === 'medium' ||
      tier === 'insane' ||
      tier === 'challenge') &&
    tier !== G.difficulty
  ) {
    G.difficulty = tier;
    applyDifficultyProfile();
  }
  takeOverGhost();
  // The objective item carries on too: adopt the carrier the room's last
  // publication recorded, so this machine does not strand the item at its
  // spawn point while another investigator still carries it (and cannot
  // pick up a second copy of it here).
  const adoptedItem = session.match.contract?.item;
  if (adoptedItem?.carrierId && G.objectives) {
    G.objectives.restoreCarrier(
      adoptedItem.carrierId,
      adoptedItem.pos,
      adoptedItem.kind,
    );
  } else if (adoptedItem && G.objectives) {
    // Wave 55 fallback: the published carrierId only ever names the host
    // itself (remote pickups are invisible to host objectives), so adopt
    // from a fresh pose carrier claim instead. Cross-checks: kind must
    // match the contract item, claimant must be a session player other
    // than the departed host, alive, and the claim younger than 5 s
    // (poses publish at 30 Hz, so 5 s is >100 missed publishes of slack
    // for slow frames). A forged claim can at worst misplace the item
    // on this host; delivery still requires the carrier pose at the van.
    const claims = session.remotePoses();
    for (const [pid, pose] of Object.entries(claims)) {
      if (pose.carryingItem !== adoptedItem.kind) continue;
      if (pose.dead || pose.age > 5000) continue;
      if (!session.match.players[pid] || pid === whoLeft) continue;
      G.objectives.restoreCarrier(
        pid,
        { x: pose.x, y: pose.y, z: pose.z },
        adoptedItem.kind,
      );
      break;
    }
  }
  // The contract carries on with the room: the new owner republishes the state
  // it holds, so a machine that joins later is told where the objective item
  // goes.
  session.publishState();
  G.ui?.toast(t('toast.hostLeftYouHaveContract'));
}

/**
 * Put the ghost in this machine's hands.
 *
 * The ghost is the one part of a contract that is a simulation rather than a
 * value, so it cannot simply be written down. The new host rebuilds it from
 * the contract's own record - the ghost the contract drew and the tier it is
 * played on - and it starts again where it was standing.
 */
/** The roster entry for the ghost in the last frame, or undefined if none is certain. */
function resolveGhostBase(
  snapshot: Pick<GhostSnapshot, 'id' | 'evidence'> | null | undefined,
): GhostDefLike | undefined {
  const ghostId = G.session?.match.ghostId;
  const byMatch = ghostId ? G.ghostDefs.find((g) => g.id === ghostId) : undefined;
  if (byMatch) return byMatch;
  const byId = snapshot?.id ? G.ghostDefs.find((g) => g.id === snapshot.id) : undefined;
  if (byId) return byId;
  const evidence = snapshot?.evidence;
  if (evidence && evidence.length > 0) {
    const key = (list: readonly string[]): string => [...list].sort().join('|');
    const full = G.ghostDefs.filter((g) => key(g.evidence) === key(evidence));
    if (full.length === 1) return full[0];
    const first3 = [...evidence].sort().slice(0, 3).join('|');
    const hits = G.ghostDefs.filter(
      (g) => [...g.evidence].sort().slice(0, 3).join('|') === first3,
    );
    if (hits.length === 1) return hits[0];
  }
  return undefined;
}

function takeOverGhost(): void {
  if (!G.ghostFactory) return;
  const snapshot = G.ghostState;
  const base = resolveGhostBase(snapshot);
  if (!base) {
    // Nothing certain to rebuild from: hold the last frame instead of
    // letting the ghost vanish from the new owner's world.
    if (snapshot) G.frozenGhostFrame = snapshot;
    return;
  }
  if (G.session && G.session.match.ghostId !== base.id) {
    G.session.match.ghostId = base.id;
  }
  G.ghost = G.ghostFactory.createGhostController(ghostDef(base), ghostContext());
  G.frozenGhostFrame = null;
  // It carries on from where it was standing.
  const pos = snapshot?.pos;
  if (pos) {
    G.ghost.position.x = pos.x;
    G.ghost.position.y = pos.y;
    G.ghost.position.z = pos.z;
  }
}

/**
 * The tier the contract is being played on.
 *
 * The rules module owns the table; this is the one place the rest of the
 * game asks for it, so the ghost and the equipment cannot end up on
 * different tiers.
 */
function currentTier(): TierProfileLike | undefined {
  return G.rulesModule?.tierFor?.(G.difficulty);
}

/**
 * The id of the contract being played.
 *
 * A payout belongs to one night only, so the guard that stops a machine
 * paying twice can tell this contract from the last one.
 */
function contractIdOf(): string {
  const match = G.session?.match;
  return [match?.mapId ?? G.mapId, match?.seed ?? 0, match?.startedAt ?? 0].join(':');
}

/**
 * The people in the room, and whether they were still standing.
 *
 * The AI investigators are the game's stand-ins, not people: they count for
 * the survival bonus, but they take no share of the money, because there is
 * no wallet behind them and their cut would simply vanish.
 *
 * The host is the only machine that hears every death, so it is the only one
 * that can say who survived, and the award is split by that.
 */
function investigators(): { id: string; alive: boolean }[] {
  const roster = G.session?.match.players ?? {};
  const out: { id: string; alive: boolean }[] = [];
  for (const [id, info] of Object.entries(roster)) {
    if (info?.isBot) continue;
    const dead = G.deadPlayers.has(id) || (id === G.selfId && G.player?.dead === true);
    out.push({ id, alive: !dead });
  }
  // The machine playing is always part of the team, even before the lobby
  // has said so.
  if (!out.some((p) => p.id === G.selfId)) {
    out.push({ id: G.selfId, alive: G.player?.dead !== true });
  }
  return out;
}

/**
 * How many investigators were still standing, the AI ones included.
 *
 * The survival bonus is about the team that came out of the building, so the
 * AI investigators count towards it even though they take no money.
 */
function survivorsCount(): number {
  const roster = G.session?.match.players ?? {};
  let alive = 0;
  for (const id of Object.keys(roster)) {
    const dead = G.deadPlayers.has(id) || (id === G.selfId && G.player?.dead === true);
    if (!dead) alive++;
  }
  return alive;
}

/**
 * The award for a contract that was won, paid per investigator: every
 * living player receives the whole breakdown, and a dead player receives
 * it without the survival component. Party size changes neither amount.
 *
 * The numbers are real: the ghost's own difficulty rating. The results
 * screen used to pay a rating of three whatever happened, so a hard ghost
 * paid the same as a shy one.
 */
function buildPayout(
  outcome: 'win' | 'loss' | 'abort',
  contractId: string,
): PayoutPayload | null {
  const ghostDef = G.ghostRoster.find((g) => g.id === G.session?.match.ghostId);
  const players = investigators();
  const playersAlive = survivorsCount();
  // The rules layer owns the money. It decides what the night was worth from
  // the way the night ended, so the host, the report and the wallet all read
  // one model and cannot disagree about it. A night that was not won is paid
  // nothing at all.
  const reward = G.rulesModule?.contractOutcomeReward(
    outcome,
    G.difficulty,
    G.objectiveKind,
    ghostDef?.difficulty ?? 2,
    playersAlive,
  );
  if (reward && !reward.paid) return null;
  // No award, no payout: a build missing the rules layer or the economy has
  // no honest number to pay, and a made-up one is worse than none.
  const economy = G.economyModule;
  if (!reward || !economy?.publishPayout) {
    console.error('[main] no payout: rules or economy unavailable', outcome);
    return null;
  }
  const breakdown = reward.breakdown;
  // Per investigator, not a pot: every living player takes the whole
  // breakdown; a dead player loses only the survival component.
  const split = economy.publishPayout(
    breakdown.total,
    players.map((p) => ({ id: p.id, alive: p.alive })),
    contractId,
    breakdown.survival,
  );
  return {
    total: split.total,
    shares: split.shares,
    contractId,
    breakdown: {
      base: breakdown.base,
      difficulty: breakdown.difficulty,
      objective: breakdown.objective,
      ghost: breakdown.ghost,
      survival: breakdown.survival,
    },
  };
}

/**
 * Take this machine's share of the contract's money.
 *
 * The wallet is personal, so every machine credits itself and nobody else.
 * The wallet is also the only authority on whether a night has been paid: it
 * remembers the contracts it has paid, so a payout that arrives again — the
 * state is published again and again — is paid once.
 *
 * The application used to keep its own list of paid contracts on top of the
 * wallet's. That was two authorities and one of them wrong: it compared the
 * contract ids as they came, so every payout that carried no id collapsed
 * onto the empty string and every night after the first was dropped here,
 * before the wallet ever saw it.
 */
function applyPayout(payout: PayoutPayload): void {
  if (!G.economy) return;
  if (G.paidContractId === payout.contractId) return;
  G.paidContractId = payout.contractId;
  // Every machine keeps the payout it was handed, so every results screen
  // shows the same award and the same share. The client used to show
  // neither: it had no payout of its own, so its report said how much was
  // in the wallet and nothing about what the contract paid.
  G.payout = payout;
  // The wallet before this night's money lands, for the report's
  // before→after line. Captured once, before applyPayout credits it.
  G.walletBeforePayout ??= G.economy.money;
  const share = G.economy.applyPayout(payout, G.selfId);
  // The wallet is written down whether the night was paid or refused. A
  // refusal is still a night the wallet has been shown, and the guard that
  // stops the same night being paid a second time has to survive a reload:
  // a wallet that recorded the night and did not persist it would pay it
  // again after the page came back.
  saveWallet();
  if (share <= 0) return;
  G.ui?.toast(t('toast.contractPaid', { amount: share }));
}

/**
 * Tell the host that this machine finished the objective.
 *
 * The host owns the outcome and the money: the investigator who carried the
 * bone out of the building knows the objective is done, but the contract is
 * ended and paid by the host, so the news travels there.
 */
function reportObjective(state: 'done' | 'lost'): void {
  if (G.phase !== 'in_game') return;
  // One report a contract: the host ends the contract, so a second one
  // would only be noise.
  if (G.objectiveReported !== null) return;
  G.objectiveReported = state;
  if (G.transport?.isHost) {
    void finishMatch(
      state === 'done' ? 'win' : 'loss',
      state === 'done' ? objectiveWonText() : t('results.reason.objectiveLost'),
    );
    return;
  }
  G.transport?.send('all', { t: 'act', kind: 'objective', payload: { state } });
}

async function finishMatch(
  outcome: 'win' | 'loss' | 'abort',
  reason: string,
): Promise<void> {
  if (G.phase === 'post_game') return;
  G.phase = 'post_game';
  // The ghost leaves with the contract: frozen behind the results
  // screen it would hang mid-room for the whole debrief.
  G.ghostAvatar?.despawn();
  // The night is over, and it says so.
  cueSound('contractEnd');
  G.contractComplete = outcome === 'win';
  G.ui?.showHud(false);
  G.ui?.setLockHint(false);
  G.input.releaseLock();

  // The host owns the outcome and the money.
  //
  // It works the award out from the ghost's own rating and from how many
  // investigators were still standing, splits it between them and publishes
  // the split. Every machine then takes the share that belongs to it, so the
  // wallet stays personal and every screen shows the same numbers.
  const contractId = contractIdOf();
  if (G.transport?.isHost && G.session) {
    const payout = buildPayout(outcome, contractId);
    if (payout) {
      G.payout = payout;
      // The payout travels with the state and nowhere else. It used to go
      // out in a message of its own as well, so every machine was handed
      // the same money twice and only the contract id kept it from being
      // paid twice.
      G.session.match.payout = payout;
    }
    G.session.match.phase = 'post_game';
    G.session.match.outcome = outcome;
    G.session.match.resultReason = reason;
    G.session.match.endedAt = Date.now();
    G.session.publishState();
  }
  // The night is over, so its placement is over with it: the next contract
  // publishes its own, and nothing stands an item where the last one stood.
  if (G.session) G.session.match.contract = null;
  if (G.payout) applyPayout(G.payout);
  const money = G.economy?.money ?? 0;
  const title =
    outcome === 'win'
      ? t('results.title.win')
      : outcome === 'abort'
        ? t('results.title.abort')
        : t('results.title.loss');
  // The report the player reads after the night: what the ghost was, what
  // the team found, what it cost, and how long it took. It used to print the
  // ghost's id in lower case and nothing else.
  const ghostName =
    G.ghostRoster.find((g) => g.id === G.session?.match.ghostId)?.name ??
    t('results.fact.unknownGhost');
  // The lore behind the ghost of this night, if the roster has one.
  const ghostLore = loreFor(G.session?.match.ghostId ?? '');
  const readings = G.journalEntries.map((entry) => {
    const name =
      G.evidenceDefs.find((e) => e.id === entry.evidence)?.name ?? entry.evidence;
    const who =
      G.session?.match.players[entry.playerId]?.name ?? t('results.fact.team');
    return { name, who, unreliable: entry.unreliable === true };
  });
  // The host knows who survived; a machine that only sees the room around
  // it counts what it can see. The count is the whole team, the AI
  // investigators included: they were in the building.
  const survivors = survivorsCount();
  // Survivor/dead NAMES for the night summary (the roster is who was in the
  // building; bots included, exactly like the count).
  const rosterEntries = Object.entries(G.session?.match.players ?? {});
  const survivorNames = rosterEntries
    .filter(
      ([id]) => !G.deadPlayers.has(id) && !(id === G.selfId && G.player?.dead === true),
    )
    .map(([, info]) => info.name);
  const deadNames = rosterEntries
    .filter(
      ([id]) => G.deadPlayers.has(id) || (id === G.selfId && G.player?.dead === true),
    )
    .map(([, info]) => info.name);
  const teamSize = Object.keys(G.session?.match.players ?? {}).length;
  const minutes = Math.floor(G.contractElapsed / 60);
  const seconds = Math.floor(G.contractElapsed % 60);
  const tier = G.difficulty.charAt(0).toUpperCase() + G.difficulty.slice(1);

  // The night goes on the career record, whatever its ending: a lost night
  // is still a night played, and the record dedupes on the contract id, so
  // a finishMatch that runs twice (or a payout that arrives twice) cannot
  // write the same night twice.
  if (G.career) {
    G.career.record({
      contractId,
      ghostId: G.session?.match.ghostId ?? '',
      ghostName,
      difficulty: G.difficulty,
      objective: G.objectiveKind,
      outcome,
      paid: G.payout?.shares[G.selfId] ?? 0,
      seconds: G.contractElapsed,
      // An identify contract is won only by naming the ghost, so the night a
      // machine was in says whether it was named without reading the sentence
      // the report happens to lead with.
      identified: outcome === 'win' && G.objectiveKind === 'identify',
      teamSize,
      survivors,
      place: G.maps?.find((m) => m.id === G.mapId)?.name ?? G.mapId,
    });
    saveCareerRecord();
  }

  // Where the money came from. The report used to show a wallet total and
  // nothing else, so the player had no idea what the night was worth or
  // which part of it they earned.
  const payout = G.payout;
  const ghostRating = G.ghostRoster.find(
    (g) => g.id === G.session?.match.ghostId,
  )?.difficulty;
  const parts = payout?.breakdown;
  G.ui?.showReport({
    title,
    eyebrow: outcome === 'win' ? t('results.eyebrow.win') : t('results.eyebrow.loss'),
    lead: reason,
    outcome,
    verdict:
      outcome === 'win'
        ? t('results.verdict.win')
        : outcome === 'abort'
          ? t('results.verdict.abort')
          : t('results.verdict.loss'),
    ghostId: G.session?.match.ghostId ?? undefined,
    walletBefore: G.walletBeforePayout ?? undefined,
    survivors: survivorNames,
    dead: deadNames,
    facts: [
      { label: t('results.fact.ghost'), value: ghostName },
      {
        label: t('results.fact.objective'),
        value: OBJECTIVE_LABELS[G.objectiveKind] ?? G.objective,
      },
      { label: t('results.fact.difficulty'), value: tier },
      {
        label: t('results.fact.time'),
        value: t('results.fact.timeValue', { minutes, seconds }),
      },
      {
        label: t('results.fact.survivors'),
        value: t('results.fact.survivorsValue', { survivors, team: teamSize }),
      },
      {
        label: t('results.fact.wallet'),
        value: t('results.fact.moneyValue', { amount: money }),
      },
      // A night that paid nothing says so, rather than leaving the player to
      // wonder whether the contract was worth anything.
      ...(payout
        ? []
        : [{ label: t('results.fact.payout'), value: t('results.payout.nothing') }]),
    ],
    payout: parts
      ? [
          {
            label: t('results.payout.baseAward'),
            value: t('results.fact.moneyValue', { amount: parts.base }),
          },
          {
            label: t('results.payout.difficultyAward'),
            // A difficulty the night makes harder can owe money back.
            value:
              parts.difficulty < 0
                ? t('results.fact.moneyNegative', { amount: -parts.difficulty })
                : t('results.fact.moneyValue', { amount: parts.difficulty }),
          },
          {
            label: t('results.payout.objectiveAward'),
            value: t('results.fact.moneyValue', { amount: parts.objective }),
          },
          {
            label:
              t('results.payout.ghostRating') +
              (ghostRating ? ' (' + ghostRating + '/5)' : ''),
            value: t('results.fact.moneyValue', { amount: parts.ghost }),
          },
          {
            label: t('results.payout.survivorAward'),
            value: t('results.fact.moneyValue', { amount: parts.survival }),
          },
        ]
      : undefined,
    // What the ghost was, in a line the player reads at the end of the
    // night. The lore is shown only now: before the contract is over it
    // would tell the team which ghost is in the building.
    note: ghostLore || undefined,
    // The breakdown rows above are one living investigator's award, so
    // Total is their sum; Your share below is what this player actually
    // took (a dead player took it without the survival component).
    total: payout
      ? {
          label: t('results.payout.total'),
          value: t('results.fact.moneyValue', {
            amount: parts
              ? parts.base +
                parts.difficulty +
                parts.objective +
                parts.ghost +
                parts.survival
              : payout.total,
          }),
        }
      : undefined,
    share: payout
      ? {
          label: t('results.payout.yourShare'),
          value: t('results.fact.moneyValue', {
            amount: payout.shares[G.selfId] ?? 0,
          }),
        }
      : null,
    evidence: readings,
    evidenceEmpty: t('results.evidence.empty'),
  });
}

/**
 * Map a level surface onto one of the audio engine's footstep surfaces.
 * Stone and dirt read as a dull scuff; grass has its own recorded loop.
 */
function footstepSurface(surface: string | undefined): string {
  switch (surface) {
    case 'tile':
    case 'metal':
      return 'tile';
    case 'gravel':
      return 'gravel';
    case 'water':
      return 'water';
    case 'carpet':
      return 'carpet';
    case 'grass':
      // A recorded grass loop ships (footsteps_grass) and the engine plays
      // recorded files first, so outdoor steps sound like grass.
      return 'grass';
    case 'concrete':
    case 'stone':
    case 'dirt':
      return 'concrete';
    default:
      return 'wood';
  }
}

/** The local player was caught by the ghost. */
function killLocalPlayer(): void {
  if (!G.player || G.player.dead) return;
  G.player.dead = true;
  respawnAt =
    G.difficulty === 'challenge' || G.profile?.permadeath
      ? 0
      : performance.now() + RESPAWN_MS;
  G.ui?.toast(t('toast.ghostTookYou'));
  if (G.profile?.permadeath) {
    // Permadeath: one death ends the contract. The host owns the outcome,
    // so a machine that was caught tells the host and waits for the result.
    if (G.transport?.isHost) {
      void finishMatch('loss', t('results.reason.caughtLast'));
    } else {
      G.transport?.send('all', { t: 'act', kind: 'permadeath', payload: {} });
    }
  }
}

function respawnPlayer(): void {
  if (!G.player || !G.level) return;
  respawnAt = 0;
  const spawn = G.spawnPoint ?? G.level?.spawnPoints[0] ?? { x: 0, y: 1, z: 0 };
  G.player.dead = false;
  G.player.sanity = 100;
  G.player.stamina = 100;
  G.player.placeAt({
    x: spawn.x,
    y: spawn.y + playerFootOffset,
    z: spawn.z,
  });
  G.ui?.toast(t('toast.wakeAtTruck'));
}

/**
 * The ghost throws an object at an investigator.
 *
 * The object is one the level keeps out of the merged furniture, so it can be
 * moved: it arcs across the room and stays where it lands.
 */
function throwProp(ev: WorldEvent): void {
  const scene = G.render?.scene;
  const thrown = G.thrown;
  if (!scene || !thrown) return;
  const propId = ev.data?.propId;
  if (typeof propId !== 'string') return;
  // Where it was aimed: the investigator it was thrown at.
  const targetId = ev.data?.targetId;
  const target =
    typeof targetId === 'string'
      ? collectPlayerStates().find((p) => p.id === targetId)
      : undefined;
  const to = target?.pos ?? ev.pos;
  if (!to) return;
  thrown.throwAt(scene, propId, to);
}

/**
 * Play the sounds carried by world events and keep the ambience bed in sync.
 */
/** Last sealed-relic toast, ms; KeyE mashing must not spam the refusal. */
let sealedToastAt = 0;

function handleWorldEvents(events: WorldEvent[]): void {
  // The audio director owns the sounds: it maps every world event to a sound
  // and plays it where it happened. This path used to play them as well, so
  // every door and every heartbeat was heard twice, and the two copies were
  // not even the same sound. What is left here is the part that is not a
  // sound: the prop that leaves the room and the door the ghost moved.
  for (const ev of events) {
    if (ev.kind === 'saltScatter' && ev.pos) {
      // A pile poured: the salt decal lands where it was poured.
      pourSaltDecal(ev.pos);
    } else if (ev.kind === 'saltBreak' && ev.pos) {
      // The ghost walked through: the pile breaks into a disturbed mark.
      breakSaltDecal(ev.pos);
    } else if (ev.kind === 'objectThrow') throwProp(ev);
    else if (
      ev.kind === 'door' &&
      typeof ev.id === 'string' &&
      typeof ev.data?.open === 'boolean'
    ) {
      const door = G.level?.doors.find((d) => d.id === ev.id);
      if (door)
        swingDoor(
          door,
          ev.data.open,
          ev.data.slam === true ? DOOR_SLAM_SECONDS : undefined,
        );
    } else if (ev.kind === 'objectiveSealed') {
      // The relic refused a pickup: tell the player who tried, and only
      // them. The event carries its attempter; one relayed or unstamped
      // is treated as local (the objective system always stamps playerId,
      // so unstamped means raised here). Bots never attempt pickups, so
      // no bot refusal can toast on the host screen. Throttled to 4 s:
      // ui.toast replaces its own text and resets its 2.4 s timer, so
      // mashing KeyE would otherwise keep the refusal up forever.
      const who = ev.data?.playerId;
      const now = performance.now();
      if ((who === undefined || who === G.selfId) && now - sealedToastAt > 4000) {
        sealedToastAt = now;
        G.ui?.toast(t('objective.relic.sealed'));
      }
    }
  }
}

function handleActions(dt: number): void {
  const input = G.input;
  if (!G.player) return;

  if (input.consumePress('KeyF')) G.player.toggleFlashlight();

  // Number keys select a tool from the loadout. The standard kit alone is nine
  // tools and the shop adds more, so the wheel walks through everything the
  // investigator is carrying.
  const slotKeys = [
    'Digit1',
    'Digit2',
    'Digit3',
    'Digit4',
    'Digit5',
    'Digit6',
    'Digit7',
    'Digit8',
    'Digit9',
    'Digit0',
  ];
  const inv = G.equipment?.inventory ?? [];
  for (let i = 0; i < slotKeys.length; i++) {
    if (input.consumePress(slotKeys[i])) {
      const tool = inv[i];
      if (tool) G.equipment?.equip(tool);
    }
  }
  const wheel = input.takeWheel();
  if (wheel !== 0) G.equipment?.cycleSelection(wheel);
  if (input.consumePress('KeyE')) {
    // Use the held tool.
    // The objective item takes priority over the held tool, and a door
    // under the crosshair takes priority over both — in that order.
    let handled = false;
    if (G.objectives && G.objectives.carrierId === null) {
      if (G.objectives.tryPickup(G.selfId, G.player.position)) {
        G.ui?.toast(t('toast.pickedUpObjective'));
        G.carrying.set(G.selfId, 'objective');
        handled = true;
      }
    }
    if (!handled) {
      const door = nearestDoorAt(G.level?.doors ?? [], G.player.position, G.player.yaw);
      if (door) {
        // Doors are cosmetic (no colliders, no gameplay state rides
        // them), so the toggle needs no host validation: it swings
        // locally through swingDoor's claim and mirrors the ghost
        // door event shape for every other machine.
        const open = toggleDoor(door);
        G.session?.emit({
          kind: 'door',
          pos: door.pos,
          id: door.id,
          data: { open, playerId: G.selfId },
        });
        handled = true;
      }
    }

    const eq = G.equipment;
    if (!handled && eq && eq.carrying) {
      const reading = eq.use(eq.carrying, equipmentContext());
      // The sound of the tool in the investigator's own hands. The director
      // plays it: nothing else ever told the audio that a tool was used.
      G.localSound = { kind: 'tool:' + eq.carrying };
      if (reading) {
        // Only a reading the journal knows about is evidence. The medication
        // says what it did and the camera says what it saw, but neither is
        // a reading on the board: a reading the board does not know would
        // rule every ghost in the roster out.
        const known = G.evidenceDefs.some((e) => e.id === reading.evidence);
        if (known && !reading.negative) {
          // The broadcast reaches every other player; the finder records it locally
          // because a broadcast never echoes back to its sender.
          G.transport?.send('all', {
            t: 'evidence',
            id: reading.evidence,
            tool: reading.tool,
            value: reading.value,
            unreliable: reading.unreliable,
          });
          G.session?.recordEvidence(
            reading.evidence,
            reading.tool,
            reading.value,
            G.selfId,
            reading.unreliable,
          );
          G.ui?.toast(reading.label);
        } else if (!known && reading.label) {
          // Something the tool said that is not a reading. The investigator
          // still hears it: a pill that does nothing has to say so.
          G.ui?.toast(reading.label);
        }
      }
    }
  }
  void dt;
}

/**
 * Reused context for equipmentContextAt (bot ticks and bot tool uses).
 * The equipment system reads its context synchronously in tick/use and
 * stores nothing of it, and its emit path reenters only event handling
 * (throwProp/swingDoor/toast), never equipment — so one object serves
 * every call, its closures reading the current fields at call time.
 * The local player's equipmentContext() below keeps its fresh literal.
 */
const equipmentFwdScratch = { x: 0, y: 0, z: -1 };
const EMPTY_SIGNALS: ReadonlyMap<string, number> = new Map();
const equipmentCtxAtScratch = {
  playerId: '',
  position: FALLBACK_POS,
  forward: equipmentFwdScratch,
  dt: 1 / 60,
  time: 0,
  ghostPos: null as Vec3 | null,
  ghostDistance: Infinity,
  ghostVisible: false,
  ghostVisibleToCamera: false,
  ghostEvidence: currentGhostEvidence(),
  flashlightOn: false,
  signals: EMPTY_SIGNALS,
  sanity: 100,
  tier: undefined as unknown as ReturnType<typeof currentTier>,
  lineOfSight: (to: Vec3) =>
    G.physics?.hasLineOfSight(equipmentCtxAtScratch.position, to) ?? true,
  distanceToProp: () => Infinity,
  nearestProp: () => null,
  random: sharedRandom,
  restoreSanity: undefined as ((amount: number) => boolean) | undefined,
  // The shared wallet owns the consumables, whoever spends them.
  spend: (id: string) => G.economy?.spend(id) ?? false,
  emit: (event: {
    kind: WorldEventKind;
    pos?: Vec3;
    id?: string;
    data?: Record<string, unknown>;
  }) => {
    G.session?.emit({
      kind: event.kind,
      pos: event.pos,
      id: event.id,
      data: event.data,
    });
  },
  deploySalt: (pos: Vec3) => {
    // The team shares one wallet: a bot's pour spends from it like any
    // investigator's, and the pile lands in the bot's own registry.
    if (!G.economy?.spend('salt')) return false;
    // A pile is poured, not broken: salt hitting the floor is the pour.
    // The shatter is a pile the ghost walked over, which is a different
    // thing and says so where it happens.
    G.session?.emit({ kind: 'saltScatter', pos });
    return true;
  },
  burnSmudge: (pos: Vec3, seconds: number) => {
    if (!G.economy?.spend('smudge')) return false;
    G.session?.emit({ kind: 'smudge', pos, id: equipmentCtxAtScratch.playerId });
    G.ghostFactory?.applySmudge?.(G.ghost as never, pos, seconds);
    return true;
  },
  extinguishCandle: (pos: Vec3) => {
    G.session?.emit({ kind: 'lightFlicker', pos });
  },
};

/** The equipment context for a position other than the player's own. */
function equipmentContextAt(
  pos: Vec3,
  restoreSanity?: (amount: number) => boolean,
  playerId?: string,
) {
  const cam = G.render?.camera;
  if (cam) {
    equipmentFwdScratch.x = -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x);
    equipmentFwdScratch.y = -Math.sin(cam.rotation.x);
    equipmentFwdScratch.z = -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x);
  } else {
    equipmentFwdScratch.x = 0;
    equipmentFwdScratch.y = 0;
    equipmentFwdScratch.z = -1;
  }
  const ghostPos = G.ghostState?.pos ?? null;
  const gdist = ghostPos
    ? Math.hypot(ghostPos.x - pos.x, ghostPos.z - pos.z)
    : Infinity;
  equipmentCtxAtScratch.playerId = playerId ?? G.selfId;
  equipmentCtxAtScratch.position = pos;
  equipmentCtxAtScratch.time = performance.now() / 1000;
  equipmentCtxAtScratch.ghostPos = ghostPos;
  equipmentCtxAtScratch.ghostDistance = gdist;
  equipmentCtxAtScratch.ghostVisible = gdist < 12;
  // A ghost that cannot be filmed cannot be photographed either.
  equipmentCtxAtScratch.ghostVisibleToCamera = cameraCanSeeGhost();
  // What the ghost in the building leaves behind, so a tool that reaches
  // past the published field can tell "too far" from "this ghost leaves
  // no such evidence".
  equipmentCtxAtScratch.ghostEvidence = currentGhostEvidence();
  equipmentCtxAtScratch.flashlightOn = G.player?.flashlightOn ?? false;
  // Measured from this investigator, not from whoever stands nearest
  // the ghost: a bot's tools read the bot's own map.
  equipmentCtxAtScratch.signals =
    G.ghost?.evidenceSignalsFor?.(playerId ?? G.selfId) ??
    G.ghost?.evidenceSignals ??
    EMPTY_SIGNALS;
  equipmentCtxAtScratch.sanity = G.player?.sanity ?? 100;
  // The tier the contract is played on.
  equipmentCtxAtScratch.tier = currentTier();
  // Whoever is holding the tool gets their own nerve back: the pills are
  // sold in the truck shop, so they have to do something.
  equipmentCtxAtScratch.restoreSanity = restoreSanity;
  return equipmentCtxAtScratch;
}

/**
 * Reused context for the local player's equipmentContext(): the
 * equipment system reads its context synchronously in tick/use and
 * stores nothing of it (wave-75 re-verified: the only assignment from
 * ctx is a spirit-box boolean), and its emit path reenters only event
 * handling, never equipment. Closures read live game state or the
 * scratch fields at call time; restoreSanity keeps its exact
 * spend-before-write ordering — a refused spend restores nothing.
 */
const equipmentCtxScratch = {
  playerId: '',
  position: FALLBACK_POS,
  forward: equipmentFwdScratch,
  dt: 1 / 60,
  time: 0,
  ghostPos: null as Vec3 | null,
  ghostDistance: Infinity,
  ghostVisible: false,
  ghostVisibleToCamera: false,
  ghostEvidence: currentGhostEvidence(),
  flashlightOn: false,
  signals: EMPTY_SIGNALS,
  sanity: 100,
  tier: undefined as unknown as ReturnType<typeof currentTier>,
  lineOfSight: (to: Vec3) =>
    G.physics?.hasLineOfSight(equipmentCtxScratch.position, to) ?? true,
  distanceToProp: () => Infinity,
  nearestProp: () => null,
  random: sharedRandom,
  // The pills put the investigator's nerve back. They were sold in the shop
  // and they did nothing at all: the equipment asked the context to restore
  // the sanity and the context had no way to answer.
  restoreSanity: (amount: number): boolean => {
    if (!G.player) return false;
    if (G.player.sanity >= CONFIG.sanity.max) return false;
    // The pill is a consumable the wallet owns, so taking one spends it.
    if (!G.economy?.spend('pills')) return false;
    G.player.sanity = Math.min(CONFIG.sanity.max, G.player.sanity + amount);
    return true;
  },
  // The wallet owns the consumables, so the tool that is raised or lit asks
  // it first: a use the wallet cannot pay for is refused rather than given.
  spend: (id: string) => G.economy?.spend(id) ?? false,
  emit: (event: {
    kind: WorldEventKind;
    pos?: Vec3;
    id?: string;
    data?: Record<string, unknown>;
  }) => {
    G.session?.emit({
      kind: event.kind,
      pos: event.pos,
      id: event.id,
      data: event.data,
    });
  },
  deploySalt: (pos: Vec3, radius: number) => {
    // The wallet owns the consumables: what the player has is what they
    // can throw, and a pour takes one use of the salt.
    if (!G.economy?.spend('salt')) return false;
    // A pile is poured, not broken: salt hitting the floor is the pour.
    // The shatter is a pile the ghost walked over, which is a different
    // thing and says so where it happens.
    G.session?.emit({ kind: 'saltScatter', pos });
    // The ghost lives on the host, so the pile has to travel there.
    if (!G.transport?.isHost) {
      G.transport?.send('all', {
        t: 'act',
        kind: 'salt',
        payload: { pos, radius },
      });
    }
    return true;
  },
  burnSmudge: (pos: Vec3, seconds: number) => {
    // The stick is a consumable the wallet owns, so burning one spends it.
    if (!G.economy?.spend('smudge')) return false;
    G.session?.emit({ kind: 'smudge', pos, id: G.selfId });
    // A burning smudge drives the ghost out of the room.
    G.ghostFactory?.applySmudge?.(G.ghost as never, pos, seconds);
    // The ghost lives on the host, so the act has to travel there.
    if (!G.transport?.isHost) {
      G.transport?.send('all', {
        t: 'act',
        kind: 'smudge',
        payload: { pos, seconds },
      });
    }
    return true;
  },
  extinguishCandle: (pos: Vec3) => {
    G.session?.emit({ kind: 'lightFlicker', pos });
  },
};

function equipmentContext() {
  const p = G.player!;
  const cam = G.render!.camera;
  equipmentFwdScratch.x = -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x);
  equipmentFwdScratch.y = -Math.sin(cam.rotation.x);
  equipmentFwdScratch.z = -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x);
  const ghostPos = G.ghostState ? G.ghostState.pos : null;
  const gdist = ghostPos
    ? Math.hypot(ghostPos.x - p.position.x, ghostPos.z - p.position.z)
    : Infinity;
  equipmentCtxScratch.playerId = G.selfId;
  equipmentCtxScratch.position = p.position;
  equipmentCtxScratch.time = performance.now() / 1000;
  equipmentCtxScratch.ghostPos = ghostPos;
  equipmentCtxScratch.ghostDistance = gdist;
  equipmentCtxScratch.ghostVisible = gdist < 12;
  // A ghost that cannot be filmed cannot be photographed either.
  equipmentCtxScratch.ghostVisibleToCamera = cameraCanSeeGhost();
  // What the ghost in the building leaves behind.
  equipmentCtxScratch.ghostEvidence = currentGhostEvidence();
  equipmentCtxScratch.flashlightOn = p.flashlightOn;
  // Measured from the player holding the tool, not from the nearest one.
  equipmentCtxScratch.signals =
    G.ghost?.evidenceSignalsFor?.(G.selfId) ??
    G.ghost?.evidenceSignals ??
    EMPTY_SIGNALS;
  equipmentCtxScratch.sanity = p.sanity;
  // The tier the contract is played on.
  equipmentCtxScratch.tier = currentTier();
  return equipmentCtxScratch;
}

/**
 * The line under the crosshair that says what a key does.
 *
 * The torch is not used with the use key — it is switched with F — so the
 * prompt says what the key actually does, and it names the tool the way the
 * shop does rather than by its id.
 */
function usePrompt(): string | null {
  const carrying = G.equipment?.carrying;
  if (carrying === 'flashlight') {
    const on = G.player?.flashlightOn ?? false;
    return '<kbd>F</kbd> ' + t(on ? 'hud.prompt.torchAway' : 'hud.prompt.torchOn');
  }
  // A door under the crosshair is the E press (when no pickup is in
  // reach — pickup range is 1.6 m, the objective system's own).
  if (G.player && G.level) {
    const item = G.objectives?.item;
    const pickupInReach =
      item &&
      !item.carried &&
      !item.destroyed &&
      G.objectives?.carrierId === null &&
      Math.hypot(item.pos.x - G.player.position.x, item.pos.z - G.player.position.z) <=
        1.6;
    if (!pickupInReach) {
      const door = nearestDoorAt(G.level.doors, G.player.position, G.player.yaw);
      if (door) {
        return (
          '<kbd>E</kbd> ' +
          t(doorTargetOpen(door) ? 'hud.prompt.doorClose' : 'hud.prompt.doorOpen')
        );
      }
    }
  }
  if (!carrying) return null;
  const name = G.toolCatalogue?.find((t) => t.id === carrying)?.name ?? carrying;
  return '<kbd>E</kbd> ' + t('hud.prompt.use', { name: name.toLowerCase() });
}

/**
 * The read-out under the crosshair.
 *
 * The flashlight's said how much the battery held, which is not how much was
 * left in it, and the meter beside it is a percentage of a number the player
 * never sees. It says the seconds that are actually left.
 */
function flashlightReadout(): { label: string; value: string } | null {
  const readout = G.equipment?.readout() ?? null;
  if (!readout || G.equipment?.carrying !== 'flashlight') return readout;
  // The seconds the torch has left are the read-out's own sub line: the HUD
  // counts them down from batterySeconds, so the value says what is in hand.
  return { label: readout.label, value: t('hud.readout.inHand') };
}

function updateHud(): void {
  const p = G.player;
  if (!p) return;
  const readout = flashlightReadout();
  const found = new Set(G.journalEntries.map((e) => e.evidence));
  // What to look for next: the readings that would rule the most ghosts out.
  // The board works it out, and the panel in the corner says the same thing.
  const next = usefulEvidence(G.ghostRoster, G.journalEntries)
    .slice(0, 3)
    .map((id) => G.evidenceDefs.find((e) => e.id === id)?.name ?? id);
  G.ui?.updateHud({
    sanity: p.sanity,
    stamina: p.stamina,
    battery: p.batteryPercent,
    objective: G.objective,
    objectiveSub: G.objectives?.carrierId
      ? t('hud.objective.carrying')
      : G.objectives?.item
        ? t('hud.objective.hidden')
        : t('hud.objective.identify'),
    readout: readout ? { label: readout.label, value: readout.value } : null,
    prompt: usePrompt(),
    hotbar: (G.equipment?.inventory ?? []).map((id: string) => {
      // The glyph used to be the first two letters of the tool id, which put
      // "CA" on the belt for both the video camera and the candle and told
      // a new player nothing. The catalogue knows the real glyph and the
      // real name.
      const tool = getTool(id);
      return {
        glyph: tool?.glyph ?? id.slice(0, 2).toUpperCase(),
        active: id === G.equipment?.carrying,
        title: tool?.name ?? id,
      };
    }),
    evidence: G.evidenceDefs.map((e: { id: string; name: string }) => ({
      id: e.id,
      name: e.name,
      found: found.has(e.id),
    })),
    damage: p.sanity < 25 ? (25 - p.sanity) / 25 : 0,
    // How long the torch has left, and what to go looking for.
    batterySeconds: G.player?.battery ?? 0,
    evidenceNext: next,
    // The newest team finding, so the corner panel can name it instead of
    // showing the whole checklist (the Tab board keeps the full list).
    lastFinding: (() => {
      const last = G.journalEntries[G.journalEntries.length - 1];
      if (!last) return null;
      return {
        id: last.evidence,
        name: G.evidenceDefs.find((e) => e.id === last.evidence)?.name ?? last.evidence,
      };
    })(),
  });
}

function applySettings(s: Settings): void {
  const r = G.render;
  r?.setQuality(s.quality);
  if (r) {
    r.camera.fov = s.fov;
    r.camera.updateProjectionMatrix();
  }
  (G.audio as { setMasterVolume?: (v: number) => void } | null)?.setMasterVolume?.(
    s.volume,
  );
}

/**
 * Back to the truck, with the room still open.
 *
 * The truck is where the shop is and where the next contract is set up, so
 * a team that has finished a night should not have to join the room again.
 * The contract's world goes; the room stays.
 */
function returnToTruck(): void {
  if (G.phase !== 'post_game') return;
  // The contract's world goes away: the investigator, the ghost and the
  // objective it was carrying.
  G.player?.dispose();
  G.player = null;
  G.ghost = null;
  G.objectives = null;
  G.pendingEvents.length = 0;
  G.remoteSalt.length = 0;
  G.remoteCrucifix.length = 0;
  for (const entry of G.liveProps) {
    G.render?.scene.remove(entry.prop.group);
    entry.prop.dispose();
  }
  G.liveProps.length = 0;
  // The truck is the menu again, so the menu's building goes back behind it.
  restoreMenuScene();
  // The room stays: the investigators are still in it and the shop is one
  // click away.
  G.phase = 'lobby';
  G.ui?.showHud(false);
  G.ui?.hide('results');
  if (G.session) {
    G.session.match.phase = 'lobby';
    G.session.publishState();
  }
  refreshLobby();
}

function leaveRoom(opts?: { keepResults?: boolean }): void {
  G.session?.dispose();
  G.transport?.close();
  G.session = null;
  G.transport = null;
  G.player?.dispose();
  G.player = null;
  for (const a of G.avatars.values()) {
    G.render?.scene.remove(a.group);
    a.dispose();
  }
  G.avatars.clear();
  G.voice?.dispose();
  G.voice = null;
  G.director?.dispose();
  G.director = null;
  G.objectives = null;
  G.pendingEvents.length = 0;
  G.remoteSalt.length = 0;
  G.remoteCrucifix.length = 0;
  for (const entry of G.liveProps) {
    G.render?.scene.remove(entry.prop.group);
    entry.prop.dispose();
  }
  G.liveProps.length = 0;
  // The menu is back, so the menu's building goes back with it.
  restoreMenuScene();
  G.phase = 'lobby';
  G.ui?.showHud(false);
  if (opts?.keepResults) {
    // Leaving a contract ends it and shows the result, not the main menu.
    G.ui?.hide('lobby');
    G.ui?.hide('pause');
  } else {
    G.ui?.showMenu();
  }
}

/**
 * Debug handle. Exposed so the automated multiplayer test (and a curious player with a
 * console open) can inspect the live session.
 *
 * It is published when the game is UP, not when the module loads. The
 * sub-systems are loaded at runtime, so a handle that appeared early would let
 * a tool (or a test) drive a game whose wallet, tier table and level generator
 * have not arrived yet: the shop would open onto nothing, the challenge kit
 * would never be handed out and the tier the contract is played on would be
 * the default one.
 */
function publishDebugHandle(): void {
  (window as unknown as { __umbra: unknown }).__umbra = {
    get transport() {
      return G.transport;
    },
    get session() {
      return G.session;
    },
    get phase() {
      return G.phase;
    },
    get player() {
      return G.player;
    },
    get ready() {
      return ready;
    },
    G,
  };
}

void boot().then(
  () => {
    ready = true;
    publishDebugHandle();
  },
  (err: unknown) => {
    // The game could not start. The handle is published anyway, so the
    // failure is visible instead of a silent hang.
    console.error('[main] the game could not start', err);
    publishDebugHandle();
  },
);
