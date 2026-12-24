/**
 * The lobby refresh, moved out of main.ts.
 *
 * The host hands in a view of the state each read touches (the room transport
 * and session, the phase, the map table, voice peers, the tier profile, the
 * chosen map/contract/tier and their setters, the rules table's tiers, and the
 * lobby screen plus page selects) so this module owns the contract pool
 * filtering, the cached option lists and the refresh order, and needs nothing
 * back from main.ts.
 */

import type { Difficulty, Phase, PlayerInfo } from '../core/types';
import { OBJECTIVE_LABELS, objectivePool, type ObjectiveKind } from './match';

/** One tier as the rules table names it for the lobby. */
export interface LobbyTierOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
}

/** The room transport slice the lobby reads. */
export interface LobbyRefreshTransport {
  readonly roomId: string;
  readonly isHost: boolean;
}

/** The session slice the lobby reads and a tier change publishes through. */
export interface LobbyRefreshSession {
  readonly match: { readonly players: Record<string, PlayerInfo> };
  setDifficulty(difficulty: Difficulty): void;
}

/** The voice peer slice the roster marks as speaking. */
export interface LobbyVoicePeer {
  readonly id: string;
  readonly talking: boolean;
}

/** The tier profile slice the lobby lead line reads. */
export interface LobbyProfile {
  readonly description?: string;
}

/** The lobby screen sink. */
export interface LobbyRefreshUi {
  showLobby(
    code: string,
    players: Record<string, PlayerInfo>,
    isHost: boolean,
    maps: { id: string; name: string }[],
    speaking?: ReadonlySet<string>,
    lead?: string,
  ): void;
}

/** The host state, page selects and option factory the lobby refresh reads or writes. */
export interface LobbyRefreshView {
  /** The room transport, when connected. */
  transport(): LobbyRefreshTransport | null | undefined;
  /** The room session, when a room is open. */
  session(): LobbyRefreshSession | null | undefined;
  /** The current game phase: the lobby is replaced during a night and its report. */
  phase(): Phase;
  /** The authored map table, empty until the data module loads. */
  maps(): { id: string; name: string; subtitle?: string }[];
  /** The voice peers, so the roster marks who is speaking. */
  voicePeers(): readonly LobbyVoicePeer[];
  /** The current tier profile, with the lobby's description line. */
  profile(): LobbyProfile | null | undefined;
  /** The lobby screen, when the interface is built. */
  ui(): LobbyRefreshUi | null | undefined;
  /** The chosen map, and its setter from the location select. */
  mapId(): string;
  setMapId(id: string): void;
  /** The chosen contract kind, and its setter from the contract select. */
  objectiveKind(): ObjectiveKind;
  setObjectiveKind(kind: ObjectiveKind): void;
  /** The chosen tier, and its setter from the tier select. */
  difficulty(): Difficulty;
  setDifficulty(difficulty: Difficulty): void;
  /** Re-read the difficulty profile after a tier change. */
  applyDifficultyProfile(): void;
  /** Every tier the rules table offers, in its order. */
  tierOptions(): readonly LobbyTierOption[];
  /** The location select on the page. */
  mapSelect(): HTMLSelectElement | null;
  /** The contract select on the page. */
  objectiveSelect(): HTMLSelectElement | null;
  /** The tier select on the page. */
  difficultySelect(): HTMLSelectElement | null;
  /** Make one option element for a select. */
  createOption(): HTMLOptionElement;
}

let objectiveOptionsSignature = '';
let tierOptionsSignature = '';

/**
 * The locations on offer. Read from the authored map table when the data module is
 * available, with a small fallback so the lobby is never empty.
 */
function listMaps(view: LobbyRefreshView): { id: string; name: string }[] {
  const maps = view.maps();
  if (maps.length) return maps;
  return [
    { id: 'grafton', name: 'Grafton Farmhouse' },
    { id: 'tanglewood', name: 'Tanglewood Drive' },
  ];
}

/**
 * The contracts on offer.
 *
 * The tier decides which contracts a team can take, and the pool says so. The
 * lobby ignored it and offered every objective at every tier, so the harder
 * contracts carried the ones the rules meant to keep out of them.
 */
function refreshObjectiveOptions(view: LobbyRefreshView): void {
  const objSel = view.objectiveSelect();
  if (!objSel) return;
  const pool = objectivePool(view.difficulty());
  const host = view.transport()?.isHost ?? false;
  // The host chooses the contract. On the other machines it is the host's
  // choice that is shown, even when it is not one the local tier allows.
  const kinds =
    host || pool.includes(view.objectiveKind())
      ? pool
      : [...pool, view.objectiveKind()];
  const signature = kinds.join('|');
  if (signature !== objectiveOptionsSignature) {
    objectiveOptionsSignature = signature;
    objSel.innerHTML = '';
    for (const kind of kinds) {
      const o = view.createOption();
      o.value = kind;
      o.textContent = OBJECTIVE_LABELS[kind];
      objSel.appendChild(o);
    }
  }
  // A tier that no longer allows the chosen contract takes it back.
  if (host && !pool.includes(view.objectiveKind())) {
    view.setObjectiveKind(pool[0] ?? 'identify');
  }
  objSel.value = view.objectiveKind();
}

/**
 * The tiers on offer.
 *
 * The rules table owns the tier names, so the lobby is rebuilt from it rather
 * than reading a list the page kept, which could say another thing.
 */
function refreshTierOptions(view: LobbyRefreshView, sel: HTMLSelectElement): void {
  const options = view.tierOptions();
  // Without the rules module there is no table to read the tiers out of.
  if (options.length === 0) return;
  const signature = options.map((o) => o.value + ':' + o.label).join('|');
  if (signature !== tierOptionsSignature) {
    tierOptionsSignature = signature;
    sel.innerHTML = '';
    for (const option of options) {
      const o = view.createOption();
      o.value = option.value;
      o.textContent = option.label;
      sel.appendChild(o);
    }
  }
}

/**
 * Redraw the lobby: the roster, the location list, the contract pool, the tier
 * list and the chosen values, in that order.
 */
export function refreshLobby(view: LobbyRefreshView): void {
  const transport = view.transport();
  const session = view.session();
  if (!transport || !session) return;
  // During a match the lobby is replaced by the HUD.
  if (view.phase() === 'in_game' || view.phase() === 'post_game') return;
  const maps = listMaps(view);
  const speaking = new Set(
    view
      .voicePeers()
      .filter((p) => p.talking)
      .map((p) => p.id),
  );
  view.ui()?.showLobby(
    transport.roomId,
    session.match.players,
    transport.isHost,
    maps,
    speaking,
    // The tier says what the night is: the lobby shows the rule the
    // investigators are playing by, not just its name.
    view.profile()?.description,
  );
  const mapSel = view.mapSelect();
  if (mapSel) {
    mapSel.value = view.mapId();
    mapSel.onchange = () => {
      view.setMapId(mapSel.value);
    };
  }
  const objSel = view.objectiveSelect();
  if (objSel) {
    refreshObjectiveOptions(view);
    objSel.onchange = () => {
      view.setObjectiveKind(objSel.value as ObjectiveKind);
    };
  }
  const diffSel = view.difficultySelect();
  if (diffSel) {
    refreshTierOptions(view, diffSel);
    diffSel.value = view.difficulty();
    // The owner picks the tier. The other machines are told which tier it is,
    // so the pick is the owner's and nobody else's.
    diffSel.disabled = !view.transport()?.isHost;
    diffSel.onchange = () => {
      view.setDifficulty(diffSel.value as Difficulty);
      view.applyDifficultyProfile();
      // The room is told, so every machine plays by the tier the owner chose.
      view.session()?.setDifficulty(view.difficulty());
      // A harder tier changes which contracts are on offer.
      refreshObjectiveOptions(view);
    };
  }
}
