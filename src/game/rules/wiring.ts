/**
 * The contract between the tier table and the rest of the game.
 *
 * A tier field is only worth having if something reads it, so every field of
 * DifficultyProfile is listed here with the place in the game that reads it.
 * The inspector checks each entry against the source: the claim "the ghost
 * brain reads the drain rate" is a line of code that has to exist, not a
 * sentence in a comment.
 *
 * A field that nothing reads yet is listed as 'needs-parent' with the exact
 * call the parent has to make. That is the work queue: a written-down gap is
 * a queue entry, not a surprise.
 */

export type WiringStatus = 'wired' | 'needs-parent';

/** One place a tier field is read. */
export interface WiringHop {
  /** The file, relative to the repository root. */
  readonly file: string;
  /** The expression that reads the field. */
  readonly expression: string;
}

/** How one tier field reaches the game. */
export interface TierWiring {
  /** The tier field. */
  readonly field: string;
  /** What the field does, in one line. */
  readonly effect: string;
  /** Where the field is read. */
  readonly hops: readonly WiringHop[];
  /**
   * 'wired' when the hops exist in the source today.
   * 'needs-parent' when the parent has to make the call listed in 'api'.
   */
  readonly status: WiringStatus;
  /** The call the parent makes, when the field is not wired yet. */
  readonly api?: string;
}

/** Every tier field, and the layer that reads it. */
export const TIER_WIRING: readonly TierWiring[] = [
  {
    field: 'eventFrequency',
    effect: 'The ghost throws and flickers more often on a harder tier.',
    hops: [
      {
        file: 'src/game/ghosts/controller.ts',
        expression: 'this.def.tier?.eventFrequency',
      },
    ],
    status: 'wired',
  },
  {
    field: 'sanityDrain',
    effect: 'The ghost bleeds the investigators nerve faster on a harder tier.',
    hops: [
      { file: 'src/game/ghosts/behaviours.ts', expression: 'def.tier?.sanityDrain' },
    ],
    status: 'wired',
  },
  {
    field: 'evidenceMislead',
    effect: 'A reading lies sometimes on a harder tier.',
    hops: [
      {
        file: 'src/game/rules/difficulty.ts',
        expression: 'tier.evidenceMislead',
      },
      {
        file: 'src/game/equipment/system.ts',
        expression: 'readingMisleads(tier, ctx.random())',
      },
    ],
    status: 'wired',
  },
  {
    field: 'itemDecay',
    effect: 'The gear burns through faster on a harder tier.',
    hops: [
      { file: 'src/game/rules/difficulty.ts', expression: 'tier.itemDecay' },
      {
        file: 'src/game/equipment/system.ts',
        expression: 'consumableLifetime(ctx.tier, amount)',
      },
    ],
    status: 'wired',
  },
  {
    field: 'permanentHunt',
    effect: 'The ghost never stops hunting.',
    hops: [
      {
        file: 'src/game/ghosts/controller.ts',
        expression: 'this.def.tier?.permanentHunt',
      },
    ],
    status: 'wired',
  },
  {
    field: 'noMedication',
    effect: 'The medicine restores nothing on this tier.',
    hops: [
      {
        file: 'src/game/equipment/system.ts',
        expression: 'ctx.tier?.noMedication',
      },
    ],
    status: 'wired',
  },
  {
    field: 'huntFrequency',
    effect: 'The ghost comes for somebody on its own more often.',
    hops: [{ file: 'src/main.ts', expression: 'profile?.huntFrequency' }],
    status: 'wired',
  },
  {
    field: 'huntThresholdBonus',
    effect: 'The ghost starts hunting while the team is still sane.',
    hops: [
      {
        file: 'src/game/ghosts/controller.ts',
        expression: 'this.def.tier?.huntThresholdBonus',
      },
    ],
    status: 'wired',
  },
  {
    field: 'aggression',
    effect: 'The ghost is angrier: it stalks and hunts harder.',
    hops: [{ file: 'src/main.ts', expression: 'profile?.aggression' }],
    status: 'wired',
  },
  {
    field: 'ghostSpeed',
    effect: 'The ghost moves faster, roaming and hunting.',
    hops: [{ file: 'src/main.ts', expression: 'profile?.ghostSpeed' }],
    status: 'wired',
  },
  {
    field: 'reward',
    effect: 'The tier the contract pays for is the tier the lobby shows.',
    hops: [
      {
        file: 'src/game/rules/reward.ts',
        expression: 'getDifficultyProfile(difficulty).reward',
      },
    ],
    status: 'wired',
  },
  {
    field: 'permadeath',
    effect: 'A dead investigator stays dead for the rest of the contract.',
    hops: [{ file: 'src/main.ts', expression: 'G.profile?.permadeath' }],
    status: 'wired',
  },
  {
    field: 'startLoadout',
    effect: 'The kit the team starts the contract with.',
    hops: [
      { file: 'src/main.ts', expression: 'G.profile?.startLoadout' },
      {
        file: 'src/game/economy/economy.ts',
        expression: 'startLoadoutFor(difficulty)',
      },
    ],
    status: 'wired',
  },
  {
    field: 'fullLoadout',
    effect:
      'The summary of startLoadout: the flag is computed from the very kit the game hands out.',
    hops: [
      {
        file: 'src/game/rules/difficulty.ts',
        expression: 'fullLoadout: coversRoster(',
      },
      { file: 'src/main.ts', expression: 'G.profile?.startLoadout' },
    ],
    status: 'wired',
  },
  {
    field: 'difficulty',
    effect: "The tier's own name, so a profile says which tier it is.",
    hops: [
      {
        file: 'src/game/rules/difficulty.ts',
        expression: 'value: difficulty,',
      },
      {
        file: 'src/main.ts',
        expression: 'G.rulesModule?.tierOptions?.()',
      },
    ],
    status: 'wired',
  },
  {
    field: 'label',
    effect: 'The name of the tier, as the lobby shows it.',
    hops: [
      {
        file: 'src/game/rules/difficulty.ts',
        expression: 'profile.label',
      },
      { file: 'src/main.ts', expression: 'option.label' },
    ],
    status: 'wired',
  },
  {
    field: 'description',
    effect: 'The line under the tier name, as the lobby shows it.',
    hops: [
      {
        file: 'src/game/rules/difficulty.ts',
        expression: 'profile.description',
      },
      { file: 'src/main.ts', expression: 'G.profile?.description' },
    ],
    status: 'wired',
  },
];

/**
 * The wiring of one field, or undefined when the field is not in the table.
 */
export function wiringOf(field: string): TierWiring | undefined {
  return TIER_WIRING.find((wiring) => wiring.field === field);
}
