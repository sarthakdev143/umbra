/**
 * Keyboard actions: which key is read, and in what order.
 *
 * The host hands in the input, the local player and one callback per action
 * by view on each call, so this module owns only the dispatch order and the
 * contextual KeyE precedence and needs nothing back from main.ts. The HUD
 * prompt in main.ts mirrors the same pickup > door > tool order.
 */

/** The slice of the input manager the action dispatch consumes. */
export interface ActionInput {
  consumePress(code: string): boolean;
  takeWheel(): number;
}

/** The slice of the local player the action dispatch touches. */
export interface ActionPlayer {
  toggleFlashlight(): void;
}

/** The host state and callbacks the action dispatch reads. */
export interface ActionsView {
  input: ActionInput;
  player: ActionPlayer | null;
  /** Equip the tool in loadout slot `index` (Digit1..Digit0). */
  selectSlot: (index: number) => void;
  /** Walk the loadout wheel by `steps` (−1 up, 1 down). */
  cycleTool: (steps: number) => void;
  /** Try to take the objective item; true when it was picked up. */
  pickupObjective: () => boolean;
  /** Toggle the door under the crosshair; true when one was toggled. */
  toggleDoor: () => boolean;
  /** Use the carried tool. */
  useTool: () => void;
}

// The standard kit alone is nine tools and the shop adds more, so the wheel
// walks through everything the investigator is carrying.
const slotKeys = [
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
  'Digit0',
];

export function handleActions(view: ActionsView): void {
  const player = view.player;
  if (!player) return;
  const input = view.input;

  if (input.consumePress('KeyF')) player.toggleFlashlight();

  for (let i = 0; i < slotKeys.length; i++) {
    if (input.consumePress(slotKeys[i])) view.selectSlot(i);
  }
  const wheel = input.takeWheel();
  if (wheel !== 0) view.cycleTool(wheel);
  if (input.consumePress('KeyE')) {
    // Use the held tool. The objective item takes priority over the held
    // tool, the door under the crosshair sits between them: pickup, then
    // door, then tool. Each step stops the ones after it once handled.
    let handled = view.pickupObjective();
    if (!handled) handled = view.toggleDoor();
    if (!handled) view.useTool();
  }
}
