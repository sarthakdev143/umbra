/**
 * The session event callback: queue the event, show it on this machine, and
 * record the objective and witnessed-tell evidence it completes.
 *
 * The host hands in its state grouped by owner (session, player, world,
 * objectives, evidence, ui) and the main-owned callbacks by view on each call,
 * so this module owns the event order and needs nothing back from main.ts. The
 * act authority handler stays in main beside the orchestration.
 */

import type { GhostSnapshot, Phase, Vec3, WorldEvent } from '../core/types';
import type { NetMessage } from '../net/protocol';
import { spawnEvidenceDecal } from './evidence-decals';
import type { SessionCallbacks } from './session';
import { t } from './text';
import { spawnWitnessProp, type WitnessPropView } from './witness-props';
import { handleWorldEvents, type WorldEventView } from './world-events';

/**
 * The ghost's tells are things the player witnesses rather than reads off a tool.
 * Seeing one of them is the evidence.
 */
const TELL_EVIDENCE: Record<string, string> = {
  ghostBall: 'ball',
  ghostCandle: 'candle',
  ghostDoll: 'doll',
  lightFlicker: 'light',
};

/**
 * The tool that could have made each tell.
 *
 * A tell is something the investigator witnessed rather than a reading off an
 * instrument, so it belongs to the tool that would have shown it: the camera
 * for the ghost orb and the doll, the candle for the flame the ghost put
 * out, the torch for the light that flickered. Crediting every one of them to
 * the D.O.T.S. projector put four different ghosts on the board under a tool
 * that never saw them.
 */
const TELL_TOOL: Record<string, 'camera' | 'candle' | 'flashlight' | 'dots'> = {
  ghostBall: 'camera',
  ghostCandle: 'candle',
  ghostDoll: 'camera',
  lightFlicker: 'flashlight',
};

/** The transport slice the event callback broadcasts on. */
export interface SessionEventsTransport {
  readonly isHost?: boolean;
  send(target: 'all', msg: NetMessage): void;
}

/** A bot as the event callback reads or marks it. */
export interface SessionEventsBot {
  id: string;
  state: {
    dead: boolean;
    pos: Vec3;
  };
}

/** The host state the event callback reads and writes, grouped by owner. */
export interface SessionEventsView {
  /** The room and the match the event belongs to. */
  session: {
    pendingEvents: WorldEvent[];
    transport: SessionEventsTransport | null | undefined;
    profile: { readonly permadeath?: boolean } | null | undefined;
    phase: Phase;
    remotePoses(): Readonly<Record<string, Vec3>>;
    recordEvidence(id: string, tool: string, value: number, playerId: string): void;
  };
  /** The local investigator and the bots. */
  player: {
    selfId: string;
    local: { readonly position: Vec3 } | null | undefined;
    bots: readonly SessionEventsBot[];
    deadPlayers: Set<string>;
  };
  /** The HUD. */
  ui: { toast(text: string): void } | null | undefined;
  /** The objective's completion state and the actors who corroborated it. */
  objectives: {
    photographed: boolean;
    smudged: boolean;
    photographedBy: Set<string>;
    smudgedBy: Set<string>;
  };
  /** The ghost and the roster evidence a witnessed tell can leave. */
  evidence: {
    ghost: { noteFilmed?(): void } | null | undefined;
    ghostState: GhostSnapshot | null | undefined;
    ghostRoster: readonly {
      readonly id: string;
      readonly evidence: readonly string[];
    }[];
  };
  /** The world the event is applied to. */
  world: {
    render: { readonly scene: WorldEventView['scene'] } | null | undefined;
    level: { readonly doors?: WorldEventView['doors'] } | null | undefined;
    liveProps: WorldEventView['liveProps'];
    propFactories: WitnessPropView['factories'];
    spawnEvidenceDecal?: typeof spawnEvidenceDecal | null;
    toggleDoor?: ((door: unknown) => boolean) | null;
    doorAngle?: ((door: unknown) => number) | null;
    equipment: { readonly protectionRadius?: number } | null | undefined;
  };
}

/** The host callbacks the event callback invokes; supplied by main. */
export interface SessionEventsCallbacks {
  /** Route an objectThrow to the thrown-prop system. */
  throwProp(event: WorldEvent): void;
  /** The local investigator was caught. */
  killLocalPlayer(): void;
  /** End the contract with the host-owned outcome. */
  finishMatch(outcome: 'win' | 'loss' | 'abort', reason: string): Promise<void>;
}

/**
 * Wire the world event raised on this machine into the session.
 *
 * The order stays: queue the event for the snapshot, handle the world events
 * (salt, throw, door, sealed toast), then apply the objective, death and tell
 * rules. A death returns after its own handling; a witnessed tell only leaves
 * evidence the ghost's roster can leave.
 */
export function sessionEventsCallbacks(
  view: SessionEventsView,
  callbacks: SessionEventsCallbacks,
): Pick<SessionCallbacks, 'onEvent'> {
  return {
    onEvent: (event) => {
      if (view.session.pendingEvents.length < 64) {
        view.session.pendingEvents.push(event);
      }
      // The event was raised on this machine, so it is shown here rather than
      // waiting for the snapshot to come back around.
      handleWorldEvents(
        {
          scene: view.world.render?.scene,
          liveProps: view.world.liveProps,
          doors: view.world.level?.doors,
          selfId: view.player.selfId,
          throwProp: callbacks.throwProp,
          toast: (text) => view.ui?.toast(text),
        },
        [event],
      );
      // Somebody died. This is how the ghost says so.
      //
      // The snapshot carries the dead flag of the player who is reading that
      // same snapshot, so waiting for it meant the investigator never fell
      // over: in a game of one the ghost could take you and nothing at all
      // happened.
      if (event.kind === 'playerDeath') {
        const who = typeof event.id === 'string' ? event.id : null;
        // The host is the only machine that hears every death, and the award
        // is split by who was still standing, so the list lives here.
        if (who) view.player.deadPlayers.add(who);
        if (who === view.player.selfId) {
          callbacks.killLocalPlayer();
          return;
        }
        const bot = view.player.bots.find((b) => b.id === who);
        if (bot) {
          bot.state.dead = true;
          // Permadeath: a bot has no sender path to tell the host - it is
          // host-side already - so the host ends a Challenge night here,
          // through the same finishMatch loss the human permadeath act
          // takes. finishMatch dedupes on phase. On every other tier the
          // bot simply stays dead and the night continues, as before.
          if (
            view.session.transport?.isHost &&
            view.session.profile?.permadeath &&
            view.session.phase === 'in_game'
          ) {
            void callbacks.finishMatch('loss', t('results.reason.caughtLast'));
          }
        }
        return;
      }
      // Some objectives are completed by an act rather than by evidence.
      // Producers stamp the actor on the event (WorldEvent.id: equipment
      // ctx playerId for photograph, the recorded lighter for smudge
      // expiry, the validated sender for a remote smudge act). A stamped
      // id that names a known player corroborates THAT actor directly;
      // the nearest-player derivation below remains only for unstamped
      // legacy emits. The booleans stay for this machine's own
      // objectiveComplete; the sets are what the host trusts from another
      // machine in onAct.
      const stampedActor = (): string | null => {
        const id =
          typeof event.id === 'string' && event.id.length > 0 ? event.id : null;
        if (!id) return null;
        if (id === view.player.selfId || view.player.bots.some((b) => b.id === id)) {
          return id;
        }
        return view.session.remotePoses()[id] ? id : null;
      };
      const nearestActorTo = (target: Vec3, maxDist: number): string | null => {
        let best: string | null = null;
        let bestDist = maxDist;
        const consider = (id: string, pos: Vec3 | undefined): void => {
          if (!pos) return;
          const d = Math.hypot(pos.x - target.x, pos.z - target.z);
          if (d <= bestDist) {
            best = id;
            bestDist = d;
          }
        };
        consider(view.player.selfId, view.player.local?.position);
        for (const bot of view.player.bots) consider(bot.id, bot.state.pos);
        for (const [id, pose] of Object.entries(view.session.remotePoses())) {
          consider(id, pose);
        }
        return best;
      };
      if (event.kind === 'photograph') {
        view.objectives.photographed = true;
        // 11 m is BASE_RANGE.camera (src/game/equipment/upgrades.ts:154),
        // the range the camera fired within (equipment/system.ts:746).
        if (event.pos) {
          const actor = event.id ? stampedActor() : nearestActorTo(event.pos, 11);
          if (actor) view.objectives.photographedBy.add(actor);
        }
        // The ghost was in front of the camera. A ghost that vanishes when
        // it is filmed does so here, on the machine that runs the ghost.
        view.evidence.ghost?.noteFilmed?.();
      } else if (event.kind === 'smudge') {
        const ghost = view.evidence.ghostState?.pos;
        if (
          ghost &&
          event.pos &&
          Math.hypot(ghost.x - event.pos.x, ghost.z - event.pos.z) < 6
        ) {
          view.objectives.smudged = true;
          const actor = event.id ? stampedActor() : nearestActorTo(event.pos, 6);
          if (actor) view.objectives.smudgedBy.add(actor);
        }
      }

      // A raised crucifix only protects the investigator who raised it if the
      // ghost can hear about it, and the ghost lives on the host.
      if (event.kind === 'crucifix' && event.pos && !view.session.transport?.isHost) {
        view.session.transport?.send('all', {
          t: 'act',
          kind: 'crucifix',
          payload: {
            pos: event.pos,
            radius: view.world.equipment?.protectionRadius ?? 4,
          },
        });
      }

      // The objective makes itself known when the investigator is close.
      // The hint is for the investigator who is near it, not for the whole room.
      if (event.kind === 'objectiveHint' && event.pos && view.player.local) {
        const near = Math.hypot(
          event.pos.x - view.player.local.position.x,
          event.pos.z - view.player.local.position.z,
        );
        if (near < 8) view.ui?.toast(t('toast.somethingClose'));
      }

      // A tell the player actually witnessed is evidence.
      const witnessed = TELL_EVIDENCE[event.kind];
      // A ghost leaves only the evidence its own roster gives it. The tell
      // was written for any ghost near a light, so a ghost that cannot leave
      // that reading was ruled out by a reading it never left.
      const tellGhost = (event.data as { ghost?: string } | undefined)?.ghost;
      const canLeave =
        !witnessed ||
        (view.evidence.ghostState?.evidence
          ? view.evidence.ghostState.evidence.includes(witnessed)
          : !tellGhost ||
            view.evidence.ghostRoster.some(
              (g) => g.id === tellGhost && g.evidence.includes(witnessed),
            ));
      if (witnessed && canLeave) {
        spawnWitnessProp(
          {
            scene: view.world.render?.scene,
            factories: view.world.propFactories,
            liveProps: view.world.liveProps,
          },
          event.kind,
          event.pos,
        );
        // The marks the ghost leaves in the world, beside its props.
        if (event.kind === 'ghostEvent') {
          const type = (event.data as { type?: string } | undefined)?.type;
          if (type === 'writing')
            spawnEvidenceDecal(
              { scene: view.world.render?.scene, liveProps: view.world.liveProps },
              'writing',
              event.pos,
            );
        }
        if (event.kind === 'freeze')
          spawnEvidenceDecal(
            { scene: view.world.render?.scene, liveProps: view.world.liveProps },
            'freezing',
            event.pos,
          );
        const pos = event.pos ?? view.evidence.ghostState?.pos;
        const near =
          !pos ||
          !view.player.local ||
          Math.hypot(
            pos.x - view.player.local.position.x,
            pos.z - view.player.local.position.z,
          ) < 7;
        if (near) {
          // The reading has to reach the host, which owns the journal: a
          // broadcast never echoes back to its sender, so the witness records
          // it here as well. Without the broadcast a reading a client
          // witnessed never reached the board and the next state wiped it.
          view.session.transport?.send('all', {
            t: 'evidence',
            id: witnessed,
            tool: TELL_TOOL[event.kind] ?? 'dots',
            value: 1,
          });
          view.session.recordEvidence(
            witnessed,
            TELL_TOOL[event.kind] ?? 'dots',
            1,
            view.player.selfId,
          );
          view.ui?.toast(t('toast.sawIt', { what: witnessed }));
        }
      }
      // A death is applied where the event arrives, not here: the host never
      // receives its own snapshot, and the snapshot's own events never carried
      // a death anyway.
    },
  };
}
