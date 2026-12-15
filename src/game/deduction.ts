/**
 * Ghost deduction.
 *
 * Pure functions over the roster and the evidence the team has collected, so the
 * narrowing logic can be unit-tested without loading the game or the data module.
 */

import type { EvidenceId } from '../core/types';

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

/** Every ghost that is still consistent with the evidence found so far. */
export function narrowGhosts(
  roster: readonly DeducibleGhost[],
  found: Iterable<EvidenceId>,
): DeducibleGhost[] {
  const have = new Set(found);
  if (have.size === 0) return roster.slice();
  // A ghost stays a candidate while every reading is one of its evidence. A
  // reading the ghost does not have rules it out.
  //
  // The old rule asked for all three readings at once, so any partial set
  // ruled out every ghost and the board said that none of them remained.
  return roster.filter((g) => {
    for (const e of have) {
      if (!g.evidence.includes(e)) return false;
    }
    return true;
  });
}

/**
 * The single ghost the evidence points at, or null while it is still ambiguous.
 * Also returns null when the evidence is impossible for every ghost, which
 * happens when the readings contradict one another.
 */
export function identifyGhost(
  roster: readonly DeducibleGhost[],
  found: Iterable<EvidenceId>,
): DeducibleGhost | null {
  const have = new Set(found);
  // The ghost is named when all three of its identifying readings have been
  // made. The readings can be more than three: the tells narrow the field
  // without naming it.
  const candidates = roster.filter((g) =>
    identifyingEvidence(g).every((e) => have.has(e)),
  );
  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * How close the team is to a conclusion.
 * 1 = exactly one candidate (identified), otherwise the fraction ruled out.
 */
export function deductionProgress(
  roster: readonly DeducibleGhost[],
  found: Iterable<EvidenceId>,
): number {
  if (roster.length === 0) return 0;
  const candidates = narrowGhosts(roster, found).length;
  return candidates === 1 ? 1 : (roster.length - candidates) / roster.length;
}

/** Evidence that would still narrow the search, best first. */
export function usefulEvidence(
  roster: readonly DeducibleGhost[],
  found: Iterable<EvidenceId>,
): EvidenceId[] {
  const have = new Set(found);
  const scores = new Map<EvidenceId, number>();
  for (const ghost of narrowGhosts(roster, have)) {
    for (const e of identifyingEvidence(ghost)) {
      if (have.has(e)) continue;
      scores.set(e, (scores.get(e) ?? 0) + 1);
    }
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e);
}
