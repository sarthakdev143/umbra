/**
 * Session connection wiring, moved out of main.ts.
 *
 * The host hands in its state, session and UI sinks by view on each call, so
 * this module owns the reconnect listener and the voice channel wiring and
 * needs nothing back from main.ts. Session construction, callback composition
 * and presence stay in main beside the orchestration.
 */

import type { Phase } from '../core/types';
import type { Transport } from '../net/protocol';
import { t } from './text';

/** The slice of the voice controller the room wiring subscribes to. */
export interface SessionVoice {
  enable(): Promise<void>;
  onStatus(cb: (state: string, detail?: string) => void): () => void;
  onPeerLinkFailed?(
    cb: (peerId: string, reason: 'connection-failed' | 'offer-unanswered') => void,
  ): () => void;
}

/** The host state and sinks the session connection wiring reads or calls. */
export interface StartSessionCoreView {
  phase(): Phase;
  session(): { reconnect(): Promise<void> } | null | undefined;
  ui():
    { setLobbyError(text: string): void; toast(text: string): void } | null | undefined;
  voiceFactory():
    { createVoiceController(transport: Transport): SessionVoice } | null | undefined;
  voice(): SessionVoice | null | undefined;
  setVoice(voice: SessionVoice | null): void;
  playerName(peerId: string): string | undefined;
}

/**
 * Wire a transport's status into reconnect and the room's voice channel into
 * the UI. The status listener attaches first, then the voice controller is
 * created, subscribed and enabled.
 */
export function startSessionCore(
  transport: Transport,
  view: StartSessionCoreView,
): void {
  // A connection that dies has to say so.
  //
  // The player used to be left in a room that was never going to happen, with
  // nothing to say and nothing to do about it.
  transport.on('status', (s) => {
    if (s.state !== 'failed' && s.state !== 'closed') return;
    // A contract that is still running is worth a warning. Leaving a
    // contract on purpose is not a disconnection.
    if (view.phase() !== 'in_game' && view.phase() !== 'lobby') return;
    // The room can be had again. The machine comes back under the same
    // player id and the room tells it where the contract is, so a dropped
    // connection does not end the night. The warning is for the case where
    // the room cannot be had again.
    void view
      .session()
      ?.reconnect()
      .catch((err: unknown) => {
        console.warn('[main] could not rejoin the room', err);
        view.ui()?.setLobbyError(t('lobby.error.connectionLost'));
        view.ui()?.toast(t('toast.connectionLost'));
      });
  });
  // The voice channel follows the room, so joining the room joins the channel.
  const factory = view.voiceFactory();
  const voice = factory ? factory.createVoiceController(transport) : null;
  view.setVoice(voice);
  if (voice) {
    voice.onStatus((state) => {
      if (state === 'live') view.ui()?.toast(t('toast.microphoneLive'));
      else if (state === 'denied') view.ui()?.toast(t('toast.microphoneBlocked'));
    });
    // A peer's voice link died. The net layer already guarantees this
    // fires once per episode, so no debounce lives here.
    voice.onPeerLinkFailed?.((peerId, reason) => {
      const name = view.playerName(peerId) ?? t('toast.voiceReason.teammate');
      const why = t(
        reason === 'offer-unanswered'
          ? 'toast.voiceReason.offerUnanswered'
          : 'toast.voiceReason.connectionFailed',
      );
      view.ui()?.toast(t('toast.voiceLinkFailed', { name, reason: why }));
    });
    void voice.enable().catch(() => undefined);
  }
}
