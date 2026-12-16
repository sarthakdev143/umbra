/**
 * The game session: owns the transport, the match state, and the host authority.
 *
 * Transport-agnostic by design. The host runs the ghost simulation and the world event
 * stream and publishes snapshots at 15 Hz; clients publish their input at 30 Hz and
 * render interpolated snapshots. Both the P2P and the relay transport behave identically
 * because the authority lives above the transport, not inside it.
 */

import type {
  EvidenceId,
  GhostSnapshot,
  JournalEntry,
  PlayerId,
  PlayerInfo,
  PlayerState,
  ToolId,
  WorldEvent,
} from '../core/types';
import { CONFIG } from '../core/config';
import { Rng } from '../core/rng';
import type { ActKind, NetMessage, Transport } from '../net/protocol';
import { Journal, emptyMatch, type MatchState, type Objective } from './match';

export interface SessionCallbacks {
  onState?: (state: MatchState) => void;
  onSnapshot?: (
    players: PlayerState[],
    ghost: GhostSnapshot | null,
    events: WorldEvent[],
  ) => void;
  onJournal?: (entries: JournalEntry[]) => void;
  /** The contract's payout, published by the host. */
  onPayout?: (payout: {
    total: number;
    shares: Record<string, number>;
    contractId: string;
    breakdown?: {
      base: number;
      difficulty: number;
      objective: number;
      ghost: number;
      survival: number;
    };
  }) => void;
  onChat?: (id: PlayerId, text: string) => void;
  onEvidence?: (entry: JournalEntry) => void;
  /** An event raised on this machine, so the host hears its own world too. */
  onEvent?: (event: WorldEvent) => void;
  /**
   * A player action the host has to apply, e.g. a smudge that has to blind the
   * ghost. The ghost lives on the host, so the act has to travel there.
   */
  onAct?: (from: PlayerId, kind: string, payload: unknown) => void;
  onPlayersChanged?: (players: Record<string, PlayerInfo>) => void;
}

const STATE_KEY = 'match';
const SNAPSHOT_KEY = 'snapshot';

export class GameSession {
  readonly transport: Transport;
  readonly match: MatchState = emptyMatch();
  readonly journal = new Journal();
  readonly rng: Rng;

  private cb: SessionCallbacks;
  private tick = 0;
  private snapAccum = 0;
  /** Seconds since the state was last published. */
  private stateAccum = 0;
  private inputAccum = 0;
  private pendingEvents: WorldEvent[] = [];
  private unsubs: Array<() => void> = [];

  constructor(transport: Transport, cb: SessionCallbacks = {}) {
    this.transport = transport;
    this.cb = cb;
    this.rng = new Rng(Date.now() & 0xffffffff);
    this.match.seed = this.rng.int(1, 0x7fffffff);
    this.wire();
  }

  private wire(): void {
    // A machine that has just joined asks the room what it is. Nothing ever
    // asked, so a client only learned the room by waiting for the host to
    // publish something, and the lobby stayed empty until it did.
    this.transport.requestAuthoritative();
    this.unsubs.push(
      this.transport.on('message', ({ from, msg }) => {
        void this.onMessage(from, msg);
      }),
    );
    this.unsubs.push(
      this.transport.onAuthoritative(STATE_KEY, (value) => {
        if (!value || typeof value !== 'object') return;
        Object.assign(this.match, value as MatchState);
        this.cb.onState?.(this.match);
        this.cb.onPlayersChanged?.(this.match.players);
      }),
    );
    this.unsubs.push(
      this.transport.onAuthoritative(SNAPSHOT_KEY, (value) => {
        if (!value || typeof value !== 'object') return;
        const snap = value as {
          players: PlayerState[];
          ghost: GhostSnapshot | null;
          events: WorldEvent[];
        };
        this.cb.onSnapshot?.(snap.players, snap.ghost, snap.events ?? []);
      }),
    );
    this.unsubs.push(
      this.transport.on('peer-join', () => {
        if (this.transport.isHost) this.publishState();
      }),
    );
  }

  /** Host: push the authoritative match state to everyone. */
  publishState(): void {
    if (!this.transport.isHost) return;
    this.transport.setAuthoritative(STATE_KEY, {
      phase: this.match.phase,
      seed: this.match.seed,
      mapId: this.match.mapId,
      difficulty: this.match.difficulty,
      players: this.match.players,
      objective: this.match.objective,
      journal: this.journal.list(),
      ghostId: this.match.ghostId,
      money: this.match.money,
      startedAt: this.match.startedAt,
      endedAt: this.match.endedAt,
      outcome: this.match.outcome,
      resultReason: this.match.resultReason,
      payout: this.match.payout,
    });
  }

  /** Host: publish one snapshot frame. */
  publishSnapshot(players: PlayerState[], ghost: GhostSnapshot | null): void {
    if (!this.transport.isHost) return;
    this.transport.setAuthoritative(SNAPSHOT_KEY, {
      tick: this.tick,
      players,
      ghost,
      events: this.pendingEvents,
    });
    this.pendingEvents.length = 0;
  }

  /** Queue a world event for the next snapshot (host only). */
  emit(event: WorldEvent): void {
    if (this.pendingEvents.length < 64) this.pendingEvents.push(event);
    this.cb.onEvent?.(event);
  }

  /** Broadcast a chat line. */
  chat(text: string, localId: PlayerId): void {
    this.transport.send('all', { t: 'chat', id: localId, text });
    this.cb.onChat?.(localId, text);
  }

  /**
   * Send a player action.
   *
   * The act travels to the host, which owns the ghost. The sender hears it
   * here as well, because the relay does not send a message back to the
   * machine that sent it: without this echo the investigator who submitted
   * the ghost waited for a contract that had already been won on the other
   * machine, and in a game of one the act went nowhere at all.
   */
  act(kind: ActKind, payload: unknown): void {
    this.transport.send('all', { t: 'act', kind, payload });
    this.cb.onAct?.(this.transport.selfId, kind, payload);
  }

  /**
   * Host: record evidence in the shared journal.
   *
   * A reading the tier made unreliable is marked as it is recorded, so the
   * board shows it and the deduction leaves it out: a reading that lies can
   * never rule the ghost that is in the building out of the contract.
   */
  recordEvidence(
    id: EvidenceId,
    tool: ToolId,
    value: number | string,
    playerId: PlayerId,
    unreliable?: boolean,
  ): void {
    const entry: JournalEntry = {
      evidence: id,
      tool,
      value,
      tick: this.tick,
      playerId,
      unreliable,
    };
    if (!this.journal.add(entry)) return;
    this.match.journal = this.journal.list();
    // The journal is published before the evidence callback, so a win check
    // triggered by this reading sees the evidence that caused it.
    this.cb.onJournal?.(this.match.journal);
    this.cb.onEvidence?.(entry);
    this.publishState();
  }

  setObjective(objective: Objective | null): void {
    this.match.objective = objective;
    this.publishState();
  }

  private async onMessage(from: string, msg: NetMessage): Promise<void> {
    switch (msg.t) {
      case 'hello': {
        if (this.transport.isHost) {
          this.match.players[from] = {
            id: from,
            name: msg.name,
            color: msg.color,
            isHost: false,
            isBot: false,
            ready: false,
          };
          this.cb.onPlayersChanged?.(this.match.players);
          this.publishState();
        }
        break;
      }
      case 'payout': {
        this.cb.onPayout?.(msg.payout);
        break;
      }
      case 'chat': {
        this.cb.onChat?.(msg.id, msg.text);
        break;
      }
      case 'evidence': {
        // Everyone records it: the sender records its own reading, and every peer
        // that receives the broadcast records it too.
        this.recordEvidence(msg.id, msg.tool, msg.value, from, msg.unreliable);
        break;
      }
      case 'act': {
        this.onAct(from, msg.kind, msg.payload);
        break;
      }
      case 'input': {
        this.onRemoteInput(from, msg);
        break;
      }
      default:
        break;
    }
  }

  /** Remote player input — stored for the next snapshot. */
  remoteInputs = new Map<PlayerId, NetMessage & { t: 'input' }>();

  private onRemoteInput(from: string, msg: NetMessage & { t: 'input' }): void {
    this.remoteInputs.set(from, msg);
  }

  /** Host: dispatch a player action. */
  private onAct(from: string, kind: string, payload: unknown): void {
    this.cb.onAct?.(from, kind, payload);
  }

  /** Host tick bookkeeping. */
  advance(dt: number): void {
    this.tick++;
    // The state goes out on a timer as well as on every change.
    //
    // It used to be published only when something changed, so a peer that
    // joined after the last change never heard who was in the room: the
    // lobby stayed empty and the player list was a row of nothing. A late
    // joiner has to be able to ask.
    this.stateAccum += dt;
    if (this.stateAccum >= 0.5) {
      this.stateAccum = 0;
      if (this.transport.isHost) this.publishState();
    }
    this.snapAccum += dt;
    const snapPeriod = 1 / CONFIG.net.snapshotHz;
    while (this.snapAccum >= snapPeriod) {
      this.snapAccum -= snapPeriod;
    }
    this.inputAccum += dt;
    if (this.inputAccum >= 1 / CONFIG.net.inputHz) this.inputAccum = 0;
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
  }
}
