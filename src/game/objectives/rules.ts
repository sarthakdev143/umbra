/**
 * How a contract's objective is finished.
 *
 * The lobby offers the player a choice of objectives, and every one of them
 * has to be a contract that can be won. The rules live in one table, and
 * the kind of objective and the way it is finished cannot drift apart: an
 * objective with no rule behind it is one the player can never complete.
 *
 * Two objectives used to be on offer at every tier with no rule at all:
 * 'hunt', whose label promised the ghost's spirit at the van and which was
 * actually finished by taking a photograph, and 'escape', which put nothing
 * in the building and could not be finished in any way. A player who picked
 * one of them was in a contract that could never be won, and the game said
 * nothing about it.
 *
 * The rules live here, and not in the application, so that they can be
 * measured: `tools/inspect-objectives.ts` plays every objective the lobby
 * offers through them.
 */

import type { ObjectiveKind } from '../match.js';

/** How the objective of a contract is met. */
export type ObjectiveRule = 'board' | 'photograph' | 'smudge' | 'carry';

/**
 * The rule behind every objective the lobby can offer.
 *
 * The type is the point: an objective kind that is added without a rule
 * here does not compile, so the lobby can never offer a contract that
 * cannot be won.
 */
export const OBJECTIVE_RULES: Record<ObjectiveKind, ObjectiveRule> = {
  identify: 'board',
  photo: 'photograph',
  smudge: 'smudge',
  bone: 'carry',
  urn: 'carry',
  relic: 'carry',
};

/** What the game knows about a contract's objective at this moment. */
export interface ObjectiveProgress {
  /** The kind of objective this contract has. */
  kind: ObjectiveKind;
  /** True when this machine is carrying the objective item. */
  carrying: boolean;
  /** True when the carried item is inside the van. */
  delivered: boolean;
  /** True when the ghost was photographed. */
  photographed: boolean;
  /** True when the ghost was driven out with a smudge. */
  smudged: boolean;
}

/**
 * Whether the objective has been met by the world.
 *
 * The evidence board is not the world: a contract is won when the team
 * submits the ghost from the board, and that path belongs to the board.
 * Every other objective is finished here.
 */
export function objectiveComplete(progress: ObjectiveProgress): boolean {
  const rule = OBJECTIVE_RULES[progress.kind];
  switch (rule) {
    case 'board':
      return false;
    case 'photograph':
      return progress.photographed;
    case 'smudge':
      return progress.smudged;
    case 'carry':
      return progress.carrying && progress.delivered;
    default: {
      // A rule that is not handled cannot happen: the table above is the
      // whole vocabulary, and the compiler says so here.
      const never: never = rule;
      return never;
    }
  }
}
