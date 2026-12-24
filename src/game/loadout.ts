/**
 * The match-start loadout setup, moved out of main.ts.
 *
 * The host hands in a view of the state and sinks the setup reads or calls (the
 * economy module and live wallet, the selected tier's challenge kit, the
 * equipment system, the torch battery sink, the toast sink, and the wallet save
 * hook), so this module owns the kit grants, the refusal surfacing, the loadout
 * union, the upgrade application and the torch capacity, and needs nothing back
 * from main.ts.
 *
 * Order is money-critical: starter grant, refusal warn/toast, save; tier grant,
 * refusal warn/toast, save; then the union loadout, upgrades and torch battery.
 * Reordering any of these can leave the inventory and the wallet disagreeing.
 */

import { DEFAULT_LOADOUT, applyUpgrades } from './equipment/index.js';
import { t } from './text';

/** The economy module slice the loadout reads: the truck kit fallback source. */
export interface LoadoutEconomyModule {
  readonly TRUCK_KIT?: readonly string[];
}

/** The wallet slice the loadout reads and grants into. */
export interface LoadoutEconomy {
  readonly owned: Record<string, number>;
  readonly upgrades: Record<string, number>;
  grantKit(ids: readonly string[]): readonly string[];
}

/** The equipment sink the loadout writes the kit and upgrades into. */
export interface LoadoutEquipment {
  setLoadout(items: string[]): void;
  equip(id: string): void;
  setUpgrades(levels: Record<string, number>): void;
}

/** The host state and sinks the loadout setup reads or calls. */
export interface LoadoutView {
  /** The loaded economy module, when boot found it. */
  economyModule(): LoadoutEconomyModule | null | undefined;
  /** The live wallet, when one is loaded. */
  economy(): LoadoutEconomy | null | undefined;
  /** The challenge kit from the selected tier's profile. */
  tierKit(): readonly string[];
  /** The equipment system, when one has been created for the match. */
  equipment(): LoadoutEquipment | null | undefined;
  /** Show a short line to the player. */
  toast(message: string): void;
  /** Persist the wallet after a grant changed it. */
  saveWallet(): void;
  /** Give the player's torch the bought battery capacity and drain rate. */
  setTorchBattery(capacity: number, drainPerSecond?: number): void;
}

/**
 * Grant the start-of-match kits and apply the player's loadout and upgrades.
 *
 * The truck hands out the kit into the wallet as well as into the hand, so the
 * shop, the wallet and the loadout agree about what the player owns. That
 * matters most for the consumables: the salt in the kit comes with the uses the
 * shop's own copy promises, and the counter the investigator throws from is the
 * wallet's, so buying salt raises the salt they have.
 */
export function applyLoadout(view: LoadoutView): void {
  const starterKit = view.economyModule()?.TRUCK_KIT ?? [
    ...DEFAULT_LOADOUT,
    'crucifix',
  ];
  const starterRefused = view.economy()?.grantKit(starterKit) ?? [];
  if (starterRefused.length > 0) {
    // The loadout below is built from the kit lists whether the wallet
    // granted them or not, so a silent refusal is inventory/wallet
    // divergence. Named in the console and shown to the player as a
    // count - the ids themselves are wallet-internal.
    console.warn('[main] truck kit refused by the wallet:', starterRefused.join(', '));
    view.toast(t('toast.kitRefused', { count: starterRefused.length }));
  }
  view.saveWallet();
  // The loadout is what the player owns, not a fixed list.
  // The loadout is the standard kit PLUS whatever the player bought, so buying a
  // tool adds to the loadout instead of replacing it.
  const owned = Object.entries(view.economy()?.owned ?? {})
    .filter(([, n]) => n > 0)
    .map(([id]) => id);
  // A challenge contract hands out the whole kit: the team starts with
  // every tool it needs, and without the pills it could not undo a bad
  // sanity run even if it wanted to.
  const tierKit = view.tierKit();
  // The kit goes into the wallet as well as into the hand, so the shop and
  // the loadout agree about what the team has. The wallet takes it from the
  // tier table itself, so the wallet and the tier cannot be told different
  // kits.
  if (tierKit.length) {
    // grantKit is the single grant path (there is no tier wrapper to
    // swallow its refusal list): tierKit is the profile's own list, off
    // the tier table, so wallet and tier cannot be told different kits.
    const tierRefused = view.economy()?.grantKit(tierKit) ?? [];
    if (tierRefused.length > 0) {
      console.warn('[main] tier kit refused by the wallet:', tierRefused.join(', '));
      view.toast(t('toast.kitRefused', { count: tierRefused.length }));
    }
    // The kit is in the wallet now, so the wallet is written down now: a
    // reload before the shop is visited must not take the kit away again.
    view.saveWallet();
  }
  const kit = Array.from(
    new Set([...DEFAULT_LOADOUT, ...starterKit, ...owned, ...tierKit]),
  );
  const equipment = view.equipment();
  equipment?.setLoadout(kit);
  equipment?.equip('flashlight');

  // The player's upgrade levels change how the tools behave.
  const levels = view.economy()?.upgrades ?? {};
  if (Object.keys(levels).length) {
    equipment?.setUpgrades(levels as Record<string, number>);
  }

  // The torch's battery is bought in the shop, so the torch in the player's
  // hand has to be given the capacity that was bought.
  const torchStats = applyUpgrades(levels as Record<string, number>);
  const capacity = torchStats['flashlight.batteryCapacity'];
  if (capacity !== undefined) {
    view.setTorchBattery(capacity, torchStats['flashlight.drainRate']);
  }
}
