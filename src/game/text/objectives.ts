/**
 * The names of the contracts and of the tiers.
 *
 * The lobby offers seven kinds of contract on four tiers. The rules that
 * define them own the ids, the routes and the numbers; the words a player
 * reads are written here, so a kind of contract and a difficulty are both
 * named once and in a file a translator can take away.
 *
 * The key carries the id - `objective.identify.label` - so the rule reads
 * its own label with `t()` and the two cannot drift apart.
 */

export const OBJECTIVES = {
  /** The contract that names the ghost on the evidence board. */
  'objective.identify.label': 'Identify the ghost using the evidence board',
  /** The contract that gets the ghost on the camera. */
  'objective.photo.label': 'Take a photo of the ghost',
  /** The contract that drives the ghost out with a smudge. */
  'objective.smudge.label': 'Burn a smudge to force the ghost out',
  /** The contract that carries the bone to the truck. */
  'objective.bone.label': 'Find the bone and bring it to the van',
  /** The contract that carries the urn to the truck. */
  'objective.urn.label': 'Find the urn and bring it to the van',
  /** The contract that carries the relic to the truck. */
  'objective.relic.label': 'Find the relic and bring it to the van',
  /** The contract that carries the keys out of the building. */
  'objective.escape.label': 'Find the keys and get out of the building',

  /** The gentlest tier, as the lobby names it. */
  'tier.easy.label': 'Easy',
  /** The intended tier, as the lobby names it. */
  'tier.medium.label': 'Medium',
  /** The tier above the intended one, as the lobby names it. */
  'tier.insane.label': 'Insane',
  /** The tier with no safety net, as the lobby names it. */
  'tier.challenge.label': 'Challenge',
} as const;
