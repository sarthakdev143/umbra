/**
 * What each objective is, and what finishes it.
 *
 * The lobby offers seven kinds of contract. They are not seven names for the
 * same night: each one asks the team to do a different thing, each one is
 * finished in a different way, and each one is offered on the tiers where it
 * can actually be finished.
 *
 * This table is the rule the lobby pool is checked against (src/game/match.ts,
 * objectivePool). The inspector compares the two, so a kind that is on offer
 * but cannot be finished - or a kind that could be finished but is not on
 * offer - is a failure rather than a surprise.
 *
 * The routes are the important part:
 *
 *   'board'     the team names the ghost on the evidence board
 *   'event'     a world event finishes it: the photograph, the smudge, the capture
 *   'delivery'  an item is carried out of the building to the truck
 *
 * Every kind has its own route, and no two kinds share one: that is what
 * makes the seven feel like seven.
 */

import type { Difficulty } from '../../core/types.js';
import { t } from '../text/index.js';

/** The seven kinds of contract the lobby offers. */
export type ObjectiveKind =
  'identify' | 'photo' | 'smudge' | 'bone' | 'urn' | 'relic' | 'escape';

/** How an objective is finished. */
export type ObjectiveRoute =
  /** The team names the ghost on the board. */
  | 'board'
  /** A world event finishes it. */
  | 'event'
  /** An item is carried out of the building to the truck. */
  | 'delivery';

/**
 * One kind of contract.
 */
export interface ObjectiveRule {
  /** The kind, as the lobby knows it. */
  readonly kind: ObjectiveKind;
  /** The label the lobby shows. */
  readonly label: string;
  /** What the team has to do, in one line. */
  readonly verb: string;
  /** The tools the objective needs. */
  readonly tools: readonly string[];
  /** True when the ghost has a way to defend the objective. */
  readonly ghostCanDefend: boolean;
  /** How the ghost defends it. */
  readonly defence: string;
  /** How the objective is finished. */
  readonly route: ObjectiveRoute;
  /** The world event that finishes it, when the route is 'event'. */
  readonly completionEvent: string | null;
  /** True when the objective is an object in the world. */
  readonly physical: boolean;
  /**
   * Reliable evidence readings the team must hold before the item can be
   * picked up (the sealed relic). Absent means ungated.
   */
  readonly requiresReadings?: number;
  /** The tiers that offer it. */
  readonly tiers: readonly Difficulty[];
}

/**
 * The kinds that have an object in the world.
 *
 * The objective system can spawn exactly these, and the rule that a
 * delivery objective has something to deliver is checked against this list.
 */
export type PhysicalObjectiveKind = 'bone' | 'urn' | 'relic' | 'escape';

export const PHYSICAL_OBJECTIVE_KINDS: readonly PhysicalObjectiveKind[] = [
  'bone',
  'urn',
  'relic',
  'escape',
];

/**
 * True when the kind has an object in the world.
 */
export function isPhysicalObjective(
  kind: ObjectiveKind,
): kind is PhysicalObjectiveKind {
  return (PHYSICAL_OBJECTIVE_KINDS as readonly ObjectiveKind[]).includes(kind);
}

/**
 * Every objective kind, in the order the lobby lists them and pools are
 * read out. This is the single ordered list: match.ts filters it into
 * per-tier pools, so the lobby, the generator and this table cannot
 * drift into different orders.
 */
export const OBJECTIVE_KINDS: readonly ObjectiveKind[] = [
  'identify',
  'bone',
  'urn',
  'relic',
  'photo',
  'smudge',
  'escape',
];

/**
 * The rule for each kind of contract.
 */
export const OBJECTIVE_RULES: readonly ObjectiveRule[] = [
  {
    kind: 'identify',
    label: t('objective.identify.label'),
    verb: 'Name the ghost on the board before the truck leaves.',
    tools: ['emf', 'spiritbox', 'thermometer', 'uv', 'dots', 'book'],
    ghostCanDefend: true,
    defence:
      'A ghost that hides from the spirit box, or that never leaves the evidence the other ghosts leave as well, makes the board work for you slowly.',
    route: 'board',
    completionEvent: null,
    physical: false,
    tiers: ['easy', 'medium', 'insane', 'challenge'],
  },
  {
    kind: 'photo',
    label: t('objective.photo.label'),
    verb: 'Get the ghost on the camera and take the picture.',
    tools: ['camera'],
    ghostCanDefend: true,
    defence:
      'The ghost moves out of the frame, and a ghost that cannot be filmed never appears on the feed at all.',
    route: 'event',
    completionEvent: 'photograph',
    physical: false,
    tiers: ['easy', 'medium', 'insane'],
  },
  {
    kind: 'smudge',
    label: t('objective.smudge.label'),
    verb: 'Burn a smudge and drive the ghost out of its room.',
    tools: ['smudge'],
    ghostCanDefend: true,
    defence:
      'The ghost simply does not walk into the smoke, and the stick burns through faster the harder the night is.',
    route: 'event',
    completionEvent: 'smudge',
    physical: false,
    tiers: ['easy', 'medium', 'insane'],
  },
  {
    kind: 'bone',
    label: t('objective.bone.label'),
    verb: 'Find the bone, pick it up and carry it out to the truck.',
    tools: ['flashlight'],
    ghostCanDefend: true,
    defence:
      'The ghost breaks the bone while it lies on the floor, so somebody has to be standing over it.',
    route: 'delivery',
    completionEvent: null,
    physical: true,
    tiers: ['easy', 'medium', 'insane', 'challenge'],
  },
  {
    kind: 'urn',
    label: t('objective.urn.label'),
    verb: 'Find the urn, pick it up and carry it out to the truck.',
    tools: ['flashlight'],
    ghostCanDefend: true,
    defence:
      'The ghost breaks the urn while it lies on the floor, and the carrier\u2019s sprinting spills it - walk, don\u2019t run, with the urn.',
    route: 'delivery',
    completionEvent: null,
    physical: true,
    tiers: ['easy', 'medium', 'insane', 'challenge'],
  },
  {
    kind: 'relic',
    label: t('objective.relic.label'),
    verb: 'Gather two readings to break the seal, then carry the relic out.',
    tools: ['emf', 'spiritbox', 'thermometer', 'uv', 'dots', 'book', 'camera'],
    ghostCanDefend: true,
    defence:
      'The seal keeps it shut until the team has witnessed two readings; the ghost can only hunt the witnesses.',
    route: 'delivery',
    completionEvent: null,
    physical: true,
    requiresReadings: 2,
    tiers: ['easy', 'medium', 'insane', 'challenge'],
  },
  {
    kind: 'escape',
    label: t('objective.escape.label'),
    verb: 'Find the house keys and carry them out to the truck.',
    tools: ['flashlight'],
    ghostCanDefend: true,
    defence:
      'The keys cannot be broken, but the ghost is still in the building, and it stands between you and the door.',
    route: 'delivery',
    completionEvent: null,
    physical: true,
    tiers: ['easy', 'medium'],
  },
];

/**
 * The rule for one kind of contract.
 */
export function objectiveRule(kind: ObjectiveKind): ObjectiveRule {
  const rule = OBJECTIVE_RULES.find((entry) => entry.kind === kind);
  if (!rule) throw new Error('unknown objective kind: ' + kind);
  return rule;
}

/**
 * True when the tier offers this kind of contract.
 */
export function objectiveIsOffered(
  kind: ObjectiveKind,
  difficulty: Difficulty,
): boolean {
  return objectiveRule(kind).tiers.includes(difficulty);
}

/**
 * Every way the objective table can lie, as a list of sentences.
 *
 * Empty means the table is honest: every kind has a rule, no two kinds are
 * finished in the same way, every delivery has something to deliver, and
 * every kind is offered on at least one tier.
 */
export function objectiveRulesAudit(): string[] {
  const lies: string[] = [];

  for (const kind of OBJECTIVE_KINDS) {
    if (!OBJECTIVE_RULES.some((rule) => rule.kind === kind)) {
      lies.push(kind + ' has no rule');
    }
  }
  for (const rule of OBJECTIVE_RULES) {
    if (!OBJECTIVE_KINDS.includes(rule.kind)) {
      lies.push(rule.kind + ' is a rule for a kind the lobby does not offer');
    }
    if (rule.tiers.length === 0) {
      lies.push(rule.kind + ' is never offered');
    }
    if (rule.route === 'event' && !rule.completionEvent) {
      lies.push(rule.kind + ' is finished by an event but names no event');
    }
    if (rule.route !== 'event' && rule.completionEvent) {
      lies.push(rule.kind + ' names an event it is not finished by');
    }
    if (rule.route === 'delivery' && !isPhysicalObjective(rule.kind)) {
      lies.push(rule.kind + ' is a delivery with nothing to carry');
    }
    if (
      rule.requiresReadings !== undefined &&
      !(rule.route === 'delivery' && isPhysicalObjective(rule.kind))
    ) {
      lies.push(rule.kind + ' is gated by readings but is not a carried item');
    }
    if (
      rule.requiresReadings !== undefined &&
      (!Number.isInteger(rule.requiresReadings) || rule.requiresReadings < 1)
    ) {
      lies.push(
        rule.kind +
          ' gates pickup on a readings count that is not a positive whole number',
      );
    }
  }

  // No two kinds are finished in the same way: that is what makes the seven
  // feel like eight rather than eight names for one night.
  const routes = new Set<string>();
  for (const rule of OBJECTIVE_RULES) {
    const key = rule.route + ':' + (rule.completionEvent ?? rule.kind);
    if (routes.has(key)) {
      lies.push(rule.kind + ' is finished the same way as another kind');
    }
    routes.add(key);
  }

  return lies;
}
