import { RenderSystem, detectQuality } from './render/renderer';
import { AdaptiveQuality, FrameMeter } from './render/perf/index';
import type { LevelLight } from './render/perf/index';
import { CONFIG } from './core/config';
import type { PhysicsWorld } from './physics/world';
import { InputManager } from './game/input';
import { UIController, type Settings } from './ui/ui';
import { FloorPlanMap } from './ui/map';
import { ThrownProps } from './game/props/thrown';
import { WsTransport } from './net/ws-transport';
import { makeRoomCode, type Transport } from './net/protocol';
import { GameSession } from './game/session';
import type { PlayerController } from './game/player/controller';
import type { RemoteAvatar } from './game/player/avatar';
import { GhostAvatar } from './game/player/ghost-avatar';
import {
  deductionProgress,
  identifyGhost,
  narrowGhosts,
  reliableEvidence,
  usefulEvidence,
} from './game/deduction';
import { DEFAULT_LOADOUT } from './game/equipment';
import { equipmentContext, type EquipmentContextView } from './game/equipment-context';
import { ghostContext, type GhostContextView } from './game/ghost-context';
import { updateFrameParts, type FramePartsView } from './game/frame-parts';
import { footstepSurface, updateAudio, type FrameAudioView } from './game/frame-audio';
import { updateBotFrame, type BotFrameView } from './game/bot-frame';
import {
  updateGhostAvatar,
  updateHostGhost,
  type GhostBeatView,
} from './game/ghost-beat';
import {
  collectPlayerStates as collectPlayerStatesFrom,
  type PlayerStatesView,
} from './game/player-states';
import {
  ensureAvatar,
  updateRemoteAvatars,
  type RemoteAvatarsView,
} from './game/remote-avatars';
import { updateFloorPlan, type FloorPlanView } from './game/floor-plan-sync';
import { updateThePicture, type PictureView } from './game/picture';
import { updatePerfHud, type PerfHudView } from './game/perf-hud';
import { cullLights, governQuality, type GovernorBeatView } from './game/governor-beat';
import {
  resetCrucifixSpent,
  updateEquipmentBeat,
  type EquipmentBeatView,
} from './game/equipment-beat';
import { spawnBots, type SpawnBotsView } from './game/spawn-bots';
import {
  buildLevel,
  faceIntoTheBuilding,
  insideSpawn,
  planLevel,
  type LevelBuildView,
} from './game/level-build';
import { loadOptionalModules, type ModuleLoaderView } from './game/module-loader';
import { refreshLobby, type LobbyRefreshView } from './game/lobby-refresh';
import { openShop, type ShopView } from './game/shop';
import {
  contractOf,
  placementFor,
  publishContract,
  syncContractItem,
  type ContractPublishView,
} from './game/contract-publish';
import {
  objectiveComplete,
  objectiveWonText,
  reportObjective,
  type ObjectiveReportView,
} from './game/objective-report';
import {
  killLocalPlayer,
  respawnPlayer,
  throwProp,
  type DeathThrowView,
} from './game/death-throw';
import {
  POSE_KEY,
  publishPose,
  rescueFallenPlayer,
  type PosePublishView,
} from './game/pose-publish';
import type { LevelData } from './game/level/types';
import { handleActions } from './game/actions';
import {
  cycleToolSlot,
  pickupObjective,
  selectToolSlot,
  toggleDoorUnderCrosshair,
  useCarriedTool,
  type CarriedToolsView,
} from './game/carried-tools';
import { updateHud } from './game/crosshair';
import { buildMenuScene, restoreMenuScene } from './game/menu-scene';
import { leaveRoom, returnToTruck } from './game/teardown';
import { applyPayout, type PayoutPayload } from './game/match-end';
import {
  finishMatch as runFinishMatch,
  type FinishMatchCallbacks,
} from './game/finish-match';
import {
  loadWallet,
  openCareer,
  saveCareerRecord,
  saveWallet,
  type PersistenceView,
} from './game/persistence';
import { sessionActsCallbacks, type SessionActsView } from './game/session-acts';
import { sessionEventsCallbacks, type SessionEventsView } from './game/session-events';
import { sessionHostCallbacks } from './game/session-host';
import { t } from './game/text';
import type { SpawnableProp } from './game/props';
import { ghostDef, takeOverContract, type TakeoverCallbacks } from './game/takeover';
import { updateWitnessProps, type LivePropEntry } from './game/witness-props';
import type { MaterialLibrary } from './game/level/materials';
import { OBJECTIVE_LABELS, type ObjectiveKind } from './game/match';
import type { Group } from 'three';
import { applyUpgrades, createEquipmentSystem } from './game/equipment/index.js';
import { lightLevelAt } from './game/sanity.js';
import {
  nearestDoorAt,
  snapDoor,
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

/**
 * The payout the host publishes: the whole award, the share each investigator
 * takes, and the breakdown that says where the money came from.
 *
 * The wallet is personal - every machine keeps its own - so the host cannot
 * credit everybody's balance out of its own game. It publishes the split, and
 * every machine takes the share that belongs to it. The payload shape lives
 * with the match-end seam.
 */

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
  liveProps: [] as LivePropEntry[],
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
    onOpenCareer: () => openCareer(persistenceView),
    onJoinRoom: (code) => void joinRoom(code),
    onStart: () => void startMatch(),
    onLeave: () => leaveRoom(G, teardownCallbacks),
    onReturnToTruck: () => returnToTruck(G, teardownCallbacks),
    onOpenShop: () => openShop(shopView),
    onLeaveContract: () => {
      leaveRoom(G, teardownCallbacks, { keepResults: true });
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
  await loadOptionalModules(optionalModulesView);

  ui.setLoading(88, t('loading.location'));
  await buildMenuScene({
    render: G.render,
    levelGen: G.levelGen,
    dataModule: G.dataModule,
    menuLevel: G.menuLevel,
    setMenuLevel: (level) => {
      G.menuLevel = level as LevelLike;
    },
    setMenuMapId: (id) => {
      G.menuMapId = id;
    },
    setMenuCam: (pose) => {
      G.menuCam = pose;
    },
  });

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

/** The host state and sinks wallet and career persistence reads or calls. */
const persistenceView: PersistenceView = {
  storage: () => localStorage,
  economyModule: () => G.economyModule,
  economy: () => G.economy,
  career: () => G.career,
  ui: () => G.ui,
};

/** The host state and sinks the optional-module boot reads and fills. */
const optionalModulesView: ModuleLoaderView = {
  setLevelGen: (module) => {
    G.levelGen = module as LevelApi;
  },
  setEconomyModule: (module) => {
    G.economyModule = module as unknown as EconomyModuleApi;
  },
  loadWallet: () => loadWallet(persistenceView),
  setEconomy: (economy) => {
    G.economy = economy as EconomyLike;
  },
  setCareer: (career) => {
    G.career = career as CareerLike;
  },
  storage: () => localStorage,
  setBotFactory: (factory) => {
    G.botFactory = factory as unknown as NonNullable<typeof G.botFactory>;
  },
  setPropFactories: (factories) => {
    G.propFactories = factories as unknown as Record<string, () => SpawnableProp>;
  },
  setVoiceFactory: (factory) => {
    G.voiceFactory = factory as unknown as NonNullable<typeof G.voiceFactory>;
  },
  setDirectorFactory: (factory) => {
    G.directorFactory = factory as unknown as NonNullable<typeof G.directorFactory>;
  },
  setObjectiveFactory: (factory) => {
    G.objectiveFactory = factory as unknown as NonNullable<typeof G.objectiveFactory>;
  },
  setRulesModule: (module) => {
    G.rulesModule = module as unknown as RulesModuleApi;
  },
  applyDifficultyProfile,
  setContractFactory: (factory) => {
    G.contractFactory = factory as unknown as ContractModuleApi;
  },
  setGhostFactory: (factory) => {
    G.ghostFactory = factory as unknown as GhostApi;
  },
  setDataModule: (data) => {
    G.dataModule = data as unknown as DataApi;
  },
  setEvidenceDefs: (defs) => {
    G.evidenceDefs = defs;
  },
  setGhostDefs: (defs) => {
    G.ghostDefs = defs as unknown as GhostDefLike[];
  },
  setGhostRoster: (roster) => {
    G.ghostRoster = roster;
  },
  setToolCatalogue: (tools) => {
    G.toolCatalogue = tools;
  },
  setMaps: (maps) => {
    G.maps = maps;
  },
  mapId: () => G.mapId,
  setMapId: (id) => {
    G.mapId = id;
  },
};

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
  const sessionEventsView: SessionEventsView = {
    session: {
      pendingEvents: G.pendingEvents,
      get transport() {
        return G.transport;
      },
      get profile() {
        return G.profile;
      },
      get phase() {
        return G.phase;
      },
      remotePoses: () => G.session?.remotePoses() ?? {},
      recordEvidence: (id, tool, value, playerId) =>
        G.session?.recordEvidence(id, tool, value, playerId),
    },
    player: {
      get selfId() {
        return G.selfId;
      },
      get local() {
        return G.player;
      },
      get bots() {
        return G.bots;
      },
      deadPlayers: G.deadPlayers,
    },
    get ui() {
      return G.ui;
    },
    objectives: {
      get photographed() {
        return G.objectivePhotographed;
      },
      set photographed(value: boolean) {
        G.objectivePhotographed = value;
      },
      get smudged() {
        return G.objectiveSmudged;
      },
      set smudged(value: boolean) {
        G.objectiveSmudged = value;
      },
      photographedBy: G.photographedBy,
      smudgedBy: G.smudgedBy,
    },
    evidence: {
      get ghost() {
        return G.ghost;
      },
      get ghostState() {
        return G.ghostState;
      },
      get ghostRoster() {
        return G.ghostRoster;
      },
    },
    world: {
      get render() {
        return G.render;
      },
      get level() {
        return G.level;
      },
      liveProps: G.liveProps,
      get propFactories() {
        return G.propFactories;
      },
      get equipment() {
        return G.equipment;
      },
    },
  };
  const sessionActsView: SessionActsView = {
    session: {
      get transport() {
        return G.transport;
      },
      get phase() {
        return G.phase;
      },
      remotePoses: () => G.session?.remotePoses() ?? {},
      emit: (event) => G.session?.emit(event),
      get ghostId() {
        return G.session?.match.ghostId;
      },
    },
    player: {
      get selfId() {
        return G.selfId;
      },
      get position() {
        return G.player?.position;
      },
      get dead() {
        return G.player?.dead;
      },
      deadPlayers: G.deadPlayers,
    },
    equipment: {
      get system() {
        return G.equipment;
      },
      remoteSalt: G.remoteSalt,
      remoteCrucifix: G.remoteCrucifix,
    },
    objectives: {
      get objectiveKind() {
        return G.objectiveKind;
      },
      get carrierId() {
        return G.objectives?.carrierId ?? null;
      },
      photographedBy: G.photographedBy,
      smudgedBy: G.smudgedBy,
      destroyed: () => G.objectives?.destroyed() === true,
    },
    ghost: {
      get state() {
        return G.ghostState;
      },
      get controller() {
        return G.ghost;
      },
      get factory() {
        return G.ghostFactory;
      },
      get roster() {
        return G.ghostRoster;
      },
    },
    world: {
      get vanSpawn() {
        return G.level?.spawnPoints[0];
      },
    },
    get ui() {
      return G.ui;
    },
  };
  G.session = new GameSession(
    transport,
    {
      ...sessionHostCallbacks(G, {
        contractIdOf,
        applyPayout: (payout) => applyPayout(G, payoutCallbacks, payout),
        throwProp: (event) => throwProp(deathThrowView, event),
        ensureAvatar: (id) => ensureAvatar(remoteAvatarsView, id),
        killLocalPlayer: () => killLocalPlayer(deathThrowView),
        refreshLobby: () => refreshLobby(lobbyRefreshView),
      }),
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
        refreshLobby(lobbyRefreshView);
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
            applyPayout(G, payoutCallbacks, state.payout);
          }
          void finishMatch(
            state.outcome ?? 'loss',
            state.resultReason ?? t('results.reason.over'),
          );
        }
      },
      ...sessionEventsCallbacks(sessionEventsView, {
        throwProp: (event) => throwProp(deathThrowView, event),
        killLocalPlayer: () => killLocalPlayer(deathThrowView),
        finishMatch,
      }),
      ...sessionActsCallbacks(sessionActsView, {
        finishMatch,
        objectiveWonText: () => objectiveWonText(objectiveReportView),
        dropRemoteCrucifix,
        currentTier,
      }),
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
      if (G.transport?.isHost) takeOverContract(G, takeoverCallbacks, id);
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
    refreshLobby(lobbyRefreshView);
  });
  transport.onUserValue(POSE_KEY, (id) => {
    if (id === G.selfId) return;
    ensureAvatar(remoteAvatarsView, id);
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
  refreshLobby(lobbyRefreshView);
}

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

/** The host state, page selects and lobby sink the refresh reads. */
const lobbyRefreshView: LobbyRefreshView = {
  transport: () => G.transport,
  session: () => G.session,
  phase: () => G.phase,
  maps: () => G.maps,
  voicePeers: () => G.voice?.peers ?? [],
  profile: () => G.profile,
  ui: () => G.ui,
  mapId: () => G.mapId,
  setMapId: (id) => {
    G.mapId = id;
  },
  objectiveKind: () => G.objectiveKind,
  setObjectiveKind: (kind) => {
    G.objectiveKind = kind;
  },
  difficulty: () => G.difficulty,
  setDifficulty: (difficulty) => {
    G.difficulty = difficulty;
  },
  applyDifficultyProfile: () => applyDifficultyProfile(),
  tierOptions: () => G.rulesModule?.tierOptions?.() ?? [],
  mapSelect: () => document.getElementById('lobby-map') as HTMLSelectElement | null,
  objectiveSelect: () =>
    document.getElementById('lobby-objective') as HTMLSelectElement | null,
  difficultySelect: () =>
    document.getElementById('lobby-diff') as HTMLSelectElement | null,
  createOption: () => document.createElement('option'),
};

/** The host state and session the contract publication helpers read and write. */
const contractPublishView: ContractPublishView = {
  contractFactory: () => G.contractFactory,
  session: () => G.session,
  difficulty: () => G.difficulty,
  objectiveKind: () => G.objectiveKind,
  survivors: () => survivorsCount(),
  contract: () => G.contract,
  objectives: () => G.objectives,
};

/** The host state and callbacks the objective outcome helpers read or call. */
const objectiveReportView: ObjectiveReportView = {
  objectiveKind: () => G.objectiveKind,
  objectives: () => G.objectives,
  selfId: () => G.selfId,
  vanSpawn: () => G.level?.spawnPoints[0],
  photographed: () => G.objectivePhotographed,
  smudged: () => G.objectiveSmudged,
  phase: () => G.phase,
  reported: () => G.objectiveReported,
  setReported: (state) => {
    G.objectiveReported = state;
  },
  transport: () => G.transport,
  finishMatch,
};

/** The host state and sinks the level assembly reads or writes. */
const levelBuildView: LevelBuildView = {
  render: () => G.render,
  physics: () => G.physics,
  levelGen: () => G.levelGen,
  dataModule: () => G.dataModule,
  level: () => G.level,
  menuLevel: () => G.menuLevel,
  ambienceLayers: () => G.ambienceLayers,
  player: () => G.player,
  setLevel: (level) => {
    G.level = level;
  },
  setLevelLights: (lights) => {
    G.levelLights = lights;
  },
  setAmbienceLayers: (layers) => {
    G.ambienceLayers = layers;
  },
};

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
    def = ghostDef(G, base);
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
  publishContract(contractPublishView, seed, G.mapId);

  if (!(await enterMatch(G.mapId, seed))) return;

  // The ghost is made once the building is there: it needs the level to
  // walk in.
  if (def && G.ghostFactory) {
    try {
      G.ghost = G.ghostFactory.createGhostController(def, ghostContext(ghostView));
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
  await buildLevel(levelBuildView, mapId, seed, physicsReady);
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
  const published = placementFor(contractPublishView, mapId, seed);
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
      publishedPos ??
      (!G.session
        ? contractOf(contractPublishView, mapId, seed)?.item?.pos
        : undefined);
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

  const spawn = insideSpawn(levelBuildView);
  G.spawnPoint = spawn;
  G.player = new PlayerCtor(G.physics!, G.render!, G.input, spawn);
  G.player.placeAt({
    x: spawn.x,
    y: spawn.y + playerFootOffset,
    z: spawn.z,
  });
  faceIntoTheBuilding(levelBuildView, spawn);

  applyDifficultyProfile();

  // Equipment loadout.
  G.equipment = createEquipmentSystem();
  // A new contract is a new investigator: no crucifix is raised yet.
  resetCrucifixSpent();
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
  saveWallet(persistenceView);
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
    saveWallet(persistenceView);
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
  spawnBots(spawnBotsView);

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

/**
 * Fill the room with AI investigators. Only the host creates them; they are published in
 * the snapshot exactly like human players, so every client renders them the same way.
 */
/** The host state and sinks the truck shop reads or calls. */
const shopView: ShopView = {
  economy: () => G.economy,
  catalogue: () => G.toolCatalogue,
  upgrades: () => G.economyModule?.UPGRADE_CATALOGUE ?? [],
  profile: () => G.profile,
  showShop: (money, items, onBuy, onUpgrade) =>
    G.ui?.showShop(money, items, onBuy, onUpgrade),
  setLobbyError: (message) => G.ui?.setLobbyError(message),
  // Refusals (shop.refused.*) are derived in shop.ts and land on the toast sink.
  toast: (message) => G.ui?.toast(message),
  saveWallet: () => saveWallet(persistenceView),
};

/** The host state and sinks the bot spawn reads: live reads, callbacks and roster sinks. */
const spawnBotsView: SpawnBotsView = {
  botFactory: () => G.botFactory,
  level: () => G.level,
  humanCount: () => G.transport?.peers.size ?? 0,
  upgrades: () => G.economy?.upgrades ?? {},
  inventory: () => G.equipment?.inventory ?? [],
  // Bot pills draw on the shared wallet like the human path's do.
  spendPill: () => G.economy?.spend('pills') ?? false,
  resetBots: () => {
    G.bots = [];
    return G.bots;
  },
  botEquipment: () => G.botEquipment,
  publishBot: (bot, botColor) => {
    if (!G.session) return;
    G.session.match.players[bot.id] = {
      id: bot.id,
      name: bot.name,
      color: botColor,
      isHost: false,
      isBot: true,
      ready: true,
    };
    G.session.publishState();
  },
};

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

/**
 * The host state the player snapshot reads: each field is a live read, so the
 * snapshot sees current state at call time, the same reads the assembly made
 * directly before. The assembly itself lives in src/game/player-states.ts.
 */
const playerStatesView: PlayerStatesView = {
  player: () => G.player,
  bots: () => G.bots,
  remotePoses: () => G.session?.remotePoses() ?? {},
  selfId: () => G.selfId,
};

/** One fresh snapshot per call, assembled from the live view above. */
const collectPlayerStates = (): PlayerState[] =>
  collectPlayerStatesFrom(playerStatesView);

/**
 * The host state the remote avatar beat reads: each field is a live read, so
 * an avatar built on a pose or snapshot goes into the host's map (read by
 * teardown, peer-leave and the snapshot check) and mounts into the live scene.
 */
const remoteAvatarsView: RemoteAvatarsView = {
  remotePoses: () => G.session?.remotePoses() ?? {},
  selfId: () => G.selfId,
  avatars: () => G.avatars,
  scene: () => G.render?.scene,
};

/**
 * The host state the ghost context view reads: every field is a live read or
 * callback, so the reused scratch context sees current state at call time,
 * the same reads the scratch literals made directly before. The torch and
 * near-light probes stay in main and are handed over as callbacks.
 */
const ghostView: GhostContextView = {
  collectPlayers: collectPlayerStates,
  level: () => G.level as unknown as LevelData,
  findPath: (from, to) => G.levelGen?.findPath(G.level!.nav, from, to) ?? null,
  emit: (e) => G.session?.emit(e),
  random: () => G.session?.rng.next() ?? Math.random(),
  equipment: () => G.equipment,
  botEquipment: () => G.botEquipment,
  remoteSalt: () => G.remoteSalt,
  remoteCrucifix: () => G.remoteCrucifix,
  voicePeers: () => G.voice?.peers ?? [],
  player: () => G.player,
  torchOnGhost,
  nearLight: nearLightAtGhost,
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
};

/**
 * The host handover seam: the tier refresh and the ghost context are built
 * here and handed over, so the takeover module owns the adoption order.
 */
const takeoverCallbacks: TakeoverCallbacks = {
  applyDifficultyProfile: () => applyDifficultyProfile(),
  ghostContext: () => ghostContext(ghostView),
};

/* ------------------------------------------------------------------ loop */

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

/** Reused merged light list for the sanity read; the reader keeps no reference. */
const lightScratch: Parameters<typeof lightLevelAt>[0][number][] = [];

/** Shared RNG for the live views; seeded when a match is running. */
const sharedRandom = (): number => G.session?.rng.next() ?? Math.random();
/**
 * The host state the frame systems read: every field is a live read or
 * callback, so the reused scratch contexts see current state at call time,
 * the same reads the scratch literals made directly before.
 */
const framePartsView: FramePartsView = {
  player: () => G.player,
  carrying: () => G.equipment?.carrying ?? null,
  surface: (pos) => footstepSurface(G.physics?.surfaceAt(pos)),
  ghostState: () => G.ghostState,
  ghostId: () => G.ghost?.state.id,
  level: () => G.level as unknown as LevelData | null,
  journalEntries: () => G.journalEntries,
  collectPlayers: collectPlayerStates,
  pendingEvents: () => G.pendingEvents,
  takeLocalSound: () => G.localSound ?? G.localSounds.shift(),
  clearLocalSound: () => {
    G.localSound = undefined;
  },
  director: () => G.director,
  objectives: () => G.objectives,
  contractElapsed: () => G.contractElapsed,
  ghostLinger: () => G.ghostLinger,
  setGhostLinger: (value) => {
    G.ghostLinger = value;
  },
  random: sharedRandom,
  emit: (event) => G.session?.emit(event),
  syncContractItem: () => syncContractItem(contractPublishView),
  publishState: () => G.session?.publishState(),
  inGame: () => G.phase === 'in_game',
  objectiveComplete: () => objectiveComplete(objectiveReportView),
  reportObjective: (state) => reportObjective(objectiveReportView, state),
};

/** The host state the per-frame audio beat reads: live reads and the respawn sink. */
const frameAudioView: FrameAudioView = {
  audio: () => G.audio,
  camera: () => G.render?.camera,
  player: () => G.player,
  surfaceAt: (pos) => G.physics?.surfaceAt(pos),
  difficulty: () => G.difficulty,
  respawnPlayer: () => respawnPlayer(deathThrowView),
};

/** The host state and sinks the death, respawn and thrown-prop actions read or call. */
const deathThrowView: DeathThrowView = {
  player: () => G.player,
  level: () => G.level,
  spawnPoint: () => G.spawnPoint,
  footOffset: () => playerFootOffset,
  difficulty: () => G.difficulty,
  permadeath: () => G.profile?.permadeath ?? false,
  transport: () => G.transport,
  toast: (text) => G.ui?.toast(text),
  finishMatch,
  scene: () => G.render?.scene,
  thrown: () => G.thrown,
  playerStates: collectPlayerStates,
};

/** The host state the bot loop reads: live reads and session sinks. */
const botFrameView: BotFrameView = {
  bots: () => G.bots,
  botEquipment: () => G.botEquipment,
  equipment: () => G.equipment,
  equipmentView: () => equipmentView,
  level: () => G.level as unknown as LevelData,
  findPath: (nav, from, to) => G.levelGen?.findPath(nav as never, from, to) ?? null,
  random: sharedRandom,
  ghostState: () => G.ghostState,
  noMedication: () => G.profile?.noMedication ?? false,
  lastGhostPos: () => G.lastGhostPos,
  contractComplete: () => G.contractComplete,
  vanPos: () => G.level?.spawnPoints[0],
  playerFlashlightOn: () => G.player?.flashlightOn === true,
  evidenceKnown: (evidence) => G.evidenceDefs.some((e) => e.id === evidence),
  recordEvidence: (evidence, tool, value, playerId, unreliable) => {
    G.session?.recordEvidence(evidence, tool, value, playerId, unreliable);
  },
  chat: (text, playerId) => G.session?.chat(text, playerId),
};

/** The host ghost beat reads: live reads, state sinks and the body holder. */
const ghostBeatView: GhostBeatView = {
  ghost: () => G.ghost,
  ghostView: () => ghostView,
  collectPlayers: collectPlayerStates,
  ghostState: () => G.ghostState,
  setGhostState: (state) => {
    G.ghostState = state;
  },
  setLastGhostPos: (pos) => {
    G.lastGhostPos = pos;
  },
  frozenGhostFrame: () => G.frozenGhostFrame,
  cameraVisible: cameraCanSeeGhost,
  publishSnapshot: (players, ghost) => G.session?.publishSnapshot(players, ghost),
  ghostAvatar: () => G.ghostAvatar,
  setGhostAvatar: (avatar) => {
    G.ghostAvatar = avatar;
  },
  scene: () => G.render?.scene,
  wantedGhostId: () =>
    G.session?.match.ghostId ?? G.ghost?.state.id ?? G.ghostState?.id,
  playerPosition: () => G.player?.position,
};

/**
 * The host state the floor plan beat reads: every field is a live read or
 * callback, so the plan follows the current level, investigator, sightings and
 * objective while the map canvas and summary line stay in the host's DOM.
 */
const floorPlanView: FloorPlanView = {
  map: () => G.map,
  consumeMapPress: () => G.input.consumePress('KeyM'),
  inGame: () => G.phase === 'in_game',
  mapOpen: () => G.ui?.isMapOpen() ?? false,
  setMapOpen: (open) => G.ui?.setMapOpen(open),
  releasePointer: () => G.input.releaseLock(),
  requestPointer: () => G.input.requestLock(),
  toastPlanDuringContract: () => G.ui?.toast(t('toast.planDuringContract')),
  player: () => G.player,
  collectPlayers: collectPlayerStates,
  selfId: () => G.selfId,
  ghostState: () => G.ghostState,
  objectives: () => G.objectives,
  objectiveKind: () => G.objectiveKind,
  level: () => G.level,
  now: () => performance.now(),
  setSummary: (text) => {
    const label = document.getElementById('map-summary');
    if (label) label.textContent = text;
  },
};

/** The host state the picture beat reads: live reads and the render sinks. */
const pictureView: PictureView = {
  render: () => G.render,
  player: () => G.player,
  ghostState: () => G.ghostState,
};

/** The host state the perf HUD beat reads: the meter, the F3 press and the overlay sink. */
const perfHudView: PerfHudView = {
  meter: () => perfMeter,
  consumeToggle: () => G.input.consumePress('F3'),
  ui: () => G.ui,
};

/** The host state the governor beat reads: renderer, meter reading, lights, camera, toast and governor. */
const governorBeatView: GovernorBeatView = {
  render: () => G.render,
  reading: () => perfMeter.latestReading(),
  levelLights: () => G.levelLights,
  cameraPosition: () => G.render?.camera.position,
  toast: (text) => G.ui?.toast(text),
  governor: () => governor,
};

/** The host state the pose publish and fall-rescue beat reads: live reads and sinks. */
const posePublishView: PosePublishView = {
  player: () => G.player,
  transport: () => G.transport,
  syncHostMatch: () => {
    if (!G.thrown || !G.session) return;
    G.session.match.props = G.thrown.landedTransforms();
    G.session.match.flights = G.thrown.flightSnapshots();
    G.session.match.doors = (G.level?.doors ?? []).map((d) => ({
      id: d.id,
      open: d.open,
    }));
  },
  carryingTool: () => G.equipment?.carrying ?? null,
  selfId: () => G.selfId,
  carrierId: () => G.objectives?.carrierId ?? null,
  itemKind: () => G.objectives?.item?.kind ?? null,
  objectiveKind: () => G.objectiveKind,
  floorY: () => G.level?.bounds?.min?.y,
  spawnPoint: () => G.spawnPoint,
  rescuePlayer: () => {
    if (!G.player || !G.spawnPoint) return;
    G.player.placeAt({
      x: G.spawnPoint.x,
      y: G.spawnPoint.y + playerFootOffset,
      z: G.spawnPoint.z,
    });
    // Rescue the player quietly; the toast would fire on every step of a gap.
    G.fallRescues++;
  },
};

/** The host state the equipment beat reads: live reads, transport gates and sinks. */
const equipmentBeatView: EquipmentBeatView = {
  player: () => G.player,
  camera: () => G.render?.camera,
  phase: () => G.phase,
  equipment: () => G.equipment,
  equipmentContextView: () => equipmentView,
  transport: () => G.transport,
  selfId: () => G.selfId,
  recordEvidence: (evidence, tool, value, playerId, unreliable) => {
    G.session?.recordEvidence(evidence, tool, value, playerId, unreliable);
  },
  toast: (text) => G.ui?.toast(text),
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
  updatePerfHud(perfHudView, now);
  // The session keeps the room's clock: it republishes the contract on a
  // timer and interpolates the investigators between the frames the wire
  // delivers, so the ghost moves smoothly instead of jumping.
  G.session?.advance(dt);
  updateThePicture(pictureView);
  updateFloorPlan(floorPlanView);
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
  cullLights(governorBeatView);
  updateWitnessProps({ scene: G.render?.scene, liveProps: G.liveProps }, dt);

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
    updateAudio(frameAudioView, dt);
    handleActions({
      input: G.input,
      player: G.player,
      selectSlot: (index) => selectToolSlot(carriedToolsView, index),
      cycleTool: (steps) => cycleToolSlot(carriedToolsView, steps),
      pickupObjective: () => pickupObjective(carriedToolsView),
      toggleDoor: () => toggleDoorUnderCrosshair(carriedToolsView),
      useTool: () => useCarriedTool(carriedToolsView),
    });

    // Publish our own pose so other peers can render this avatar; the
    // pose-publish seam owns the accumulator (poseAccum -= poseStep with
    // poseStep = 1 / CONFIG.net.inputHz) and carries the remainder.
    publishPose(posePublishView, dt);

    // Host simulates the ghost and publishes the frame. A host without a
    // ghost still publishes, with no ghost in the frame, so the others keep
    // receiving the players and the events instead of freezing.
    if (G.transport?.isHost) updateHostGhost(ghostBeatView, dt);

    updateEquipmentBeat(equipmentBeatView, dt);

    updateFrameParts(framePartsView, dt);

    // Safety net: a player who falls out of the world is put back on the floor.
    rescueFallenPlayer(posePublishView);

    // AI investigators.
    if (G.transport?.isHost) {
      // One snapshot serves every bot's teammate list: positions are the
      // bots' live state vectors, so a bot updated earlier in this loop
      // is seen at its new place through the same references.
      const botFrameStates = collectPlayerStates();
      updateBotFrame(botFrameView, botFrameStates, dt);
    }

    updateRemoteAvatars(remoteAvatarsView, dt);

    // The ghost's body follows its simulation.
    updateGhostAvatar(ghostBeatView, dt);
  }

  // The HUD is a readout of the game, not part of it, so it is written while
  // the game is paused too: the pause screen names the belt from the same
  // model, and a menu that opens before the first frame of the contract had
  // nothing on it until the player resumed.
  if (G.phase === 'in_game')
    updateHud({
      player: () => G.player,
      doors: () => G.level?.doors ?? null,
      equipment: () => G.equipment,
      objectives: () => G.objectives,
      objective: () => G.objective,
      toolCatalogue: () => G.toolCatalogue,
      journalEntries: () => G.journalEntries,
      ghostRoster: () => G.ghostRoster,
      evidenceDefs: () => G.evidenceDefs,
      ui: () => G.ui,
    });

  G.render?.render();
  // The frame is over: the meter reads the renderer, which has just counted
  // the calls and the triangles this frame submitted.
  perfMeter.endFrame();
  // The frame is measured, so the governor can look at the same reading the
  // overlay prints and decide what the next frame should cost.
  governQuality(governorBeatView);
  G.input.endFrame();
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

/** The host callbacks the end of a contract invokes. */
const finishMatchCallbacks: FinishMatchCallbacks = {
  contractIdOf,
  cueSound,
  investigators,
  survivors: survivorsCount,
  saveWallet: () => saveWallet(persistenceView),
  saveCareer: () => saveCareerRecord(persistenceView),
};

/**
 * End the contract. The host decides the outcome and tells everyone; the results screen
 * then returns the group to the truck for the next contract.
 */
function finishMatch(outcome: 'win' | 'loss' | 'abort', reason: string): Promise<void> {
  return runFinishMatch(G, finishMatchCallbacks, outcome, reason);
}

/**
 * The host state the equipment context view reads: every field is a live
 * read or callback so the reused scratch contexts see current state at
 * call time, the same reads the scratch literals made directly before.
 */
const equipmentView: EquipmentContextView = {
  selfId: () => G.selfId,
  camera: () => G.render?.camera ?? null,
  ghostPos: () => G.ghostState?.pos ?? null,
  ghostVisibleToCamera: cameraCanSeeGhost,
  ghostEvidence: currentGhostEvidence,
  player: () => G.player,
  signalsFor: (playerId) =>
    G.ghost?.evidenceSignalsFor?.(playerId) ?? G.ghost?.evidenceSignals,
  tier: currentTier,
  random: sharedRandom,
  lineOfSight: (from, to) => G.physics?.hasLineOfSight(from, to) ?? true,
  spend: (id) => G.economy?.spend(id) ?? false,
  emit: (event) => {
    G.session?.emit({
      kind: event.kind,
      pos: event.pos,
      id: event.id,
      data: event.data,
    });
  },
  smudge: (pos, seconds) => {
    G.ghostFactory?.applySmudge?.(G.ghost as never, pos, seconds);
  },
  sendAct: (kind, payload) => {
    if (!G.transport?.isHost) {
      G.transport?.send('all', { t: 'act', kind, payload });
    }
  },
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
};

/** The host state and sinks the carried-tool actions read or write. */
const carriedToolsView: CarriedToolsView = {
  equipment: () => G.equipment,
  objectives: () => G.objectives,
  player: () => G.player,
  selfId: () => G.selfId,
  carrying: () => G.carrying,
  doors: () => G.level?.doors ?? [],
  nearestDoor: nearestDoorAt,
  toggleDoor,
  emit: (event) => {
    G.session?.emit(event);
  },
  evidenceKnown: (evidence) => G.evidenceDefs.some((e) => e.id === evidence),
  equipmentContext: () => equipmentContext(equipmentView),
  transport: () => G.transport,
  recordEvidence: (evidence, tool, value, playerId, unreliable) => {
    G.session?.recordEvidence(evidence, tool, value, playerId, unreliable);
  },
  toast: (message) => G.ui?.toast(message),
  setLocalSound: (kind) => {
    G.localSound = { kind };
  },
};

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

/** Put the menu's building and the menu's world back behind the menu. */
function restoreMenu(): void {
  restoreMenuScene({
    render: G.render,
    ghostAvatar: G.ghostAvatar,
    liveProps: G.liveProps,
    phase: G.phase,
    carrying: G.equipment?.carrying ?? null,
    player: G.player,
    removeLevelGroup: () => {
      if (G.level?.group) G.render?.scene.remove(G.level.group);
    },
    disposeLevelMaterials: () => G.level?.materials?.dispose(),
    clearLevel: () => {
      G.level = null;
      G.levelLights = [];
    },
    menuLevel: G.menuLevel,
  });
}

const teardownCallbacks = {
  restoreMenuScene: restoreMenu,
  refreshLobby: () => refreshLobby(lobbyRefreshView),
};

const payoutCallbacks = { saveWallet: () => saveWallet(persistenceView) };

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
