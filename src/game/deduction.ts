/**
 * Ghost deduction.
 *
 * Pure functions over the roster and the evidence the team has collected, so the
 * narrowing logic can be unit-tested without loading the game or the data module.
 */

import type { EvidenceId } from '../core/types';

/**
 * A reading on the board.
 *
 * The journal entry (src/core/types.ts) satisfies this: it names the
 * evidence and says whether the reading was unreliable.
 */
export interface DeductionEntry {
  evidence: EvidenceId;
  /** True when the tier made the reading lie. */
  unreliable?: boolean;
}

/**
 * What the board can be given: an evidence id, or a whole journal entry.
 *
 * A set of evidence ids still works, so the callers that only have the
 * ids keep working.
 */
export type DeductionEvidence = EvidenceId | DeductionEntry;

/**
 * The minimum a ghost needs to expose to be narrowed by evidence.
 * Keeping this structural decouples the deduction logic from the full roster type.
 */
export interface DeducibleGhost {
  id: string;
  name: string;
  evidence: EvidenceId[];
}

/**
 * The number of leading evidence entries that uniquely identify a ghost.
 *
 * The roster follows the live game's journal order: each ghost lists three identifying
 * evidence types first, followed by optional "tell" evidence that never narrows the
 * search on its own.
 */
export const IDENTIFYING_EVIDENCE_COUNT = 3;

/** The evidence that uniquely identifies a ghost. */
export function identifyingEvidence(ghost: DeducibleGhost): EvidenceId[] {
  return ghost.evidence.slice(0, IDENTIFYING_EVIDENCE_COUNT);
}

/**
 * The readings the board may rule with.
 *
 * A reading the tier made lie is left out. It is still shown on the board,
 * so the investigators can see what the tool said, but it does not rule any
 * ghost out: that is what stops a lie from ruling the ghost that is in the
 * building out of the contract.
 */
export function reliableEvidence(found: Iterable<DeductionEvidence>): EvidenceId[] {
  const out: EvidenceId[] = [];
  for (const item of found) {
    if (typeof item === 'string') {
      if (!out.includes(item)) out.push(item);
      continue;
    }
    if (!item || typeof item.evidence !== 'string') continue;
    if (item.unreliable) continue;
    if (!out.includes(item.evidence)) out.push(item.evidence);
  }
  return out;
}

/** Every ghost that is still consistent with the evidence found so far. */
export function narrowGhosts(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): DeducibleGhost[] {
  const have = new Set(reliableEvidence(found));
  if (have.size === 0) return roster.slice();
  // A ghost stays a candidate while every reading is one of its evidence. A
  // reading the ghost does not have rules it out.
  //
  // The old rule asked for all three readings at once, so any partial set
  // ruled out every ghost and the board said that none of them remained.
  const matched = roster.filter((g) => {
    for (const e of have) {
      if (!g.evidence.includes(e)) return false;
    }
    return true;
  });
  if (matched.length > 0) return matched;
  // The readings contradict every ghost, which happens when one of them is a
  // hint rather than a real reading. The board keeps the ghosts that match
  // the most of them, so it never says that no ghost is possible.
  const score = new Map<string, number>();
  let best = -1;
  for (const g of roster) {
    let n = 0;
    for (const e of have) {
      if (g.evidence.includes(e)) n += 1;
    }
    score.set(g.id, n);
    if (n > best) best = n;
  }
  return roster.filter((g) => (score.get(g.id) ?? 0) === best);
}

/**
 * The single ghost the evidence points at, or null while it is still ambiguous.
 * Also returns null when the evidence is impossible for every ghost, which
 * happens when the readings contradict one another.
 */
export function identifyGhost(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): DeducibleGhost | null {
  // The board has one rule, and the ghost it names is the one it shows: the
  // two used to disagree, and the board could name a ghost it had already
  // ruled out.
  const candidates = narrowGhosts(roster, found);
  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * How close the team is to a conclusion.
 * 1 = exactly one candidate (identified), otherwise the fraction ruled out.
 */
export function deductionProgress(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): number {
  if (roster.length === 0) return 0;
  const candidates = narrowGhosts(roster, found).length;
  return candidates === 1 ? 1 : (roster.length - candidates) / roster.length;
}

/** Evidence that would still narrow the search, best first. */
export function usefulEvidence(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): EvidenceId[] {
  const have = new Set(reliableEvidence(found));
  const scores = new Map<EvidenceId, number>();
  for (const ghost of narrowGhosts(roster, have)) {
    for (const e of identifyingEvidence(ghost)) {
      if (have.has(e)) continue;
      scores.set(e, (scores.get(e) ?? 0) + 1);
    }
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e);
}
