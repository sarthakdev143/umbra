/**
 * The tier profile: the handful of numbers a difficulty tier changes in the
 * rules, and nothing else.
 *
 * The tiers themselves live in ./difficulty.ts, which also owns the resolvers
 * that turn a multiplier into a number. This file is the small contract that
 * the ghost and the equipment share, so neither of them has to know about the
 * lobby and neither of them has to import the whole tier table.
 *
 * It imports nothing, so every layer may depend on it without creating a
 * cycle.
 */

/** What a difficulty tier changes in the rules. */
export interface TierProfile {
  /**
   * How often the ghost works the world over: a thrown object, a flickering
   * light. 1 = as often as the base game, 1.8 = nearly twice as often.
   */
  eventFrequency: number;
  /**
   * How fast the ghost bleeds the investigators' nerve. 1 = as fast as the
   * base game.
   */
  sanityDrain: number;
  /**
   * How likely a reading is to mislead the team, 0..1.
   *
   * A misleading reading is never allowed to rule out the ghost that is in
   * the building: it is marked unreliable and the board says so.
   */
  evidenceMislead: number;
  /**
   * How quickly consumables are used up. 1 = a candle lasts as long as it
   * should, 1.8 = it burns a third faster.
   */
  itemDecay: number;
  /** True when the ghost never stops hunting. */
  permanentHunt: boolean;
  /** True when medicine cannot restore the nerve. */
  noMedication: boolean;
  /**
   * How far above its own threshold the ghost may hunt, 0..1. Added by
   * the ghost brain on every threshold path, so conditional ghosts feel
   * the tier exactly like plain ones. Absent on tier profiles built
   * before the field existed: reads as zero.
   */
  huntThresholdBonus?: number;
}

/**
 * The parts of a difficulty profile a tier profile is made of.
 *
 * Declared structurally so this file stays free of imports: the tier table
 * satisfies it, and nothing here has to know about the table.
 */
export interface TierSource {
  eventFrequency: number;
  sanityDrain: number;
  evidenceMislead: number;
  itemDecay: number;
  permanentHunt: boolean;
  noMedication: boolean;
  huntThresholdBonus?: number;
}

/** Take the tier numbers out of a difficulty profile. */
export function tierProfileOf(source: TierSource): TierProfile {
  return {
    eventFrequency: source.eventFrequency,
    sanityDrain: source.sanityDrain,
    evidenceMislead: source.evidenceMislead,
    itemDecay: source.itemDecay,
    permanentHunt: source.permanentHunt,
    noMedication: source.noMedication,
    huntThresholdBonus: source.huntThresholdBonus ?? 0,
  };
}
