/**
 * Evidence signal generation.
 *
 * The controller keeps one map of `evidence id -> strength in [0,1]`, refreshed
 * every frame. The equipment system samples that map to decide what a tool
 * reads out: 0 means "no reading possible", 1 means "right on top of it".
 *
 * Two rules from the live game are honoured here:
 *  - The first three entries of a ghost's evidence list identify it. Everything
 *    after that is an optional "tell" that may still produce a reading but never
 *    narrows the search on its own.
 *  - "emf" is the field strength the EMF needle reads and "emf5" is the journal
 *    evidence id for a level 5 reading. Both are published so the equipment
 *    module and the journal agree on the same field.
 *  - A ghost that touches an investigator leaves a level 5 reading for a
 *    moment: the needle jumps to 5 and falls back to the field afterwards.
 */

import { clamp } from '../../core/math';
import type { EvidenceId, PlayerState, Vec3 } from '../../core/types';
import type { GhostDef } from '../data/schema';
import type { LevelData } from '../level/types';
import { ruleFor } from './rules.js';
import { dist2D, dist3D, nearestLight, nearestProp, roomAt } from './util.js';

/**
 * The number of leading evidence entries that uniquely identify a ghost.
 * Mirrors src/game/deduction.ts so both modules stay in step.
 */
export const IDENTIFYING_EVIDENCE_COUNT = 3;

/** The evidence that uniquely identifies a ghost. */
export function identifyingEvidence(ghost: GhostDef): EvidenceId[] {
  return ghost.evidence.slice(0, IDENTIFYING_EVIDENCE_COUNT);
}

/** Every evidence id the ghost AI publishes a signal for. */
export const EVIDENCE_SIGNAL_IDS: readonly string[] = [
  'emf',
  'emf5',
  'spiritbox',
  'uv',
  'dots',
  'writing',
  'freezing',
  'fingerprints',
  'footprints',
  'ball',
  'candle',
  'salt',
  'doll',
  'light',
  'smudge',
];

/** How far away each signal fades out completely, in metres. */
const RANGES = {
  emf: 14,
  spiritbox: 6,
  uv: 3.2,
  dots: 5,
  writing: 4,
  freezing: 9,
  fingerprints: 3.2,
  footprints: 3.2,
  ball: 5,
  candle: 5,
  salt: 6,
  doll: 5,
  light: 5,
  smudge: 4,
} as const;

/** Prop kinds the ghost looks for when a signal is tied to an object. */
const BALL_KINDS = ['ball', 'ghost_orb', 'orb'];
const DOLL_KINDS = ['doll', 'voodoo', 'voodoo_doll'];

/** Live state of the evidence model. */
export interface EvidenceRuntime {
  /** Live signal strengths, one entry per published evidence id. */
  readonly signals: Map<string, number>;
  /** Transient boosts (a flicker, a doll grab) that fade over a couple of seconds. */
  pulses: Map<string, number>;
  /**
   * True when this runtime shares another runtime's pulse map (the
   * per-player evidence runtimes share the ghost's): the owner decays the
   * pulses once, sharers only read them.
   */
  sharedPulses?: boolean;
  /** EMF needle level, 0..5. */
  emfLevel: number;
  /** True while the spirit box is close enough to answer. */
  spiritboxActive: boolean;
  /** True when the ghost answers the spirit box with a player voice. */
  mimicsVoice: boolean;
  /**
   * How long the prints on the doors are gone for, in seconds.
   *
   * The Obake wipes the prints that are already there when it touches
   * something, and this is the clock on that wipe.
   */
  fingerprintErase: number;
}

/** Creates the runtime with every signal present and zeroed. */
export function createEvidenceRuntime(): EvidenceRuntime {
  const signals = new Map<string, number>();
  for (const id of EVIDENCE_SIGNAL_IDS) signals.set(id, 0);
  return {
    signals,
    pulses: new Map<string, number>(),
    emfLevel: 0,
    spiritboxActive: false,
    mimicsVoice: false,
    fingerprintErase: 0,
  };
}

/** True when the ghost's evidence list contains the id (identifying or tell). */
export function hasEvidence(def: GhostDef, id: string): boolean {
  for (const e of def.evidence) {
    if (e === id) return true;
  }
  return false;
}

/** Maps a signal strength onto the EMF needle's 1..5 read-out. */
function emfLevelOf(strength: number): number {
  if (strength <= 0.001) return 0;
  if (strength > 0.82) return 5;
  if (strength > 0.6) return 4;
  if (strength > 0.38) return 3;
  if (strength > 0.18) return 2;
  return 1;
}

/**
 * Refreshes every signal for this frame.
 *
 * `playerPos` is the closest living player: signals that describe what a tool
 * reads out are measured from the player holding the tool.
 */
export function updateEvidence(
  rt: EvidenceRuntime,
  def: GhostDef,
  ghostPos: Vec3,
  playerPos: Vec3 | null,
  level: LevelData,
  dt: number,
  players: readonly PlayerState[] = [],
  saltPiles: readonly { pos: Vec3; radius: number }[] = [],
): void {
  const signals = rt.signals;
  const dist = playerPos ? dist3D(ghostPos, playerPos) : Infinity;

  // Decay the transient boosts first. A runtime sharing another's pulse
  // map skips this: the owner decays once per frame for all of them.
  if (!rt.sharedPulses) {
    for (const [id, left] of rt.pulses) {
      const next = left - dt;
      if (next <= 0) rt.pulses.delete(id);
      else rt.pulses.set(id, next);
    }
  }

  const prox = (range: number): number =>
    playerPos ? clamp(1 - dist / range, 0, 1) : 0;

  // EMF: every ghost leaves a field. The needle reads 1..5 from the strength.
  // A ghost that does not have EMF evidence can never push the needle to 5.
  const emfCap = hasEvidence(def, 'emf5') ? 1 : 0.6;
  const field = Math.min(prox(RANGES.emf), emfCap);
  // The spike: a ghost that touches an investigator leaves a level 5 reading
  // for a moment, and the needle shows it while it lasts. It is a pulse, so
  // it fades on its own and the field takes over again.
  //
  // Only a ghost whose own evidence includes EMF 5 can leave one. A ghost
  // that cannot leave EMF 5 must never show one, or the board rules out the
  // ghost that is really in the building.
  const spike = hasEvidence(def, 'emf5') && (rt.pulses.get('emf') ?? 0) > 0 ? 1 : 0;
  const emf = Math.max(field, spike);
  signals.set('emf', emf);
  // The journal evidence for a level 5 reading belongs to the ghosts that can
  // leave one. The field is published for every ghost, the reading is not: a
  // ghost that cannot leave EMF 5 must never show one, or a tool that reports
  // it rules that ghost out of the board.
  signals.set('emf5', hasEvidence(def, 'emf5') ? emf : 0);
  rt.emfLevel = emfLevelOf(emf);

  // Spirit box: only close by, and only when the ghost allows it.
  rt.mimicsVoice = def.abilities.mimicsVoice === true;
  rt.spiritboxActive =
    hasEvidence(def, 'spiritbox') &&
    def.abilities.hideFromSpiritBox !== true &&
    playerPos !== null &&
    dist < RANGES.spiritbox;
  signals.set('spiritbox', rt.spiritboxActive ? prox(RANGES.spiritbox) : 0);

  // Ultraviolet: the ghost reacts to UV light, but only from very close.
  signals.set('uv', hasEvidence(def, 'uv') ? prox(RANGES.uv) : 0);

  // D.O.T.S.: the silhouette only registers when the ghost is close. The
  // Goryo only shows itself when nobody is in its room.
  let dots = hasEvidence(def, 'dots') ? prox(RANGES.dots) : 0;
  if (dots > 0 && ruleFor(def.id).dotsOnlyWhenRoomEmpty === true) {
    const room = roomAt(level, ghostPos);
    if (room !== null) {
      for (const p of players) {
        if (p.dead) continue;
        const other = roomAt(level, p.pos);
        if (other !== null && other.id === room.id) {
          dots = 0;
          break;
        }
      }
    }
  }
  signals.set('dots', dots);

  // Ghost writing: the page fills when the ghost is next to the book.
  signals.set('writing', hasEvidence(def, 'writing') ? prox(RANGES.writing) : 0);

  // Freezing: the thermometer drops as the ghost approaches.
  signals.set('freezing', hasEvidence(def, 'freezing') ? prox(RANGES.freezing) : 0);

  // Fingerprints: an ability (or an explicit tell) plus close range.
  // A ghost leaves prints only when its evidence says so.
  //
  // It used to be an ability of its own, and any ghost with ultraviolet in
  // its evidence left prints as well. Both of those ghosts then produced a
  // reading that was not in their evidence, the board took that reading as a
  // contradiction, and eleven ghosts ruled themselves out: the player could
  // never name them, and their contracts could never be won by naming them.
  const leavesPrints = hasEvidence(def, 'fingerprints');
  const printRule = ruleFor(def.id).fingerprints;
  if (!leavesPrints) {
    signals.set('fingerprints', 0);
  } else if (printRule !== undefined) {
    // The Obake's prints do not last: they fade twice as fast as anybody
    // else's, and the ones that are already on the doors are wiped whenever
    // it touches something. When it does leave a print, it leaves one of its
    // own: unmistakable, and nothing like the smudge the others leave.
    rt.fingerprintErase = Math.max(0, rt.fingerprintErase - dt);
    let strength = rt.fingerprintErase > 0 ? 0 : prox(printRule.range);
    if (printRule.unique && strength > 0) strength = 1;
    signals.set('fingerprints', strength);
  } else {
    signals.set('fingerprints', prox(RANGES.fingerprints));
  }

  // Footprints: a tell that only shows up in the salt right under the ghost.
  signals.set(
    'footprints',
    hasEvidence(def, 'footprints') ? prox(RANGES.footprints) : 0,
  );

  // Ghost orb: the orb hovers where the ghost drifts.
  if (hasEvidence(def, 'ball')) {
    if (ruleFor(def.id).fakeGhostOrbs === true) {
      // The Mimic always shows ghost orbs, whether there are any or not.
      signals.set('ball', 1);
    } else {
      const ball = nearestProp(level, BALL_KINDS, ghostPos, RANGES.ball);
      const near = ball
        ? clamp(
            1 - dist2D(ghostPos.x, ghostPos.z, ball.pos.x, ball.pos.z) / RANGES.ball,
            0,
            1,
          )
        : 0;
      signals.set('ball', Math.max(near, rt.pulses.get('ball') ?? 0));
    }
  } else {
    signals.set('ball', 0);
  }

  // Flame: the ghost puts a candle out. The signal is the moment it
  // happens: the tell raises it for a couple of seconds and it fades again,
  // so a ghost that merely stands next to a candle never claims to have put
  // it out.
  signals.set(
    'candle',
    hasEvidence(def, 'candle') ? (rt.pulses.get('candle') ?? 0) : 0,
  );

  // Salt: the signal exists only while an unbroken pile the investigators
  // poured lies within range of the ghost. No pile, no signal — a ghost
  // that walks over salt without disturbing it can never leave the
  // evidence behind, and neither can one that never meets a pile at all.
  const pileNear = saltPiles.some(
    (pile) => dist2D(ghostPos.x, ghostPos.z, pile.pos.x, pile.pos.z) <= RANGES.salt,
  );
  const disturbsSalt = hasEvidence(def, 'salt') && ruleFor(def.id).saltImmune !== true;
  signals.set('salt', disturbsSalt && pileNear ? 1 : 0);

  // Voodoo doll: the doll reacts when the ghost grabs it.
  if (hasEvidence(def, 'doll')) {
    const doll = nearestProp(level, DOLL_KINDS, ghostPos, RANGES.doll);
    const near = doll
      ? clamp(
          1 - dist2D(ghostPos.x, ghostPos.z, doll.pos.x, doll.pos.z) / RANGES.doll,
          0,
          1,
        )
      : 0;
    signals.set('doll', Math.max(near, rt.pulses.get('doll') ?? 0));
  } else {
    signals.set('doll', 0);
  }

  // Light flicker: the tell of a ghost that works the fuse box.
  if (hasEvidence(def, 'light')) {
    const light = nearestLight(level, ghostPos, RANGES.light);
    const near = light
      ? clamp(
          1 - dist2D(ghostPos.x, ghostPos.z, light.pos.x, light.pos.z) / RANGES.light,
          0,
          1,
        )
      : 0;
    signals.set('light', Math.max(near, rt.pulses.get('light') ?? 0));
  } else {
    signals.set('light', 0);
  }

  // Smudge burn: the ghost is blinded and sulks for a moment.
  signals.set(
    'smudge',
    hasEvidence(def, 'smudge') ? (rt.pulses.get('smudge') ?? 0) : 0,
  );
}

/**
 * Raises a transient signal (a flicker, a doll grab, a smudge burn, an EMF
 * spike after a ghost touches somebody).
 */
export function pulseEvidence(rt: EvidenceRuntime, id: string, seconds: number): void {
  rt.pulses.set(id, seconds);
}

/**
 * Wipes the prints that are already on the doors, for a while.
 *
 * The Obake does this whenever it touches something: the prints that were
 * there are gone, and for a moment it leaves none at all.
 */
export function eraseFingerprints(rt: EvidenceRuntime, seconds: number): void {
  rt.fingerprintErase = Math.max(rt.fingerprintErase, seconds);
}
