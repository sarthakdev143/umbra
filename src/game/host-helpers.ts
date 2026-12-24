/**
 * Small host-side adapters moved out of main.ts.
 *
 * The night's local sound queue, the boot sleep, the ?seed query and the
 * two-argument finish-match binding live here behind explicit values, so each
 * keeps its behaviour and can be driven without the app entry.
 */

import {
  finishMatch as runFinishMatch,
  type FinishMatchCallbacks,
  type FinishMatchView,
} from './finish-match';

/** The local sound queue cueSound appends to. */
export interface CueSoundHost {
  readonly localSounds: { kind: string }[];
}

/**
 * Queue a sound the investigator hears where they are standing.
 *
 * The sounds of a night are not all made by the player: the van door, the
 * radio in the truck and the bell over the school are things that happen to
 * them. The director plays one queued moment per frame.
 */
export function cueSound(host: CueSoundHost, kind: string): void {
  host.localSounds.push({ kind });
}

/** Wait ms milliseconds before continuing. */
export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * The night a caller wants to play from the page query, or nothing for a
 * fresh random one.
 *
 * The host's seed makes every contract a different building and every CI run
 * a different night. A caller that needs a deterministic night for tests or
 * capture passes `?seed=N`; the seed is then the same on every machine and
 * the same every run, which is what makes a red or green verdict mean
 * something.
 */
export function sessionSeed(search: string): number | undefined {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null || raw === undefined) return undefined;
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0 && n <= 0x7fffffff) return n;
  console.warn('[main] ?seed ignored: expected a positive integer, got', raw);
  return undefined;
}

/**
 * Bind the host state and callbacks to the two-argument finishMatch the call
 * sites and session callback slots expect.
 */
export function createFinishMatch(
  view: FinishMatchView,
  callbacks: FinishMatchCallbacks,
): (outcome: 'win' | 'loss' | 'abort', reason: string) => Promise<void> {
  return (outcome, reason) => runFinishMatch(view, callbacks, outcome, reason);
}
