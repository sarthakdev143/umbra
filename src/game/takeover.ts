/**
 * Host handover: the next peer adopts the room's contract when its owner
 * leaves.
 *
 * The host hands in its state and the two callbacks that refresh the tier
 * profile and build the ghost context by view on each call, so this module
 * owns the adoption order and the ghost rebuild and needs nothing back from
 * main.ts.
 */

import type { Difficulty, GhostSnapshot, Vec3 } from '../core/types';
import { t } from './text';

/** The tier numbers the rebuilt ghost plays by. */
export interface TakeoverTier {
  eventFrequency: number;
  sanityDrain: number;
  evidenceMislead: number;
  itemDecay: number;
  permanentHunt: boolean;
  noMedication: boolean;
}

/** The difficulty profile the rebuilding ghost's speed and aggression read. */
export interface TakeoverProfile {
  ghostSpeed: number;
  aggression: number;
  huntFrequency: number;
}

/** A ghost as the roster writes it, with the tier applied on rebuild. */
export interface TakeoverGhostDef {
  id: string;
  name: string;
  evidence: string[];
  speed: number;
  aggression: number;
  huntSanityThreshold: number;
  difficulty: number;
  huntFrequency?: number;
  tier?: TakeoverTier;
}

/** The ghost controller the takeover rebuilds. */
export interface TakeoverGhost {
  position: Vec3;
}

/** The factory that builds the ghost controller from its definition. */
export interface TakeoverGhostFactory {
  createGhostController(def: TakeoverGhostDef, ctx: unknown): TakeoverGhost;
}

/** The rules layer's tier lookup. */
export interface TakeoverRules {
  tierFor?(difficulty: Difficulty): TakeoverTier;
}

/** The objective item as the room's last publication recorded it. */
export interface TakeoverItem {
  kind: string;
  pos: Vec3;
  carrierId?: string | null;
}

/** Another investigator's last-heard pose, including a carrier claim. */
export interface TakeoverPose {
  x: number;
  y: number;
  z: number;
  dead: boolean;
  age: number;
  carryingItem?: string | null;
}

/** The room session the takeover reads and republishes. */
export interface TakeoverSession {
  match: {
    difficulty: Difficulty;
    ghostId: string | null;
    players: Record<string, { isHost: boolean }>;
    contract?: { item: TakeoverItem | null } | null;
  };
  remotePoses(): Readonly<Record<string, TakeoverPose>>;
  publishState(): void;
}

/** The objective system the adopted carrier is restored on. */
export interface TakeoverObjectives {
  restoreCarrier(playerId: string, pos: Vec3, kind?: string): boolean;
}

/** The host state the takeover reads and writes (G satisfies this). */
export interface TakeoverView {
  session: TakeoverSession | null;
  selfId: string;
  difficulty: Difficulty;
  profile: TakeoverProfile | null | undefined;
  rulesModule: TakeoverRules | null | undefined;
  ghostFactory: TakeoverGhostFactory | null | undefined;
  ghostState: GhostSnapshot | null | undefined;
  frozenGhostFrame: GhostSnapshot | null | undefined;
  ghost: TakeoverGhost | null;
  ghostDefs: readonly TakeoverGhostDef[];
  objectives: TakeoverObjectives | null | undefined;
  ui: { toast(text: string): void } | null | undefined;
}

/** The host callbacks the takeover invokes; supplied by main. */
export interface TakeoverCallbacks {
  /** Re-read the difficulty profile after the adopted tier changes it. */
  applyDifficultyProfile(): void;
  /** Build the ghost context for the rebuilt controller. */
  ghostContext(): unknown;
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
export function ghostDef(view: TakeoverView, base: TakeoverGhostDef): TakeoverGhostDef {
  const profile = view.profile;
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
    tier: view.rulesModule?.tierFor?.(view.difficulty),
  };
}

/** The roster entry for the ghost in the last frame, or undefined if none is certain. */
function resolveGhostBase(
  view: TakeoverView,
  snapshot: Pick<GhostSnapshot, 'id' | 'evidence'> | null | undefined,
): TakeoverGhostDef | undefined {
  const ghostId = view.session?.match.ghostId;
  const byMatch = ghostId ? view.ghostDefs.find((g) => g.id === ghostId) : undefined;
  if (byMatch) return byMatch;
  const byId = snapshot?.id
    ? view.ghostDefs.find((g) => g.id === snapshot.id)
    : undefined;
  if (byId) return byId;
  const evidence = snapshot?.evidence;
  if (evidence && evidence.length > 0) {
    const key = (list: readonly string[]): string => [...list].sort().join('|');
    const full = view.ghostDefs.filter((g) => key(g.evidence) === key(evidence));
    if (full.length === 1) return full[0];
    const first3 = [...evidence].sort().slice(0, 3).join('|');
    const hits = view.ghostDefs.filter(
      (g) => [...g.evidence].sort().slice(0, 3).join('|') === first3,
    );
    if (hits.length === 1) return hits[0];
  }
  return undefined;
}

/**
 * Put the ghost in this machine's hands.
 *
 * The ghost is the one part of a contract that is a simulation rather than a
 * value, so it cannot simply be written down. The new host rebuilds it from
 * the contract's own record - the ghost the contract drew and the tier it is
 * played on - and it starts again where it was standing.
 */
export function takeOverGhost(view: TakeoverView, callbacks: TakeoverCallbacks): void {
  if (!view.ghostFactory) return;
  const snapshot = view.ghostState;
  const base = resolveGhostBase(view, snapshot);
  if (!base) {
    // Nothing certain to rebuild from: hold the last frame instead of
    // letting the ghost vanish from the new owner's world.
    if (snapshot) view.frozenGhostFrame = snapshot;
    return;
  }
  if (view.session && view.session.match.ghostId !== base.id) {
    view.session.match.ghostId = base.id;
  }
  view.ghost = view.ghostFactory.createGhostController(
    ghostDef(view, base),
    callbacks.ghostContext(),
  );
  view.frozenGhostFrame = null;
  // It carries on from where it was standing.
  const pos = snapshot?.pos;
  if (pos) {
    view.ghost.position.x = pos.x;
    view.ghost.position.y = pos.y;
    view.ghost.position.z = pos.z;
  }
}

/**
 * Take the contract over from a host that has left.
 *
 * The room's next peer owns the room now, and the contract goes with it: the
 * same ghost, the same tier, the same journal and the same objective, and the
 * ghost carries on from where it was standing.
 */
export function takeOverContract(
  view: TakeoverView,
  callbacks: TakeoverCallbacks,
  whoLeft: string,
): void {
  const session = view.session;
  if (!session) return;
  const me = session.match.players[view.selfId];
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
    tier !== view.difficulty
  ) {
    view.difficulty = tier;
    callbacks.applyDifficultyProfile();
  }
  takeOverGhost(view, callbacks);
  // The objective item carries on too: adopt the carrier the room's last
  // publication recorded, so this machine does not strand the item at its
  // spawn point while another investigator still carries it (and cannot
  // pick up a second copy of it here).
  const adoptedItem = session.match.contract?.item;
  if (adoptedItem?.carrierId && view.objectives) {
    view.objectives.restoreCarrier(
      adoptedItem.carrierId,
      adoptedItem.pos,
      adoptedItem.kind,
    );
  } else if (adoptedItem && view.objectives) {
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
      view.objectives.restoreCarrier(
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
  view.ui?.toast(t('toast.hostLeftYouHaveContract'));
}
