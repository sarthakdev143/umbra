/**
 * The host's match preparation, moved out of main.ts.
 *
 * The host hands in its state and sinks by view on each call, so this module
 * owns the ghost-roster and map fallback, the night's ghost definition and the
 * contract funnel through publication, and needs nothing back from main.ts.
 * Entering the building, creating the ghost and resetting the night stay in
 * main beside the orchestration.
 *
 * Order matters: the roster and ghost are settled before the contract is
 * asked for, a refused contract stops the night without publishing one, and
 * the proved contract is published before the caller enters the match.
 */

import {
  publishContract,
  type ContractPublishContract,
  type ContractPublishView,
} from './contract-publish';
import { t } from './text';

/** One map entry the lobby lists and the start fallback fills. */
export interface StartMatchMap {
  id: string;
  name: string;
  subtitle: string;
}

/** A ghost as the roster writes it, before the tier is applied. */
export interface StartMatchGhostBase {
  id: string;
  name: string;
  evidence: string[];
  speed: number;
  aggression: number;
  huntSanityThreshold: number;
  difficulty: number;
}

/** The ghost definition handed to the ghost factory after the match starts. */
export interface StartMatchGhostDef extends StartMatchGhostBase {
  huntFrequency?: number;
  tier?: unknown;
}

/** The roster entry the deduction board reads. */
export interface StartMatchRosterEntry {
  id: string;
  name: string;
  evidence: string[];
  difficulty: number;
}

/** The data module slice the start fallback reads. */
export interface StartMatchData {
  GHOST_ROSTER: readonly StartMatchGhostBase[];
  MAP_SPECS: readonly StartMatchMap[];
}

/** The lobby sinks a refused contract reports through. */
export interface StartMatchUi {
  toast(text: string): void;
  setLobbyError(text: string): void;
}

/** The host state and sinks preparing the night reads or writes. */
export interface StartMatchView {
  /** The lobby sinks, when the interface is up. */
  ui(): StartMatchUi | null | undefined;
  /** The data module loaded at boot, when it was found. */
  dataModule(): StartMatchData | null | undefined;
  /** The maps the lobby offers. */
  maps(): readonly StartMatchMap[];
  /** Fill the map table from the data module. */
  setMaps(maps: StartMatchMap[]): void;
  /** The building chosen for tonight. */
  mapId(): string;
  /** Point the lobby at a map the table actually lists. */
  setMapId(id: string): void;
  /** Fill the roster the deduction board reads. */
  setGhostRoster(roster: StartMatchRosterEntry[]): void;
  /** Apply the difficulty profile to the roster entry chosen for tonight. */
  ghostDef(base: StartMatchGhostBase): StartMatchGhostDef;
  /** The contract publication state shared with the match entry. */
  contractPublish(): ContractPublishView;
  /** Store the proved contract, or clear it when none was proved. */
  setContract(contract: ContractPublishContract | null): void;
}

/** What the night's preparation settled, and whether it was refused. */
export interface StartMatchPreparation {
  /** The night's ghost definition, or null when it could not be built. */
  def: StartMatchGhostDef | null;
  /** True when the generator refused the contract, so the night must not start. */
  refused: boolean;
}

/**
 * Settle tonight's ghost and contract before the building is made.
 *
 * The roster and map fallback run first, then the ghost definition, then the
 * contract request. A refused contract tells the lobby why and stops here; a
 * proved contract is stored and published to the room, and the caller enters
 * the match only after this resolves.
 *
 * @param view the host state and sinks
 * @param seed the seed the night is built from
 * @returns the ghost definition for after entry and whether the night was refused
 */
export async function prepareStartMatch(
  view: StartMatchView,
  seed: number,
): Promise<StartMatchPreparation> {
  const publish = view.contractPublish();

  // The roster, and the ghost this night is about, are settled before the
  // building is made: the contract names the ghost, and a contract has to be
  // proved before the night starts.
  let def: StartMatchGhostDef | null = null;
  try {
    const data = (view.dataModule() ??
      (await import('./data/index.js'))) as unknown as StartMatchData;
    const roster = data.GHOST_ROSTER;
    view.setGhostRoster(
      roster.map((g) => ({
        id: g.id,
        name: g.name,
        evidence: g.evidence,
        difficulty: g.difficulty,
      })),
    );
    if (!view.maps().length) {
      view.setMaps(
        data.MAP_SPECS.map((m) => ({
          id: m.id,
          name: m.name,
          subtitle: m.subtitle,
        })),
      );
    }
    if (view.maps().length && !view.maps().some((m) => m.id === view.mapId())) {
      view.setMapId(view.maps()[0].id);
    }
    const base = roster[Math.floor(Math.random() * roster.length)];
    // The difficulty profile scales how the ghost behaves.
    def = view.ghostDef(base);
    publish.session()!.match.ghostId = def.id;
  } catch (err) {
    console.warn('[main] ghost unavailable', err);
  }

  // The contract is one thing: the building, the ghost, the tier, the
  // objective and the money, with four proofs that it can be finished, that
  // it can be solved, that the ghost has a home there and that it is paid
  // right. A contract that cannot be proved is not offered.
  const factory = publish.contractFactory();
  const contract = factory
    ? factory.generateContract({
        seed,
        difficulty: publish.difficulty(),
        mapId: view.mapId(),
        ghostId: def?.id ?? undefined,
        objective: publish.objectiveKind(),
        survivors: Math.max(1, publish.survivors()),
      })
    : null;
  if (contract && !contract.ok) {
    // The night is not played, and the player is told why in the lobby
    // rather than being dropped into a contract that cannot be kept.
    const refused = contract.refusal?.reason ?? t('lobby.error.contractRefused');
    view.ui()?.setLobbyError(refused);
    view.ui()?.toast(refused);
    return { def, refused: true };
  }
  view.setContract(contract?.contract ?? null);
  // The contract travels to the clients before the night begins: the objective
  // item has to stand in the same place on every machine, and the place is
  // the one the contract names.
  publishContract(publish, seed, view.mapId());
  return { def, refused: false };
}
