/**
 * Transport selection and construction for a room.
 *
 * The host hands in the player's name and colour and the room's relay query
 * by view on each call, so this module owns the relay-first / Trystero-fallback
 * choice and needs nothing back from main.ts. Session construction, callback
 * composition, listeners and voice wiring stay in main beside the orchestration.
 */

import type { Transport } from '../net/protocol';
import { WsTransport } from '../net/ws-transport';
import { t } from './text';

/** The host state and page query the transport factory reads. */
export interface StartSessionView {
  name(): string;
  color(): string;
  /** The ?relay=<ws-url> value, or null to use direct WebRTC through Trystero. */
  relay(): string | null;
}

/**
 * Transport factory.
 *
 * Default is Trystero: direct WebRTC, no server to run. Passing ?relay=<ws-url> switches
 * to the relay in server/index.mjs, which is what CI uses so the multiplayer test does
 * not depend on public signalling relays being reachable.
 */
export async function makeTransport(
  view: StartSessionView,
  code: string,
  host: boolean,
): Promise<Transport> {
  const relay = view.relay();
  if (relay) {
    const ws = new WsTransport({
      url: relay,
      room: code,
      name: view.name(),
      color: view.color(),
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
  const trystero = await import('../net/trystero-transport').catch(() => {
    throw new Error(t('menu.join.error.unreachable'));
  });
  return trystero.TrysteroTransport.create({
    baseRoomId: code.split('~')[0],
    joinRoomId: code,
    host,
    maxUsers: 4,
  });
}
