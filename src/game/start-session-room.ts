/**
 * The room-session orchestration tail, moved out of main.ts.
 *
 * The host hands in the core, build and presence views, the tier and the
 * session sink by view on each call, so this module owns the order a room's
 * session is started in and needs nothing back from main.ts. The view
 * literals stay in main beside the host state they read.
 *
 * Order matters: connection wiring attaches first, the session is built and
 * adopted, the room's tier is named before anyone reads the published state,
 * and presence registers last so the room learns about this machine only
 * after its session can answer.
 */

import type { Difficulty } from '../core/types';
import type { Transport } from '../net/protocol';
import { registerPresence, type PresenceView } from './presence';
import type { GameSession } from './session';
import { buildSession, type StartSessionBuildView } from './start-session-build';
import { startSessionCore, type StartSessionCoreView } from './start-session-core';

/** The host state and views starting a room's session reads or calls. */
export interface StartSessionRoomView {
  /** The connection wiring view, attached first. */
  core: StartSessionCoreView;
  /** The session construction view. */
  build: StartSessionBuildView;
  /** The presence view, registered last. */
  presence: PresenceView;
  /** The tier the room plays by. */
  difficulty(): Difficulty;
  /** Adopt the built session as the host's. */
  setSession(session: GameSession): void;
}

/** Wire a transport's session, name its tier and register room presence. */
export function startRoomSession(
  transport: Transport,
  view: StartSessionRoomView,
): void {
  startSessionCore(transport, view.core);
  const session = buildSession(transport, view.build);
  view.setSession(session);

  // The tier is the room's: the owner picks it in the lobby and every machine
  // plays by it, so the state the room publishes has to name it. The owner
  // names it before anybody reads the state, or a client reads the default
  // and plays the wrong rules.
  session.setDifficulty(view.difficulty());

  registerPresence(transport, view.presence);
}
