/**
 * The truck shop.
 *
 * The shop is where the night is paid for before it starts, so the words
 * on it are about money and how much of a thing there is.
 */

export const SHOP = {
  /** The heading of the panel. */
  'shop.title': 'Truck shop',
  /** The button that closes the shop. */
  'shop.action.close': 'Close shop',

  /** How many of a thing the truck is carrying. */
  'shop.owned.count': '{owned}/{max}',
  /** How many of a thing the truck is carrying, once it cannot carry more. */
  'shop.owned.max': 'MAX {owned}/{max}',

  /** The button that buys another one. */
  'shop.action.buy': 'Buy',
  /** The button that buys another one, once the truck is full. */
  'shop.action.maxed': 'Maxed',
  /** The button that buys the next level of a tool. */
  'shop.action.upgrade': 'Upgrade ${cost}',
  /** The button that buys the next level of a tool, once it is maxed. */
  'shop.action.upgradeMax': 'Upgrade max',

  /** The label over the level of a tool. */
  'shop.upgrade.level': 'Upgrade level',

  /** The copy on a row of medicine, on a tier that forbids medicine. */
  'shop.copy.noMedication':
    '{description} On this tier the medicine does nothing at all, so a pill bought here is a pill for another night.',
  /** The line the shop shows when the wallet cannot be opened. */
  'shop.error.noWallet': 'The wallet could not be opened. Reload the page.',

  /** Why a purchase was refused: not enough money. */
  'shop.refused.cash': 'Not enough money for that',
  /** Why a purchase was refused: already carrying the most allowed. */
  'shop.refused.maxed': 'You are already carrying the most you can',
  /** Why an upgrade was refused: the track is already at its top level. */
  'shop.refused.maxRank': 'That upgrade is already maxed',
  /** Why a purchase was refused, for any reason not named above. */
  'shop.refused.generic': 'That could not be done',
  /** Why a medicine purchase was refused: the tier forbids medicine. */
  'shop.refused.noMedication': 'Medicine does nothing on this tier',
} as const;
