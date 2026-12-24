/**
 * Session construction, moved out of main.ts.
 *
 * The host hands in its state, the session views and the callbacks it owns by
 * view on each call, so this module owns the GameSession construction, the
 * callback order and the seed option and needs nothing back from main.ts.
 * Listener wiring (startSessionCore) and presence registration stay in main
 * beside the orchestration.
 *
 * Order matters: host callbacks, the published-state handler, event callbacks
 * and act callbacks are spread in that order, and the seed is read last.
 */

import type { Transport } from '../net/protocol';
import { sessionSeed } from './host-helpers';
import {
  sessionActsCallbacks,
  type SessionActsCallbacks,
  type SessionActsView,
} from './session-acts';
import {
  sessionEventsCallbacks,
  type SessionEventsCallbacks,
  type SessionEventsView,
} from './session-events';
import {
  sessionHostCallbacks,
  type SessionHostCallbacks,
  type SessionHostView,
} from './session-host';
import { GameSession } from './session';
import { applySessionState, type SessionStateView } from './start-session-wiring';

/** The host state, views and callbacks session construction reads or calls. */
export interface StartSessionBuildView {
  /** The host state the host callbacks read and write (G satisfies this). */
  host: SessionHostView;
  /** The main-owned callbacks the host callbacks invoke. */
  hostCallbacks: SessionHostCallbacks;
  /** The host view the published room state is applied through. */
  state: SessionStateView;
  /** The host state the event callbacks read and write. */
  events: SessionEventsView;
  /** The main-owned callbacks the event callbacks invoke. */
  eventsCallbacks: SessionEventsCallbacks;
  /** The host state the act authority reads and writes. */
  acts: SessionActsView;
  /** The main-owned callbacks the act authority invokes. */
  actsCallbacks: SessionActsCallbacks;
  /** The page query the seed is read from. */
  search(): string;
}

/**
 * Build the game session for a transport: the four callback sets in their
 * fixed order and the night's seed from the page query.
 */
export function buildSession(
  transport: Transport,
  view: StartSessionBuildView,
): GameSession {
  return new GameSession(
    transport,
    {
      ...sessionHostCallbacks(view.host, view.hostCallbacks),
      onState: (state) => applySessionState(view.state, state),
      ...sessionEventsCallbacks(view.events, view.eventsCallbacks),
      ...sessionActsCallbacks(view.acts, view.actsCallbacks),
    },
    {
      // The host names the night; a caller can fix it for deterministic tests
      // and capture with ?seed=N. The seed is published in the state, so the
      // same night is the same building on every machine.
      seed: sessionSeed(view.search()),
    },
  );
}
