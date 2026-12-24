/**
 * The contract publication helpers, moved out of main.ts.
 *
 * The host hands in a view of the state each read touches (the contract
 * generator and proved contract, the room session, the tier, the chosen
 * objective, the survivor count and the live objective system), so this module
 * owns the publication, placement check and item-sync rules and needs nothing
 * back from main.ts.
 */

import type { Difficulty, Vec3 } from '../core/types';
import { OBJECTIVE_LABELS, type ObjectiveKind, type PublishedContract } from './match';

/** The object a contract places in the world, when it has one. */
export interface ContractPublishItem {
  kind: string;
  pos: Vec3;
}

/** A proved contract, as far as publication reads it. */
export interface ContractPublishContract {
  item: ContractPublishItem | null;
}

/** A contract, or the reason the generator refused one. */
export interface ContractPublishResult {
  ok: boolean;
  contract?: ContractPublishContract;
  refusal?: { code: string; reason: string };
}

/** The contract generator slice the helpers read. */
export interface ContractPublishFactory {
  generateContract(request: {
    seed: number;
    difficulty: string;
    mapId: string;
    ghostId?: string;
    objective: string;
    survivors: number;
  }): ContractPublishResult;
}

/** The room session slice the helpers read and publish through. */
export interface ContractPublishSession {
  readonly match: {
    contract?: PublishedContract | null;
    ghostId?: string | null;
  };
  publishState(): void;
}

/** The live objective item slice kept in sync with the published placement. */
export interface ContractPublishObjectives {
  readonly item?: { readonly pos: Vec3 } | null;
  readonly carrierId?: string | null;
}

/** The host state the contract publication helpers read or write. */
export interface ContractPublishView {
  /** The contract generator, loaded at runtime; null until then. */
  contractFactory(): ContractPublishFactory | null | undefined;
  /** The room session, when a room is open. */
  session(): ContractPublishSession | null | undefined;
  /** The tier the night is played by. */
  difficulty(): Difficulty;
  /** The chosen objective kind. */
  objectiveKind(): ObjectiveKind;
  /** The investigators still standing for the night. */
  survivors(): number;
  /** The proved contract of the night, when there is one. */
  contract(): ContractPublishContract | null | undefined;
  /** The live objective system, when it is built. */
  objectives(): ContractPublishObjectives | null | undefined;
}

/**
 * The contract of the night being played.
 *
 * It is built from the seed, the map, the tier, the objective and the ghost,
 * and every one of those is known to the whole room, so the host and every
 * client build the same contract and put the objective item in the same
 * place. The generator refuses a contract it cannot prove, and a refused
 * contract is not played.
 */
export function contractOf(
  view: ContractPublishView,
  mapId: string,
  seed: number,
): ContractPublishContract | null {
  const factory = view.contractFactory();
  if (!factory) return null;
  const result = factory.generateContract({
    seed,
    difficulty: view.difficulty(),
    mapId,
    ghostId: view.session()?.match.ghostId ?? undefined,
    objective: view.objectiveKind(),
    survivors: Math.max(1, view.survivors()),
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
 * @param view the host state and session
 * @param seed the seed the night was built from
 * @param mapId the building the night is played in
 */
export function publishContract(
  view: ContractPublishView,
  seed: number,
  mapId: string,
): void {
  const item = view.contract()?.item ?? null;
  const published: PublishedContract = {
    seed,
    mapId,
    objective: view.objectiveKind(),
    item: item ? { kind: item.kind as ObjectiveKind, pos: { ...item.pos } } : null,
  };
  // The placement travels inside the state, so the same publication that
  // tells a machine the night also tells it where the objective item goes.
  const session = view.session();
  if (session) {
    session.match.contract = published;
    session.publishState();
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
export function syncContractItem(view: ContractPublishView): void {
  const published = view.session()?.match.contract;
  const live = view.objectives()?.item;
  if (!published?.item || !live) return;
  published.item.carrierId = view.objectives()?.carrierId ?? null;
  published.item.pos = { ...live.pos };
}

/**
 * The contract for the night being played, when the room told us one.
 *
 * The host publishes the contract before the night begins, so the placement
 * is here by the time the state says the match has started. A contract for
 * another night is no contract for this one.
 *
 * @param view the host state and room session
 * @param mapId the building this night is played in
 * @param seed the seed this night was built from
 * @returns the published contract, or null when the room has not said
 */
export function placementFor(
  view: ContractPublishView,
  mapId: string,
  seed: number,
): PublishedContract | null {
  // The state is the room's word and it arrives off the wire, so the placement
  // is read the way the state is read: the shape this machine can stand an item
  // in, or nothing. There is no other place the placement lives.
  const session = view.session();
  const published = session?.match.contract;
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
