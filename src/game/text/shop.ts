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
} as const;
