/**
 * Room presence and entry: opening or joining a room, wiring the transport's
 * peer-join / self-change / peer-leave / pose-value listeners, registering the
 * host's own roster entry, and sending the opening hello.
 *
 * The host hands in a view of the state each read or write touches (the live
 * session and avatars, this machine's id and identity, the lobby sink, and the
 * callbacks into the takeover, avatar, crucifix and transport seams) so this
 * module owns the registration and roster order and needs nothing back from
 * main.ts. The session itself stays in main beside the orchestration.
 */

import type { Phase, PlayerInfo } from '../core/types';
import { makeRoomCode, type Transport } from '../net/protocol';
import type { RemoteAvatar } from './player/avatar';
import { POSE_KEY } from './pose-publish';
import { t } from './text';

/** The session slice presence reads and publishes through. */
export interface PresenceSession {
  readonly match: { readonly players: Record<string, PlayerInfo> };
  publishState(): void;
}

/** The lobby and busy/error sink presence writes. */
export interface PresenceUi {
  setBusy(busy: boolean): void;
  toast(text: string): void;
  setLobbyError(text: string): void;
  setJoinError(message: string): void;
}

/** The host state and callbacks presence reads or calls. */
export interface PresenceView {
  /** The room session, when open. */
  session(): PresenceSession | null | undefined;
  /** This machine's own player id. */
  selfId(): string;
  /** Replace this machine's own player id after a self-change. */
  setSelfId(id: string): void;
  /** The local investigator's name and colour for hello and the host roster. */
  identity(): { name: string; color: string };
  /** The current game phase: a host leaving mid-contract is told apart from the lobby. */
  phase(): Phase;
  /** The transport currently registered (its isHost decides a takeover). */
  transport(): { readonly isHost: boolean } | null | undefined;
  /** The remote avatars by player id. */
  avatars(): Map<string, RemoteAvatar>;
  /** The lobby screen, when the interface is built. */
  ui(): PresenceUi | null | undefined;
  /** Redraw the lobby after roster changes. */
  refreshLobby(): void;
  /** Take the room over when the host leaves mid-contract. */
  takeOver(id: string): void;
  /** Drop the investigator's raised crucifix when they leave. */
  dropRemoteCrucifix(id: string): void;
  /** Create or fetch the avatar for a remote investigator. */
  ensureAvatar(id: string): void;
  /** Open a new room's transport as host. */
  openRoom(base: string): Promise<Transport>;
  /** Open an existing room's transport as joiner. */
  joinTransport(code: string): Promise<Transport>;
  /** Adopt an opened transport as the host's, then start its session. */
  attach(transport: Transport): void;
}

/** Open a room as host or solo, surfacing failures on the menu. */
export async function createRoom(view: PresenceView, solo: boolean): Promise<void> {
  const base = makeRoomCode();
  view.ui()?.setBusy(true);
  try {
    const transport = await view.openRoom(base);
    view.attach(transport);
    view.ui()?.setBusy(false);
    view.ui()?.toast(solo ? t('toast.soloStarted') : t('toast.roomCreated'));
  } catch (err) {
    console.error('[main] create room failed', err);
    view.ui()?.setBusy(false);
    view.ui()?.toast(t('toast.couldNotCreateRoom'));
  }
}

/** Join an existing room, surfacing failures on the menu. */
export async function joinRoom(view: PresenceView, code: string): Promise<void> {
  try {
    const transport = await view.joinTransport(code);
    view.attach(transport);
    view.ui()?.setBusy(false);
  } catch (err) {
    console.error('[main] join failed', err);
    const message =
      err instanceof Error && err.message
        ? err.message
        : t('menu.join.error.unreachable');
    view.ui()?.setJoinError(message);
    view.ui()?.setBusy(false);
    view.ui()?.toast(t('toast.couldNotJoinRoom'));
  }
}

/** Wire presence listeners, register the host, and greet the room. */
export function registerPresence(transport: Transport, view: PresenceView): void {
  transport.on('peer-join', ({ id }) => {
    transport.send(id, { t: 'hello', ...view.identity() });
    if (view.session() && transport.isHost) {
      view.session()!.match.players[id] = {
        id,
        name: t('common.player.defaultName'),
        color: '#8fa3b8',
        isHost: false,
        isBot: false,
        ready: false,
      };
      view.session()!.publishState();
    }
  });
  transport.on('self-change', ({ id }) => {
    // The relay can count this machine as gone and give it a new id. The
    // wallet, the journal and the split are all keyed by that id, so the
    // game has to know the new one.
    view.setSelfId(id);
  });
  transport.on('peer-leave', ({ id }) => {
    view.avatars().get(id)?.dispose();
    view.avatars().delete(id);
    // The investigator is gone, and so is the crucifix they were holding.
    view.dropRemoteCrucifix(id);

    // The host owns the simulation. When the host leaves, the room's next
    // peer takes the room over and the contract carries on: the ghost, the
    // journal and the objective all move to the new host. The contract used
    // to end there, which is a fine thing for a game and a poor thing for a
    // night four people were in the middle of.
    const wasHost = view.session()?.match.players[id]?.isHost;
    if (wasHost && view.phase() === 'in_game') {
      if (view.transport()?.isHost) view.takeOver(id);
      else view.ui()?.toast(t('toast.hostLeft'));
    } else if (wasHost) {
      // The host left before the night began. Nobody is left who can start
      // the contract as the room was set up, and the player has to be told:
      // the room used to sit there with no way to begin and no reason why.
      // The next peer takes the room over, so the host-left line is also the
      // hand-over told in the lobby.
      view.ui()?.setLobbyError(t('toast.hostLeft'));
    }
    // Drop the investigator from the roster so the lobby stays accurate.
    const session = view.session();
    if (session && session.match.players[id]) {
      delete session.match.players[id];
      session.publishState();
    }
    view.refreshLobby();
  });
  transport.onUserValue(POSE_KEY, (id) => {
    if (id === view.selfId()) return;
    view.ensureAvatar(id);
  });

  // The host is an investigator too: register it in the room straight away.
  if (transport.isHost && view.session()) {
    const { name, color } = view.identity();
    const selfId = view.selfId();
    view.session()!.match.players[selfId] = {
      id: selfId,
      name: name || t('common.player.defaultName'),
      color,
      isHost: true,
      isBot: false,
      ready: true,
    };
    view.session()!.publishState();
  }

  transport.send('all', { t: 'hello', ...view.identity() });
  view.refreshLobby();
}
