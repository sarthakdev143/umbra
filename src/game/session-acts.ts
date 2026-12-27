/**
 * The host's act authority: validate the acts a machine sends over the room
 * and apply the ones the host owns (the objective and permadeath endings, the
 * identify submission, salt scatter, remote crucifix, smudge and salt).
 *
 * The host hands in its state grouped by owner (session, player, equipment,
 * objectives, ghost, world, ui) and the main-owned callbacks by view on each
 * call, so this module owns the guard order and needs nothing back from
 * main.ts. The guard order is the security boundary: host-only branches,
 * sender proximity, finite-number checks and the radius/seconds ceilings all
 * stay exactly in front of the state they change.
 */

import type { Phase, Vec3, WorldEvent } from '../core/types';
import type { ObjectiveKind } from './match';
import type { SessionCallbacks } from './session';
import { t } from './text';

/** The host state the act authority reads and writes, grouped by owner. */
export interface SessionActsView {
  /** The room and the match the act belongs to. */
  session: {
    transport: { readonly isHost?: boolean } | null | undefined;
    phase: Phase;
    remotePoses(): Readonly<
      Record<
        string,
        {
          readonly x: number;
          readonly y: number;
          readonly z: number;
          readonly dead?: boolean;
          readonly age: number;
        }
      >
    >;
    emit(event: WorldEvent): void;
    ghostId: string | null | undefined;
    match?: { ghostVotes?: Record<string, string> } | null;
    publishState(): void;
  };
  /** The local investigator and the host's known deaths. */
  player: {
    selfId: string;
    position: Vec3 | undefined;
    dead: boolean | undefined;
    deadPlayers: Set<string>;
  };
  /** The equipment and the salt and crucifix registries the acts change. */
  equipment: {
    system: { readonly scatterSaltAt?: (pos: Vec3) => void } | null | undefined;
    remoteSalt: { pos: Vec3; radius: number }[];
    remoteCrucifix: { pos: Vec3; radius: number; by: string }[];
  };
  /** The objective's kind, actor facts and host-known outcome facts. */
  objectives: {
    objectiveKind: ObjectiveKind;
    carrierId: string | null;
    photographedBy: Set<string>;
    smudgedBy: Set<string>;
    destroyed(): boolean;
  };
  /** The ghost the host simulates and the roster that names it. */
  ghost: {
    state: { readonly pos: Vec3 } | null | undefined;
    controller: unknown;
    factory:
      | {
          applySmudge?: (controller: unknown, pos: Vec3, seconds?: number) => void;
        }
      | null
      | undefined;
    roster: readonly { readonly id: string; readonly name: string }[];
  };
  /** Where the van is parked, for delivery corroboration. */
  world: {
    vanSpawn: Vec3 | undefined;
  };
  /** The HUD. */
  ui: { toast(text: string): void } | null | undefined;
}

/** The host callbacks the act authority invokes; supplied by main. */
export interface SessionActsCallbacks {
  /** End the contract with the host-owned outcome. */
  finishMatch(outcome: 'win' | 'loss' | 'abort', reason: string): Promise<void>;
  /** The line on the results screen for the objective that was completed. */
  objectiveWonText(): string;
  /** Take an investigator's raised crucifix off the host's list. */
  dropRemoteCrucifix(playerId: string): void;
  /** The tier the contract is being played on. */
  currentTier(): { readonly itemDecay?: number } | undefined;
}

/**
 * Wire the host's act authority into the session.
 *
 * Order stays: objective and permadeath endings and identify first, each with
 * its own host/in-game guard, then salt scatter (on the host only from the
 * host machine itself, finite position, before the shared host gate), then
 * the shared host gate and self-sender skip, then crucifix, smudge and salt
 * with sender proximity and their ceilings.
 */
export function sessionActsCallbacks(
  view: SessionActsView,
  callbacks: SessionActsCallbacks,
): Pick<SessionCallbacks, 'onAct'> {
  return {
    onAct: (from, kind, payload) => {
      // Host-side validation for network acts: numbers must be finite, and a
      // position must be where the host already believes the sender stands
      // (their published pose), within what they could have moved since.
      const finiteVec = (p: unknown): p is Vec3 => {
        if (!p || typeof p !== 'object') return false;
        const v = p as Vec3;
        return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
      };
      const senderPose = (id: string): { pos: Vec3; slack: number } | null => {
        if (id === view.player.selfId) {
          const here = view.player.position;
          return here ? { pos: here, slack: 0 } : null;
        }
        const pose = view.session.remotePoses()[id];
        if (!pose) return null;
        // Slack, sourced: top speed is the sprint speed 4.6 m/s
        // (CONFIG.player.sprintSpeed, src/core/config.ts:19) times the pose
        // age plus one second of transit, plus a 2 m placement margin
        // (tools are used at the sender feet; poses sample at 30 Hz).
        return { pos: pose, slack: 4.6 * (pose.age / 1000 + 1) + 2 };
      };
      const nearSender = (id: string, pos: Vec3): boolean => {
        const known = senderPose(id);
        // No pose yet is not proof of cheating: the host simply has not
        // heard from this machine since it joined (poses sample at 30 Hz,
        // but a runner at a frame a second may not have delivered one when
        // the first act arrives). Accept the act's own position; the
        // distance check below still applies once a pose is known.
        if (!known) return true;
        return (
          Math.hypot(pos.x - known.pos.x, pos.y - known.pos.y, pos.z - known.pos.z) <=
          known.slack
        );
      };
      const reject = (what: string): void => {
        console.warn('[host] rejected ' + what + ' act from ' + from);
      };
      const clampNum = (v: number, max: number): number =>
        Math.min(Math.max(v, 0), max);
      if (kind === 'objective') {
        // The investigator who carried the bone out of the building knows the
        // objective is done, but the host owns the outcome and the money, so
        // the news travels there and the host ends the contract.
        const act = payload as { state?: string } | undefined;
        if (!view.session.transport?.isHost) return;
        if (view.session.phase !== 'in_game') return;
        // The identify has its own act: it is won by naming the ghost, and
        // it must not be won by a machine that says so.
        if (view.objectives.objectiveKind === 'identify') return;
        if (act?.state === 'done' || act?.state === 'lost') {
          // Only the carrier may end the night this way. The host objectives
          // system only ever records this machine as carrier (pickup is
          // self-only at the KeyE handler, and no objectivePickup event is
          // consumed here), so a remote carrier is corroborated physically:
          // host-known pose at the delivery point for the carry kinds, or
          // the host-observed completion facts for photo/smudge.
          let corroborated =
            from === view.player.selfId || from === (view.objectives.carrierId ?? null);
          if (!corroborated && act.state === 'done') {
            const pose = senderPose(from);
            const van = view.world.vanSpawn;
            const ghostPos = view.ghost.state?.pos;
            if (
              pose &&
              van &&
              (view.objectives.objectiveKind === 'bone' ||
                view.objectives.objectiveKind === 'urn' ||
                view.objectives.objectiveKind === 'relic' ||
                view.objectives.objectiveKind === 'escape')
            ) {
              // 2.5 m is VAN_RADIUS (src/game/objectives/system.ts:147), the
              // same delivery radius objectiveComplete uses.
              corroborated =
                Math.hypot(pose.pos.x - van.x, pose.pos.z - van.z) <= 2.5 + pose.slack;
            } else if (pose && ghostPos && view.objectives.objectiveKind === 'photo') {
              // 11 m is BASE_RANGE.camera (src/game/equipment/upgrades.ts:154).
              // Set membership is actor-scoped (nearest player to the ghost
              // at the shutter moment, derived in handleWorldEvents); the
              // boolean alone would let anyone claim after any photograph.
              corroborated =
                view.objectives.photographedBy.has(from) ||
                Math.hypot(pose.pos.x - ghostPos.x, pose.pos.z - ghostPos.z) <=
                  11 + pose.slack;
            } else if (pose && ghostPos && view.objectives.objectiveKind === 'smudge') {
              // 6 m is the distance the smudge completion flag already uses
              // in handleWorldEvents above.
              corroborated =
                view.objectives.smudgedBy.has(from) ||
                Math.hypot(
                  pose.pos.x - ghostPos.x,
                  pose.pos.y - ghostPos.y,
                  pose.pos.z - ghostPos.z,
                ) <=
                  6 + pose.slack;
            }
          }
          if (!corroborated && act.state === 'lost') {
            corroborated = view.objectives.destroyed() === true;
          }
          if (!corroborated) {
            reject('objective ' + act.state);
            return;
          }
        } else {
          return;
        }
        if (act?.state === 'done') {
          void callbacks.finishMatch('win', callbacks.objectiveWonText());
        } else if (act?.state === 'lost') {
          void callbacks.finishMatch('loss', t('results.reason.objectiveLost'));
        }
        return;
      }
      if (kind === 'permadeath') {
        // Permadeath: the investigator who was caught is out for the night.
        // The host ends the contract for everyone, so the news travels there
        // rather than one machine declaring the night over on its own.
        if (!view.session.transport?.isHost) return;
        if (view.session.phase !== 'in_game') return;
        // Only a sender the host already believes dead may end the night:
        // a playerDeath the host ghost raised (deadPlayers, onEvent), the
        // published dead pose, or this machine dead.
        const believedDead =
          view.player.deadPlayers.has(from) ||
          view.session.remotePoses()[from]?.dead === true ||
          (from === view.player.selfId && view.player.dead === true);
        if (!believedDead) {
          reject('permadeath');
          return;
        }
        void callbacks.finishMatch('loss', t('results.reason.caughtLast'));
        return;
      }
      if (kind === 'identify') {
        // Somebody submitted the ghost. The ghost lives on the host, so the
        // host ends the contract and publishes the result.
        //
        // The machine that submitted the name hears the act echoed back to
        // itself, and it used to end its own contract when it did: it showed
        // a win that the host had not agreed to, and it paid itself the
        // whole award. The host decides, and everybody reads the outcome off
        // the state it publishes.
        const ghostId = (payload as { ghostId?: string } | undefined)?.ghostId;
        console.info('[umbra] identify act', ghostId, 'phase', view.session.phase);
        if (!view.session.transport?.isHost) return;
        if (typeof ghostId !== 'string') return;
        if (view.session.phase !== 'in_game') return;
        // The ghost in the building is the one that counts: the board can
        // narrow to a ghost that is not in this house, and the results must
        // not say so.
        const real = view.session.ghostId;
        if (real && real !== ghostId) {
          view.ui?.toast(t('toast.notTheGhost'));
          return;
        }
        const name = view.ghost.roster.find((g) => g.id === ghostId)?.name;
        void callbacks.finishMatch(
          'win',
          name
            ? t('results.reason.identified', { name })
            : t('results.reason.identifiedUnknown'),
        );
        return;
      }
      if (kind === 'ghostVote') {
        // The team's vote on the ghost. It is public and counted on the host,
        // and a solo host votes the same way, so this sits before the shared
        // self-sender skip. Only a known ghost on the roster can be voted for.
        const ghostId = (payload as { ghostId?: string } | undefined)?.ghostId;
        const match = view.session.match;
        if (!view.session.transport?.isHost) return;
        if (view.session.phase !== 'in_game') return;
        if (!match) return;
        if (typeof ghostId !== 'string' || ghostId.length === 0) return;
        if (!view.ghost.roster.some((g) => g.id === ghostId)) {
          reject('ghostVote');
          return;
        }
        // One vote per player: the first ballot stands, later ones are ignored.
        const votes = match.ghostVotes;
        if (votes?.[from] !== undefined) return;
        match.ghostVotes = { ...(votes ?? {}), [from]: ghostId };
        view.session.publishState();
        return;
      }
      if (kind === 'saltScatter') {
        // The host says the ghost walked over this pile. The legitimate
        // sender is main's host-side scatterSalt, which broadcasts this act
        // from the host machine itself; a guest copy must not break host
        // salt or mint the disturbed-salt reading. On a non-host this
        // branch is the local visual mirror of the host's saltBreak.
        const act = payload as { pos?: Vec3 } | undefined;
        // Finite only, no pose check: the sender here is the host ghost
        // context reporting a pile it scattered, so the pile position is
        // legitimately far from any player pose.
        if (view.session.transport?.isHost && from !== view.player.selfId) {
          reject('saltScatter');
          return;
        }
        if (!finiteVec(act?.pos)) {
          reject('saltScatter');
          return;
        }
        view.equipment.system?.scatterSaltAt?.(act.pos);
        view.session.emit({ kind: 'saltBreak', pos: act.pos });
        return;
      }
      // The ghost is simulated on the host, so an act by another investigator
      // has to be applied here rather than on the machine that raised it.
      if (!view.session.transport?.isHost) return;
      if (from === view.player.selfId) return;

      if (kind === 'crucifix') {
        const act = payload as
          { pos?: Vec3; radius?: number; down?: boolean } | undefined;
        // The investigator's crucifix burned down near the ghost: the spot it
        // held is not held any more, and a host that goes on protecting it
        // holds the ghost off with a tool that was put away minutes ago.
        if (act?.down) {
          callbacks.dropRemoteCrucifix(from);
          return;
        }
        if (!finiteVec(act?.pos) || !nearSender(from, act.pos)) {
          reject('crucifix');
          return;
        }
        if (act.radius !== undefined && !Number.isFinite(act.radius)) {
          reject('crucifix');
          return;
        }
        // A fresh raise is a fresh crucifix: the old one is gone.
        callbacks.dropRemoteCrucifix(from);
        // Radius ceiling, sourced: base 4 m (CRUCIFIX_BASE_RADIUS,
        // equipment/upgrades.ts:180) plus the full track at level 5:
        // per-level 0.5 m x 4 plus (0.5 + 0.5 finale merged) = 3 m
        // (TRACK_LENGTH 5, economy/upgrades.ts:116; track :191-192;
        // mergeEffects sums same-kind deltas, :245-259). Total 7 m.
        view.equipment.remoteCrucifix.push({
          pos: act.pos,
          radius: act.radius === undefined ? 4 : clampNum(act.radius, 7),
          by: from,
        });
        return;
      }
      if (kind === 'smudge') {
        const act = payload as { pos?: Vec3; seconds?: number } | undefined;
        if (!finiteVec(act?.pos) || !nearSender(from, act.pos)) {
          reject('smudge');
          return;
        }
        if (act.seconds !== undefined && !Number.isFinite(act.seconds)) {
          reject('smudge');
          return;
        }
        // Seconds ceiling, sourced: base 60 s (SMUDGE_BASE_BURN,
        // equipment/upgrades.ts:182) plus the full track at level 5:
        // 12 s x 4 plus (12 + 12 finale merged) = 72 s, i.e. a 132 s stat
        // maximum (economy/upgrades.ts:196-197; mergeEffects sums, :245-259).
        // The wire value is consumableLifetime(stat) = stat / itemDecay
        // (src/game/rules/difficulty.ts:460-461), so the ceiling is
        // tier-aware: 132 / max(0.05, decay) at the host difficulty
        // (via currentTier()). Easy guests (decay 0.75,
        // difficulty.ts:139) legitimately send up to 176 s; with no tier
        // loaded, 176 (132 / 0.75) is the hard ceiling.
        const smudgeMaxSeconds = ((): number => {
          const decay = callbacks.currentTier()?.itemDecay;
          return decay !== undefined && Number.isFinite(decay) && decay > 0
            ? 132 / Math.max(0.05, decay)
            : 176;
        })();
        view.ghost.factory?.applySmudge?.(
          view.ghost.controller,
          act.pos,
          act.seconds === undefined ? 6 : clampNum(act.seconds, smudgeMaxSeconds),
        );
        // Everyone should see the smoke, not only the investigator who lit it.
        view.session.emit({ kind: 'smudge', pos: act.pos, id: from });
      } else if (kind === 'salt') {
        const act = payload as { pos?: Vec3; radius?: number } | undefined;
        if (!finiteVec(act?.pos) || !nearSender(from, act.pos)) {
          reject('salt');
          return;
        }
        if (act.radius !== undefined && !Number.isFinite(act.radius)) {
          reject('salt');
          return;
        }
        // Radius ceiling, sourced: 1.2 m base coverage + 0.8 m/kg
        // (equipment/system.ts:152-155) at the maximum salt amount:
        // 0.5 kg base (equipment/upgrades.ts:174) + 0.15 x 4 + (0.15 +
        // 0.25 finale merged) = 1.5 kg (economy/upgrades.ts:166-167;
        // mergeEffects sums, :245-259), i.e. 1.2 + 1.0 x 0.8 = 2 m.
        view.equipment.remoteSalt.push({
          pos: act.pos,
          radius: act.radius === undefined ? 1.2 : clampNum(act.radius, 2),
        });
      }
    },
  };
}
