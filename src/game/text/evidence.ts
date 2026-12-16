/**
 * The short names of the evidence.
 *
 * The full name of an evidence type is too long to sit in the corner of
 * the screen, and a row of dots is not an instrument. The short name is
 * the name a player says out loud; the full name stays with the evidence
 * roster, where it belongs.
 */

export const EVIDENCE = {
  /** The short name of the EMF reading. */
  'evidence.short.emf5': 'EMF 5',
  /** The short name of the spirit box reading. */
  'evidence.short.spiritbox': 'Spirit Box',
  /** The short name of the ultraviolet reading. */
  'evidence.short.uv': 'UV',
  /** The short name of the projector reading. */
  'evidence.short.dots': 'D.O.T.S.',
  /** The short name of the writing. */
  'evidence.short.writing': 'Writing',
  /** The short name of the freezing reading. */
  'evidence.short.freezing': 'Freezing',
  /** The short name of the fingerprints. */
  'evidence.short.fingerprints': 'Prints',
  /** The short name of the ghost orb. */
  'evidence.short.ball': 'Orb',
  /** The short name of the snuffed flame. */
  'evidence.short.candle': 'Flame',
  /** The short name of the disturbed salt. */
  'evidence.short.salt': 'Salt',
  /** The short name of the voodoo doll. */
  'evidence.short.doll': 'Doll',
  /** The short name of the footprints. */
  'evidence.short.footprints': 'Footsteps',
  /** The short name of the light flicker. */
  'evidence.short.light': 'Flicker',
  /** The short name of the smudge burn. */
  'evidence.short.smudge': 'Smudge',
} as const;
