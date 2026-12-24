/**
 * The host judgement helpers, moved out of main.ts.
 *
 * The host hands in a view of the state each helper reads (the ghost snapshot
 * and roster, the room session and its match, the transport and ghost
 * factory, the current map id, the dead-player set and the local player), so
 * this module owns the evidence fallback, the camera visibility answer, the
 * contract id and the survivor counts, and needs nothing back from main.ts.
 *
 * These are the reads that decide what the ghost leaves behind, what the
 * camera can film, which night a payout belongs to and who was still standing
 * to split it. The snapshot stays the primary source where the host published
 * one; the session roster is the fallback, and the local machine is always an
 * investigator even before the lobby has heard of it.
 */

/** The ghost snapshot fields the judgement helpers read. */
export interface JudgementGhostSnapshot {
  readonly evidence?: readonly string[];
  readonly cameraVisible?: boolean;
}

/** One ghost roster entry, as far as its evidence list is read. */
export interface JudgementGhostRosterEntry {
  readonly id: string;
  readonly evidence?: readonly string[];
}

/** The ghost factory slice the camera visibility answer asks. */
export interface JudgementGhostFactory {
  isVisibleToCamera?(controller: unknown): boolean;
}

/** The room transport slice the camera visibility answer reads. */
export interface JudgementTransport {
  readonly isHost?: boolean;
}

/** The match fields the judgement helpers read. */
export interface JudgementMatch {
  readonly ghostId?: string | null;
  readonly mapId?: string | null;
  readonly seed?: number | null;
  readonly startedAt?: number | null;
  readonly players?: Readonly<Record<string, { readonly isBot?: boolean } | undefined>>;
}

/** The open room session slice the judgement helpers read. */
export interface JudgementSession {
  readonly match: JudgementMatch;
}

/** The host state the judgement helpers read. */
export interface JudgementView {
  /** The ghost frame the host published, when there is one. */
  ghostState(): JudgementGhostSnapshot | null | undefined;
  /** The open room session, when there is one. */
  session(): JudgementSession | null | undefined;
  /** The whole ghost roster, for the evidence fallback. */
  ghostRoster(): readonly JudgementGhostRosterEntry[];
  /** The room transport, for whether this machine is the host. */
  transport(): JudgementTransport | null | undefined;
  /** The live ghost controller, when the host has built one. */
  ghost(): unknown;
  /** The ghost module slice that answers camera visibility. */
  ghostFactory(): JudgementGhostFactory | null | undefined;
  /** The building the night is played in. */
  mapId(): string;
  /** The investigators the host has seen die. */
  deadPlayers(): ReadonlySet<string>;
  /** The id of this machine. */
  selfId(): string;
  /** The local player, when one exists. */
  player(): { readonly dead?: boolean } | null | undefined;
}

/**
 * The evidence the ghost in the building leaves behind.
 *
 * The ghost publishes every field over a fixed range, so a field at zero
 * means either that the ghost is too far away or that this ghost leaves no
 * such evidence. Only the evidence list tells the two apart, and a tool
 * that reaches further than the published field needs to know. The snapshot
 * list is the primary source; without one, the session's ghost id names the
 * roster entry the host is playing.
 */
export function currentGhostEvidence(
  view: JudgementView,
): readonly string[] | undefined {
  const state = view.ghostState();
  if (state?.evidence) return state.evidence;
  const id = view.session()?.match.ghostId;
  if (!id) return undefined;
  return view.ghostRoster().find((g) => g.id === id)?.evidence;
}

/**
 * Whether a camera can see the ghost right now.
 *
 * The ghost lives on the host, so the host is the one that knows: it asks the
 * ghost module, and a module without the probe lets the camera see the ghost.
 * A client reads the answer off the snapshot the host publishes, defaulting
 * to visible when the snapshot does not say.
 */
export function cameraCanSeeGhost(view: JudgementView): boolean {
  if (view.transport()?.isHost && view.ghost()) {
    return view.ghostFactory()?.isVisibleToCamera?.(view.ghost()) ?? true;
  }
  return view.ghostState()?.cameraVisible ?? true;
}

/**
 * The id of the contract being played.
 *
 * A payout belongs to one night only, so the guard that stops a machine
 * paying twice can tell this contract from the last one. The match's own map,
 * seed and start time identify the night; the local map and zeros stand in
 * before the session has published a match.
 */
export function contractIdOf(view: JudgementView): string {
  const match = view.session()?.match;
  return [match?.mapId ?? view.mapId(), match?.seed ?? 0, match?.startedAt ?? 0].join(
    ':',
  );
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
export function investigators(view: JudgementView): { id: string; alive: boolean }[] {
  const roster = view.session()?.match.players ?? {};
  const out: { id: string; alive: boolean }[] = [];
  for (const [id, info] of Object.entries(roster)) {
    if (info?.isBot) continue;
    const dead =
      view.deadPlayers().has(id) ||
      (id === view.selfId() && view.player()?.dead === true);
    out.push({ id, alive: !dead });
  }
  // The machine playing is always part of the team, even before the lobby
  // has said so.
  if (!out.some((p) => p.id === view.selfId())) {
    out.push({ id: view.selfId(), alive: view.player()?.dead !== true });
  }
  return out;
}

/**
 * How many investigators were still standing, the AI ones included.
 *
 * The survival bonus is about the team that came out of the building, so the
 * AI investigators count towards it even though they take no money.
 */
export function survivorsCount(view: JudgementView): number {
  const roster = view.session()?.match.players ?? {};
  let alive = 0;
  for (const id of Object.keys(roster)) {
    const dead =
      view.deadPlayers().has(id) ||
      (id === view.selfId() && view.player()?.dead === true);
    if (!dead) alive++;
  }
  return alive;
}
