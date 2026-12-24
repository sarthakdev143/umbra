/**
 * The boot tail: the last loading step, the menu reveal, the ?room= join and
 * the first frame, moved out of main.ts.
 *
 * The host hands in a view of the interface, the page query, the room join
 * and the frame loop kickoff, so this module owns the pause before the menu
 * appears and needs nothing back from main.ts. The order stays fixed: the
 * loading bar reaches 100% and waits 320 ms, the menu is shown, a ?room= code
 * is toasted and joined before the frame loop is requested.
 */

import { sleep } from './host-helpers';
import { t } from './text';

/** The interface slice the tail drives to reveal the menu and toast. */
export interface BootTailUi {
  setLoading(pct: number, message: string): void;
  showMenu(): void;
  toast(message: string): void;
}

/** The host state and sinks the boot tail reads or calls. */
export interface BootTailView {
  /** The interface, when boot has built it. */
  ui(): BootTailUi | null | undefined;
  /** The page query the ?room code is read from. */
  search(): string;
  /** Join the room code carried by the page query. */
  joinRoom(code: string): Promise<void>;
  /** Request the first frame of the loop. */
  startFrame(): void;
}

/**
 * Finish the boot: mark loading complete, reveal the menu, join ?room= and
 * start the frame loop.
 *
 * @param view the host state and sinks the boot tail reads or calls
 */
export async function bootTail(view: BootTailView): Promise<void> {
  view.ui()?.setLoading(100, t('loading.ready'));
  await sleep(320);
  view.ui()?.showMenu();

  const room = new URLSearchParams(view.search()).get('room');
  if (room) {
    view.ui()?.toast(t('toast.joiningRoom'));
    await view.joinRoom(room);
  }

  view.startFrame();
}
