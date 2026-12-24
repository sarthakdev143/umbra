/**
 * What the picture does when the investigator's fear changes, moved out of
 * frame().
 *
 * The host hands in a view of the renderer and the state each read touches
 * (the local investigator's nerve and death, the ghost's mode and the render
 * sinks), so this module owns the last-seen fear reactions and needs nothing
 * back from main.ts.
 *
 * The hunt arriving and the investigator going down are the two moments the
 * game needs to say something with light.
 */

/** The local investigator fields the fear reads. */
export interface PicturePlayer {
  readonly sanity: number;
  readonly dead: boolean;
}

/** The ghost snapshot field the hunt flash reads. */
export interface PictureGhostState {
  readonly mode?: string;
}

/** The render sinks the picture drives. */
export interface PictureRender {
  setDread(value: number): void;
  triggerFlash(amount: number): void;
}

/** The host state and sinks the picture reads or calls. */
export interface PictureView {
  /** The renderer, when one is built. */
  render(): PictureRender | null | undefined;
  /** The local investigator, or null outside a match. */
  player(): PicturePlayer | null | undefined;
  /** The ghost snapshot as this machine knows it. */
  ghostState(): PictureGhostState | null | undefined;
}

/** The last hunt and death the picture saw, for edge-triggered flashes. */
const fearState = { mode: '', dead: false };

/**
 * Let the picture show the fear.
 *
 * The colour grade follows the investigator's sanity: the corners close in,
 * the colours bleed apart and the image warps as the sanity goes. The hunt
 * arriving and the investigator dying both flash the screen.
 */
export function updateThePicture(view: PictureView): void {
  const render = view.render();
  if (!render) return;
  const player = view.player();
  const sanity = player ? Math.max(0, Math.min(100, player.sanity)) : 100;
  render.setDread(1 - sanity / 100);

  const mode = view.ghostState()?.mode ?? '';
  if (mode === 'hunt' && fearState.mode !== 'hunt') render.triggerFlash(0.26);
  fearState.mode = mode;

  const dead = !!view.player()?.dead;
  if (dead && !fearState.dead) render.triggerFlash(0.5);
  fearState.dead = dead;
}
