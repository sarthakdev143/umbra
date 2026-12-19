/**
 * Ghost deduction.
 *
 * Pure functions over the roster and the evidence the team has collected, so the
 * narrowing logic can be unit-tested without loading the game or the data module.
 *
 * THE THREE RULES
 *
 *   1. A lie never rules out the ghost in the building. A reading the tier made
 *      unreliable is shown on the board but left out of every ruling: the
 *      candidates, the progress bar and the hints all ignore it, because all
 *      three read the same set of reliable readings.
 *   2. The board never blocks. When the readings contradict each other the
 *      board keeps the ghosts that fit them best rather than saying that no
 *      ghost is possible.
 *   3. The board never lies. A ghost is named only when it is consistent with
 *      every reliable reading, so the name is always a ghost that could really
 *      be in the building - never one the readings have already ruled out.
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

/**
 * The readings the tier made lie.
 *
 * They are on the board - the investigators saw the tool say it - but they
 * rule nothing out. The board reads them so it can grey them the way the
 * journal does.
 */
export function unreliableEvidence(found: Iterable<DeductionEvidence>): EvidenceId[] {
  const items = [...found];
  // The ruling keeps the reliable entry, so this has to agree with it: a
  // reading is unreliable only when EVERY entry for it is unreliable. When
  // one investigator's reading lied and another's did not, the board counted
  // the good one, and the card has to say the same thing.
  const reliable = new Set(reliableEvidence(items));
  const out: EvidenceId[] = [];
  for (const item of items) {
    if (typeof item === 'string') continue;
    if (!item || typeof item.evidence !== 'string') continue;
    if (reliable.has(item.evidence)) continue;
    if (!out.includes(item.evidence)) out.push(item.evidence);
  }
  return out;
}

/**
 * Every ghost that is consistent with every reliable reading.
 *
 * This is the strict rule: a ghost that does not have one of the readings is
 * ruled out, and a ghost that has all of them is still possible. The list can
 * be empty, and that means the readings contradict each other - not that the
 * contract is lost, because a contradiction is a reading the team should
 * re-check.
 */
export function consistentGhosts(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): DeducibleGhost[] {
  const have = new Set(reliableEvidence(found));
  if (have.size === 0) return roster.slice();
  return roster.filter((ghost) => {
    for (const evidence of have) {
      if (!ghost.evidence.includes(evidence)) return false;
    }
    return true;
  });
}

/**
 * Every ghost that is still consistent with the evidence found so far.
 *
 * When the readings contradict each other - which happens when one of them is
 * a hint rather than a real reading - the board keeps the ghosts that match
 * the most of them, so it never says that no ghost is possible. The board
 * shows this list; the name and the progress bar use the strict rule.
 */
export function narrowGhosts(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): DeducibleGhost[] {
  const consistent = consistentGhosts(roster, found);
  if (consistent.length > 0) return consistent;

  // The readings contradict every ghost. Keep the ones that fit the most.
  const have = new Set(reliableEvidence(found));
  const score = new Map<string, number>();
  let best = -1;
  for (const ghost of roster) {
    let n = 0;
    for (const evidence of have) {
      if (ghost.evidence.includes(evidence)) n += 1;
    }
    score.set(ghost.id, n);
    if (n > best) best = n;
  }
  return roster.filter((ghost) => (score.get(ghost.id) ?? 0) === best);
}

/**
 * The single ghost the evidence points at, or null while it is still ambiguous.
 *
 * The ghost is named only when exactly one ghost is consistent with every
 * reliable reading. A ghost that the readings rule out is never named, even
 * when the contradiction leaves it as the only one the board can show: the
 * board may be confused, but it must not be wrong.
 */
export function identifyGhost(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): DeducibleGhost | null {
  const consistent = consistentGhosts(roster, found);
  return consistent.length === 1 ? consistent[0] : null;
}

/**
 * How close the team is to a conclusion.
 *
 * 1 = the board has named the ghost, otherwise the fraction of the roster the
 * reliable readings have ruled out. The bar and the name come from the same
 * strict rule, so the bar never says "identified" while the board names
 * nothing.
 */
export function deductionProgress(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): number {
  if (roster.length === 0) return 0;
  if (identifyGhost(roster, found) !== null) return 1;
  const candidates = narrowGhosts(roster, found).length;
  if (candidates >= roster.length) return 0;
  return (roster.length - candidates) / roster.length;
}

/**
 * Evidence that would still narrow the search, best first.
 *
 * "Best" is the reading that rules out the most of the ghosts that are still
 * possible. Counting the other way round - a reading many ghosts share -
 * names exactly the readings that rule nobody out, which is why the board used
 * to send the team looking for the one thing that would not help.
 *
 * A reading that no candidate has would rule out the whole roster, so it is
 * never suggested: that is the contradiction, not a way forward.
 */
export function usefulEvidence(
  roster: readonly DeducibleGhost[],
  found: Iterable<DeductionEvidence>,
): EvidenceId[] {
  const have = new Set(reliableEvidence(found));
  const candidates = narrowGhosts(roster, have);
  if (candidates.length === 0) return [];

  // Every reading a candidate could still be ruled out by. The identifying
  // readings come first, because they are the ones that name the ghost.
  const identifying = new Set<EvidenceId>();
  for (const ghost of candidates) {
    for (const id of identifyingEvidence(ghost)) identifying.add(id);
  }

  const score = new Map<EvidenceId, { rules: number; identifying: boolean }>();
  for (const ghost of candidates) {
    for (const id of ghost.evidence) {
      if (have.has(id)) continue;
      const rules = candidates.filter((other) => !other.evidence.includes(id)).length;
      const entry = score.get(id);
      if (entry) {
        entry.rules = Math.max(entry.rules, rules);
        entry.identifying = entry.identifying || identifying.has(id);
        continue;
      }
      score.set(id, { rules, identifying: identifying.has(id) });
    }
  }

  const ranked = [...score.entries()].sort((a, b) => {
    if (b[1].rules !== a[1].rules) return b[1].rules - a[1].rules;
    if (a[1].identifying !== b[1].identifying) return a[1].identifying ? -1 : 1;
    return a[0].localeCompare(b[0]);
  });

  // The readings that actually narrow the field.
  const useful = ranked.filter(([, value]) => value.rules > 0);
  if (useful.length > 0) return useful.map(([id]) => id);

  // Nothing narrows the field: two candidates carry the same readings. The
  // board still says what to look for next, because a reading that is not on
  // either list is the clue that they are not the same ghost after all.
  return ranked.map(([id]) => id);
}
