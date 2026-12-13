/**
 * Ghost deduction.
 *
 * Pure functions over the roster and the evidence the team has collected, so the
 * narrowing logic can be unit-tested without loading the game or the data module.
 */

import type { EvidenceId } from '../core/types';
import type { GhostDef } from './data/schema';

/** Every ghost that is still consistent with the evidence found so far. */
export function narrowGhosts(
  roster: readonly GhostDef[],
  found: Iterable<EvidenceId>,
): GhostDef[] {
  const have = new Set(found);
  if (have.size === 0) return roster.slice();
  return roster.filter((g) => g.evidence.every((e) => have.has(e)));
}

/**
 * The single ghost the evidence points at, or null while it is still ambiguous.
 * Also returns null when the evidence is impossible for every ghost.
 */
export function identifyGhost(
  roster: readonly GhostDef[],
  found: Iterable<EvidenceId>,
): GhostDef | null {
  const candidates = narrowGhosts(roster, found);
  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * How close the team is to a conclusion.
 * 1 = exactly one candidate (identified), otherwise the fraction ruled out.
 */
export function deductionProgress(
  roster: readonly GhostDef[],
  found: Iterable<EvidenceId>,
): number {
  if (roster.length === 0) return 0;
  const candidates = narrowGhosts(roster, found).length;
  return candidates === 1 ? 1 : (roster.length - candidates) / roster.length;
}

/** Evidence that would still narrow the search, best first. */
export function usefulEvidence(
  roster: readonly GhostDef[],
  found: Iterable<EvidenceId>,
): EvidenceId[] {
  const have = new Set(found);
  const scores = new Map<EvidenceId, number>();
  for (const ghost of narrowGhosts(roster, have)) {
    for (const e of ghost.evidence) {
      if (have.has(e)) continue;
      scores.set(e, (scores.get(e) ?? 0) + 1);
    }
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([e]) => e);
}
