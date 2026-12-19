/**
 * Difficulty tiers.
 *
 * The four tiers are data plus one lookup. Every rule that reacts to the chosen
 * difficulty reads the profile, so the lobby dropdown, the ghost brain and the
 * economy all agree on what "Insane" means.
 *
 * The shape follows the real game:
 *  - Easy is forgiving: the ghost is timid, hunts rarely and evidence is honest.
 *  - Medium is the intended experience and is the reference for every constant.
 *  - Insane hunts constantly and quickly, evidence lies and gear breaks faster.
 *  - Challenge sits above Insane and adds permadeath (see ./challenge.ts).
 *
 * A multiplier is only worth having when the layer that owns the behaviour
 * reads it, so the resolvers at the bottom of this file are the one place each
 * multiplier turns into a number: the ghost brain, the evidence and the
 * equipment all go through them instead of re-deriving the formula.
 *
 * THE AUDIT
 * tierAudit() is the table's own conscience. It answers one question - can
 * this tier lie? - by checking the flags against each other, the numbers
 * against the tier below, and the description against the payout. A tier that
 * cannot be audited is a tier the lobby cannot trust, so the inspector runs
 * the audit over all four tiers.
 *
 * THE WIRING
 * Every field below is read by a named consumer, and those consumers are
 * declared in ./wiring.ts, so the claim "something reads this" is checked
 * against the source instead of believed.
 *
 * Pure data and one pure lookup: no state, no randomness, no side effects, so
 * the whole table can be asserted in a unit test.
 */

import type { Difficulty } from '../../core/types.js';
import { TOOL_DEFS } from '../data/equipment.js';
import { CHALLENGE_FORBIDDEN_TOOLS, CHALLENGE_RULES } from './challenge.js';
import { tierProfileOf } from './tier.js';
import type { TierProfile } from './tier.js';
import { t } from '../text/index.js';

export interface DifficultyProfile {
  /** The tier this profile describes. */
  difficulty: Difficulty;
  /**
   * Multiplier applied to the ghost's own aggression (GhostDef.aggression).
   * The ghost brain should read `def.aggression * profile.aggression`.
   */
  aggression: number;
  /**
   * Multiplier applied to the ghost's roaming and hunt speed.
   * The brain should read `def.speed * profile.ghostSpeed` for roaming and
   * `CONFIG.ghost.huntSpeed * profile.ghostSpeed` for the hunt.
   */
  ghostSpeed: number;
  /** How often the ghost is allowed to start a hunt, 0..1. */
  huntFrequency: number;
  /**
   * How far above the ghost's own threshold a hunt may trigger, 0..1.
   * The effective threshold is `def.huntSanityThreshold + profile.huntThresholdBonus`,
   * so a bigger bonus lets the ghost hunt while the team is still sane.
   */
  huntThresholdBonus: number;
  /**
   * Multiplier on how often the ghost throws objects and flickers lights.
   * The brain should divide its event interval by this number.
   */
  eventFrequency: number;
  /** Multiplier on how quickly sanity drains near the ghost. */
  sanityDrain: number;
  /** Probability a reading misleads, 0..1 (the real game's harder tiers lie sometimes). */
  evidenceMislead: number;
  /** How quickly consumables are used up, 1 = normal. */
  itemDecay: number;
  /**
   * Multiplier on the money earned. The payout helper reads this field, so the
   * tier the lobby shows and the tier the contract pays for are the same one.
   */
  reward: number;
  /** True when a dead player stays dead for the rest of the contract. */
  permadeath: boolean;
  /** True when the team starts with every tool unlocked. */
  fullLoadout: boolean;
  /**
   * The tools the team starts the contract with. Empty means "the kit the team
   * already owns": only a tier that hands out the whole roster fills this.
   */
  startLoadout: readonly string[];
  /** True when the ghost never stops hunting. */
  permanentHunt: boolean;
  /** True when sanity cannot be restored by medication. */
  noMedication: boolean;
  /** Label shown in the lobby. */
  label: string;
  description: string;
}

/**
 * The kit Challenge hands out: the whole roster, minus the sanity pills.
 *
 * Challenge forbids medication, so the team starts with every tool it needs
 * and no way to undo a bad sanity run.
 */
export const CHALLENGE_KIT: readonly string[] = CHALLENGE_RULES.loadout.filter(
  (id) => !CHALLENGE_FORBIDDEN_TOOLS.includes(id),
);

/**
 * True when the kit hands out every tool the shop sells, apart from the ones
 * the rules take away.
 */
export function coversRoster(
  kit: readonly string[],
  forbidden: readonly string[] = [],
): boolean {
  return TOOL_DEFS.every(
    (tool) => forbidden.includes(tool.id) || kit.includes(tool.id),
  );
}

/**
 * The four tiers, ordered from gentlest to harshest.
 *
 * The reward multipliers match CONFIG.economy.difficultyMultiplier and the
 * multipliers used by payout() in src/game/match.ts, and the payout helper
 * reads them from here, so the lobby, the payout and this table cannot drift
 * apart.
 */
export const DIFFICULTY_PROFILES: Record<Difficulty, DifficultyProfile> = {
  easy: {
    difficulty: 'easy',
    aggression: 0.7,
    ghostSpeed: 0.85,
    huntFrequency: 0.35,
    huntThresholdBonus: 0,
    eventFrequency: 0.6,
    sanityDrain: 0.7,
    evidenceMislead: 0,
    itemDecay: 0.75,
    reward: 0.7,
    permadeath: false,
    fullLoadout: false,
    startLoadout: [],
    permanentHunt: false,
    noMedication: false,
    label: t('tier.easy.label'),
    description:
      'The ghost hunts rarely and moves 15% slower, the evidence never lies and the consumables last a third longer than they should. Contracts pay 0.7x the base award.',
  },
  medium: {
    difficulty: 'medium',
    aggression: 1,
    ghostSpeed: 1,
    huntFrequency: 0.6,
    huntThresholdBonus: 0.05,
    eventFrequency: 1,
    sanityDrain: 1,
    evidenceMislead: 0.05,
    itemDecay: 1,
    reward: 1,
    permadeath: false,
    fullLoadout: false,
    startLoadout: [],
    permanentHunt: false,
    noMedication: false,
    label: t('tier.medium.label'),
    description:
      'The intended night. It comes on its patience, and sooner once the team breaks - one reading in twenty lies and the gear lasts exactly as long as it should. Contracts pay 1x the base award.',
  },
  insane: {
    difficulty: 'insane',
    aggression: 1.35,
    ghostSpeed: 1.15,
    huntFrequency: 0.85,
    huntThresholdBonus: 0.1,
    eventFrequency: 1.4,
    sanityDrain: 1.35,
    evidenceMislead: 0.2,
    itemDecay: 1.4,
    reward: 1.6,
    permadeath: false,
    fullLoadout: false,
    startLoadout: [],
    permanentHunt: false,
    noMedication: false,
    label: t('tier.insane.label'),
    description:
      "The ghost comes often and moves 15% faster, sooner still once the team's nerve breaks, one reading in five lies and the consumables burn through 40% faster. Contracts pay 1.6x the base award.",
  },
  challenge: {
    difficulty: 'challenge',
    aggression: 1.7,
    ghostSpeed: 1.3,
    huntFrequency: 1,
    huntThresholdBonus: 0.15,
    eventFrequency: 1.8,
    sanityDrain: 1.7,
    evidenceMislead: 0.3,
    itemDecay: 1.8,
    reward: 2.1,
    // The challenge rules are the source for these: the tier table and
    // ./challenge.ts must not be able to disagree about Challenge.
    permadeath: CHALLENGE_RULES.permadeath,
    // The kit is the whole roster minus the medicine, so "the whole loadout"
    // is not a second claim that can disagree with it: the flag is computed
    // from the very list the game hands out.
    fullLoadout: coversRoster(CHALLENGE_KIT, CHALLENGE_FORBIDDEN_TOOLS),
    startLoadout: CHALLENGE_KIT,
    permanentHunt: CHALLENGE_RULES.permanentHunt,
    noMedication: CHALLENGE_RULES.noMedication,
    label: t('tier.challenge.label'),
    description:
      'One death ends your night, the medicine does nothing and the ghost hunts again moments after the last hunt ends, whatever holds the team together - sooner than its own threshold would allow. You start with the whole kit, the ghost is 30% faster and angrier, three readings in ten lie and the consumables burn through almost twice as fast. Contracts pay 2.1x the base award, and each survivor takes half the base award again.',
  },
};

/**
 * The tiers, from gentlest to harshest.
 *
 * The order is a rule of its own: nothing in the game is ever easier than
 * the tier below it, and the audit below checks that.
 */
export const DIFFICULTY_ORDER: readonly Difficulty[] = [
  'easy',
  'medium',
  'insane',
  'challenge',
];

/**
 * The profile of one tier. Always defined: every Difficulty has an entry.
 */
export function getDifficultyProfile(difficulty: Difficulty): DifficultyProfile {
  return DIFFICULTY_PROFILES[difficulty];
}

/**
 * The kit a tier hands out.
 *
 * One place answers it, so the wallet, the shop and the loadout cannot be
 * told different kits: the tier table is the source of truth, and everyone
 * who needs the kit - the wallet above all - asks this.
 */
export function startLoadoutFor(difficulty: Difficulty): readonly string[] {
  return getDifficultyProfile(difficulty).startLoadout;
}

/**
 * Every tool any tier hands out.
 *
 * A tool a tier gives the team belongs to the team even when the shop does
 * not stock it, so the saved wallet keeps it: the kit cannot be lost on the
 * way back in.
 */
export function tierTools(): readonly string[] {
  const out = new Set<string>();
  for (const difficulty of DIFFICULTY_ORDER) {
    for (const id of startLoadoutFor(difficulty)) out.add(id);
  }
  return [...out];
}

/**
 * Every way this tier can lie, as a list of sentences.
 *
 * Empty means the tier is honest. The audit checks that the flags agree with
 * each other (a tier that forbids the medicine does not hand out a pill, a
 * tier whose ghost never rests comes as often as it can), that the numbers
 * only ever get harder, that Challenge is the only tier without a safety net,
 * and that the description says what the tier pays.
 *
 * The inspector runs this over all four tiers, so a table that starts lying
 * fails the build instead of quietly shipping.
 */
export function tierAudit(difficulty: Difficulty): string[] {
  const profile = DIFFICULTY_PROFILES[difficulty];
  const lies: string[] = [];
  const order = DIFFICULTY_ORDER.indexOf(difficulty);
  const below = order > 0 ? DIFFICULTY_PROFILES[DIFFICULTY_ORDER[order - 1]] : null;

  if (!profile.label.trim()) lies.push('the tier has no name');
  if (!profile.description.trim()) lies.push('the tier has no description');
  if (!profile.description.includes(rewardFactorText(profile.reward))) {
    lies.push(
      'the description does not say what the tier pays (' +
        rewardFactorText(profile.reward) +
        ')',
    );
  }

  // The kit and the flag that summarises it cannot disagree.
  const forbidden = profile.noMedication ? CHALLENGE_FORBIDDEN_TOOLS : [];
  if (profile.fullLoadout !== coversRoster(profile.startLoadout, forbidden)) {
    lies.push('the full loadout flag does not match the kit that is handed out');
  }
  if (profile.noMedication && profile.startLoadout.includes('pills')) {
    lies.push('the tier forbids the medicine but hands the team a pill');
  }

  // A ghost that never rests has to come as often as it is allowed to.
  if (profile.permanentHunt && profile.huntFrequency < 1) {
    lies.push('the ghost never rests but is not allowed to come back');
  }

  // Challenge is the only tier without a safety net.
  if (difficulty !== 'challenge') {
    if (profile.permadeath) lies.push('permadeath outside Challenge');
    if (profile.permanentHunt) lies.push('a permanent hunt outside Challenge');
    if (profile.noMedication) lies.push('no medicine outside Challenge');
    if (profile.fullLoadout) lies.push('a free loadout outside Challenge');
  }

  // Nothing is ever easier than the tier below it.
  if (below) {
    const harder = [
      'aggression',
      'ghostSpeed',
      'huntFrequency',
      'huntThresholdBonus',
      'eventFrequency',
      'sanityDrain',
      'itemDecay',
      'evidenceMislead',
    ] as const;
    for (const field of harder) {
      if (profile[field] < below[field]) {
        lies.push(field + ' is easier than the tier below it');
      }
    }
    if (profile.reward <= below.reward) {
      lies.push('the tier pays no more than the tier below it');
    }
  }

  // The numbers have to be numbers a tier can actually use.
  for (const field of [
    'aggression',
    'ghostSpeed',
    'huntFrequency',
    'eventFrequency',
    'sanityDrain',
    'itemDecay',
    'reward',
  ] as const) {
    if (!Number.isFinite(profile[field]) || profile[field] <= 0) {
      lies.push(field + ' is not a usable number');
    }
  }
  // A hunt threshold bonus of zero is a real answer: it means the ghost
  // hunts at its own threshold and no earlier.
  if (!Number.isFinite(profile.huntThresholdBonus) || profile.huntThresholdBonus < 0) {
    lies.push('huntThresholdBonus is not a usable number');
  }
  if (profile.evidenceMislead < 0 || profile.evidenceMislead >= 1) {
    lies.push('the chance of a lie is outside 0..1');
  }

  return lies;
}

/**
 * How a tier's payout reads in a sentence, e.g. '2.1x'.
 *
 * The description has to carry it, so the lobby can never promise a payout
 * the rules do not pay.
 */
function rewardFactorText(reward: number): string {
  return reward + 'x';
}

/**
 * The tier's lobby text: the name and the line under it.
 *
 * The lobby used to carry its own hardcoded list of tier names, so this table
 * and the menu could say different things. The parent rebuilds the dropdown
 * from tierOptions() and writes the description into the note under it.
 */
export function tierLobbyText(difficulty: Difficulty): {
  label: string;
  description: string;
} {
  const profile = getDifficultyProfile(difficulty);
  return { label: profile.label, description: profile.description };
}

/**
 * Every tier, in order, with its lobby text.
 */
export function tierOptions(): readonly {
  value: Difficulty;
  label: string;
  description: string;
}[] {
  return DIFFICULTY_ORDER.map((difficulty) => ({
    value: difficulty,
    ...tierLobbyText(difficulty),
  }));
}

/**
 * The tier profile: the handful of numbers a difficulty tier changes in the
 * rules, and nothing else.
 *
 * The tiers themselves live in ./difficulty.ts, which also owns the resolvers
 * that turn a multiplier into a number. This is the small contract that the
 * ghost and the equipment share, so neither of them has to know about the
 * lobby and neither of them has to import the whole tier table.
 *
 * It imports nothing, so every layer may depend on it without creating a
 * cycle.
 */

/**
 * The tier profile of one tier.
 *
 * This is the small contract the ghost layer and the equipment layer share:
 * neither of them has to know about the lobby or about the whole profile,
 * only about the handful of numbers a tier changes. The numbers come from
 * the table above, so the tier the lobby shows and the tier the game plays
 * by cannot drift apart.
 */
export function tierFor(difficulty: Difficulty): TierProfile {
  return tierProfileOf(getDifficultyProfile(difficulty));
}

/**
 * The seconds between two ambient ghost events - a thrown object, a flickering
 * light - on this tier. The tier's event rate shortens the interval, so 1.8
 * means the ghost works the world over 1.8 times as often.
 *
 * The floor is the same one the ghost brain uses, so the number this resolves
 * and the number the game plays with are the same number.
 */
export function ghostEventInterval(tier: TierProfile, baseSeconds: number): number {
  return baseSeconds / Math.max(0.1, tier.eventFrequency);
}

/**
 * The points per second the ghost bleeds the investigators' nerve on this
 * tier. The tier's drain rate scales the ghost's own rate.
 */
export function sanityDrainRate(tier: TierProfile, baseRate: number): number {
  return baseRate * tier.sanityDrain;
}

/**
 * True when a reading lies on this tier.
 *
 * The roll comes from the caller's own random source: the rules layer holds no
 * randomness, so a tier can be asserted in a unit test.
 */
export function readingMisleads(tier: TierProfile, roll: number): boolean {
  return roll < tier.evidenceMislead;
}

/**
 * How long a consumable lasts on this tier, in seconds. The tier's decay rate
 * shortens the burn, so 1.8 means a candle burns 1/1.8 as long.
 */
export function consumableLifetime(tier: TierProfile, seconds: number): number {
  return seconds / Math.max(0.05, tier.itemDecay);
}
