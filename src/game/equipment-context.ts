/**
 * Equipment context assembly: the per-call context the equipment system
 * reads in tick/use, for the local player and for every bot position.
 *
 * The host hands in a view of the state each field reads (camera, ghost,
 * player, signals, tier, wallet, session, transport, physics) and the
 * per-call arguments (position, restoreSanity callback, player id). This
 * module needs nothing back from main.ts.
 *
 * Both contexts are reused scratch objects, filled in place per call: the
 * equipment system reads its context synchronously in tick/use and stores
 * nothing of it (the one assignment from ctx is a spirit-box boolean), and
 * its emit path reenters only event handling (throwProp/swingDoor/toast),
 * never equipment — so one object serves every call. The closures inside
 * read the live view and the current scratch fields at call time, so a
 * caller must not retain a returned context past its synchronous use. The
 * ghost controller retains its own context separately (ghostContext in
 * main.ts), untouched by this scratch sharing.
 */

import type { Vec3, EvidenceId, WorldEventKind } from '../core/types';
import type { EquipmentContext } from './equipment/types';
import type { TierProfile } from './rules/tier';

/** The host state and actions the equipment contexts read or call. */
export interface EquipmentContextView {
  /** The local player's id. */
  selfId(): string;
  /** The render camera whose forward vector the tools use. */
  camera(): { rotation: { x: number; y: number } } | null | undefined;
  /** The ghost's current position, or null when absent. */
  ghostPos(): Vec3 | null;
  /** Whether the camera can see the ghost right now. */
  ghostVisibleToCamera(): boolean;
  /** The evidence the ghost in the building leaves behind. */
  ghostEvidence(): readonly EvidenceId[] | undefined;
  /** The local player, or null outside a match. */
  player():
    { position: Vec3; flashlightOn: boolean; sanity: number } | null | undefined;
  /** The ghost's evidence signals for one investigator, when known. */
  signalsFor(playerId: string): ReadonlyMap<string, number> | undefined;
  /** The tier the contract is played on. */
  tier(): TierProfile | undefined;
  random: () => number;
  lineOfSight(from: Vec3, to: Vec3): boolean;
  /** Spend one use of a consumable from the shared wallet. */
  spend(id: string): boolean;
  emit(event: {
    kind: WorldEventKind;
    pos?: Vec3;
    id?: string;
    data?: Record<string, unknown>;
  }): void;
  /** Drive the ghost away from a burning smudge. */
  smudge(pos: Vec3, seconds: number): void;
  /** Travel a local tool act to the host; a host no-ops. */
  sendAct(kind: 'salt' | 'smudge', payload: unknown): void;
  /** The local player's pill: spend before writing sanity. */
  restoreSanity: (amount: number) => boolean;
}

const EMPTY_SIGNALS: ReadonlyMap<string, number> = new Map();
const equipmentFwdScratch: Vec3 = { x: 0, y: 0, z: -1 };
let activeView!: EquipmentContextView;

/**
 * Reused context for equipmentContextAt (bot ticks and bot tool uses).
 * The equipment system reads its context synchronously in tick/use and
 * stores nothing of it, and its emit path reenters only event handling
 * (throwProp/swingDoor/toast), never equipment — so one object serves
 * every call, its closures reading the current fields at call time.
 */
const equipmentCtxAtScratch: EquipmentContext = {
  playerId: '',
  position: { x: 0, y: 0, z: 0 },
  forward: equipmentFwdScratch,
  dt: 1 / 60,
  time: 0,
  ghostPos: null,
  ghostDistance: Infinity,
  ghostVisible: false,
  ghostVisibleToCamera: false,
  ghostEvidence: undefined,
  flashlightOn: false,
  signals: EMPTY_SIGNALS,
  sanity: 100,
  tier: undefined,
  lineOfSight: (to: Vec3) => activeView.lineOfSight(equipmentCtxAtScratch.position, to),
  distanceToProp: () => Infinity,
  nearestProp: () => null,
  random: Math.random,
  restoreSanity: undefined,
  // The shared wallet owns the consumables, whoever spends them.
  spend: (id: string) => activeView.spend(id),
  emit: (event) => {
    activeView.emit(event);
  },
  deploySalt: (pos: Vec3) => {
    // The team shares one wallet: a bot's pour spends from it like any
    // investigator's, and the pile lands in the bot's own registry.
    if (!activeView.spend('salt')) return false;
    // A pile is poured, not broken: salt hitting the floor is the pour.
    // The shatter is a pile the ghost walked over, which is a different
    // thing and says so where it happens.
    activeView.emit({ kind: 'saltScatter', pos });
    return true;
  },
  burnSmudge: (pos: Vec3, seconds: number) => {
    if (!activeView.spend('smudge')) return false;
    activeView.emit({ kind: 'smudge', pos, id: equipmentCtxAtScratch.playerId });
    activeView.smudge(pos, seconds);
    return true;
  },
  extinguishCandle: (pos: Vec3) => {
    activeView.emit({ kind: 'lightFlicker', pos });
  },
};

/** The equipment context for a position other than the player's own. */
export function equipmentContextAt(
  view: EquipmentContextView,
  pos: Vec3,
  restoreSanity?: (amount: number) => boolean,
  playerId?: string,
): EquipmentContext {
  activeView = view;
  const cam = view.camera();
  if (cam) {
    equipmentFwdScratch.x = -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x);
    equipmentFwdScratch.y = -Math.sin(cam.rotation.x);
    equipmentFwdScratch.z = -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x);
  } else {
    equipmentFwdScratch.x = 0;
    equipmentFwdScratch.y = 0;
    equipmentFwdScratch.z = -1;
  }
  const ghostPos = view.ghostPos();
  const gdist = ghostPos
    ? Math.hypot(ghostPos.x - pos.x, ghostPos.z - pos.z)
    : Infinity;
  const pid = playerId ?? view.selfId();
  equipmentCtxAtScratch.playerId = pid;
  equipmentCtxAtScratch.position = pos;
  equipmentCtxAtScratch.time = performance.now() / 1000;
  equipmentCtxAtScratch.ghostPos = ghostPos;
  equipmentCtxAtScratch.ghostDistance = gdist;
  equipmentCtxAtScratch.ghostVisible = gdist < 12;
  // A ghost that cannot be filmed cannot be photographed either.
  equipmentCtxAtScratch.ghostVisibleToCamera = view.ghostVisibleToCamera();
  // What the ghost in the building leaves behind, so a tool that reaches
  // past the published field can tell "too far" from "this ghost leaves
  // no such evidence".
  equipmentCtxAtScratch.ghostEvidence = view.ghostEvidence();
  equipmentCtxAtScratch.flashlightOn = view.player()?.flashlightOn ?? false;
  // Measured from this investigator, not from whoever stands nearest
  // the ghost: a bot's tools read the bot's own map.
  equipmentCtxAtScratch.signals = view.signalsFor(pid) ?? EMPTY_SIGNALS;
  equipmentCtxAtScratch.sanity = view.player()?.sanity ?? 100;
  // The tier the contract is played on.
  equipmentCtxAtScratch.tier = view.tier();
  // Whoever is holding the tool gets their own nerve back: the pills are
  // sold in the truck shop, so they have to do something.
  equipmentCtxAtScratch.restoreSanity = restoreSanity;
  equipmentCtxAtScratch.random = view.random;
  return equipmentCtxAtScratch;
}

/**
 * Reused context for the local player's equipmentContext(): the
 * equipment system reads its context synchronously in tick/use and
 * stores nothing of it, and its emit path reenters only event handling,
 * never equipment. Closures read the live view or the scratch fields at
 * call time; restoreSanity keeps its exact spend-before-write ordering —
 * a refused spend restores nothing.
 */
const equipmentCtxScratch: EquipmentContext = {
  playerId: '',
  position: { x: 0, y: 0, z: 0 },
  forward: equipmentFwdScratch,
  dt: 1 / 60,
  time: 0,
  ghostPos: null,
  ghostDistance: Infinity,
  ghostVisible: false,
  ghostVisibleToCamera: false,
  ghostEvidence: undefined,
  flashlightOn: false,
  signals: EMPTY_SIGNALS,
  sanity: 100,
  tier: undefined,
  lineOfSight: (to: Vec3) => activeView.lineOfSight(equipmentCtxScratch.position, to),
  distanceToProp: () => Infinity,
  nearestProp: () => null,
  random: Math.random,
  // The pills put the investigator's nerve back. They were sold in the shop
  // and they did nothing at all: the equipment asked the context to restore
  // the sanity and the context had no way to answer.
  restoreSanity: (amount: number): boolean => activeView.restoreSanity(amount),
  // The wallet owns the consumables, so the tool that is raised or lit asks
  // it first: a use the wallet cannot pay for is refused rather than given.
  spend: (id: string) => activeView.spend(id),
  emit: (event) => {
    activeView.emit(event);
  },
  deploySalt: (pos: Vec3, radius: number) => {
    // The wallet owns the consumables: what the player has is what they
    // can throw, and a pour takes one use of the salt.
    if (!activeView.spend('salt')) return false;
    // A pile is poured, not broken: salt hitting the floor is the pour.
    // The shatter is a pile the ghost walked over, which is a different
    // thing and says so where it happens.
    activeView.emit({ kind: 'saltScatter', pos });
    // The ghost lives on the host, so the pile has to travel there.
    activeView.sendAct('salt', { pos, radius });
    return true;
  },
  burnSmudge: (pos: Vec3, seconds: number) => {
    // The stick is a consumable the wallet owns, so burning one spends it.
    if (!activeView.spend('smudge')) return false;
    activeView.emit({ kind: 'smudge', pos, id: activeView.selfId() });
    // A burning smudge drives the ghost out of the room.
    activeView.smudge(pos, seconds);
    // The ghost lives on the host, so the act has to travel there.
    activeView.sendAct('smudge', { pos, seconds });
    return true;
  },
  extinguishCandle: (pos: Vec3) => {
    activeView.emit({ kind: 'lightFlicker', pos });
  },
};

export function equipmentContext(view: EquipmentContextView): EquipmentContext {
  activeView = view;
  const p = view.player()!;
  const cam = view.camera()!;
  equipmentFwdScratch.x = -Math.sin(cam.rotation.y) * Math.cos(cam.rotation.x);
  equipmentFwdScratch.y = -Math.sin(cam.rotation.x);
  equipmentFwdScratch.z = -Math.cos(cam.rotation.y) * Math.cos(cam.rotation.x);
  const ghostPos = view.ghostPos();
  const gdist = ghostPos
    ? Math.hypot(ghostPos.x - p.position.x, ghostPos.z - p.position.z)
    : Infinity;
  equipmentCtxScratch.playerId = view.selfId();
  equipmentCtxScratch.position = p.position;
  equipmentCtxScratch.time = performance.now() / 1000;
  equipmentCtxScratch.ghostPos = ghostPos;
  equipmentCtxScratch.ghostDistance = gdist;
  equipmentCtxScratch.ghostVisible = gdist < 12;
  // A ghost that cannot be filmed cannot be photographed either.
  equipmentCtxScratch.ghostVisibleToCamera = view.ghostVisibleToCamera();
  // What the ghost in the building leaves behind.
  equipmentCtxScratch.ghostEvidence = view.ghostEvidence();
  equipmentCtxScratch.flashlightOn = p.flashlightOn;
  // Measured from the player holding the tool, not from the nearest one.
  equipmentCtxScratch.signals = view.signalsFor(view.selfId()) ?? EMPTY_SIGNALS;
  equipmentCtxScratch.sanity = p.sanity;
  // The tier the contract is played on.
  equipmentCtxScratch.tier = view.tier();
  equipmentCtxScratch.random = view.random;
  return equipmentCtxScratch;
}
