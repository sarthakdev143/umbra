/**
 * The boot-time renderer setup, moved out of main.ts.
 *
 * The renderer, quality choice and frame governor are built in one place:
 * the host hands in the canvas, the query string and the sinks by view, so
 * this module owns the construction, init and store order and needs nothing
 * back from main.ts. The loading step runs before the renderer exists, so
 * boot still reports 6% at the same point.
 */

import type { QualityLevel } from '../core/types';
import { AdaptiveQuality } from '../render/perf/index';
import { RenderSystem, detectQuality } from '../render/renderer';

/** The host state and sinks the boot-time renderer setup reads or writes. */
export interface BootRendererView {
  /** The canvas the renderer is initialised on. */
  canvas(): HTMLCanvasElement;
  /** The URL query string the ?quality override is read from. */
  search(): string;
  /** Report the renderer loading step before the renderer is built. */
  loading(): void;
  /** Store the initialised renderer as the live render. */
  setRender(render: RenderSystem): void;
  /** Store the governor that drives the live renderer. */
  setGovernor(governor: AdaptiveQuality): void;
}

/**
 * Pick the quality the player asked for, or detect what the machine carries.
 *
 * @param search the URL query string carrying the optional ?quality value
 * @returns the quality level to initialise the renderer with
 */
export function resolveQuality(search: string): QualityLevel {
  const override = new URLSearchParams(search).get('quality');
  return override === 'low' ||
    override === 'medium' ||
    override === 'high' ||
    override === 'ultra'
    ? override
    : detectQuality();
}

/**
 * Build the renderer, initialise it at the chosen quality, store it and
 * build the governor around it.
 *
 * @param view the host state and sinks the setup reads or writes
 * @returns the initialised renderer
 */
export async function bootRenderer(view: BootRendererView): Promise<RenderSystem> {
  view.loading();
  const render = new RenderSystem();
  const quality = resolveQuality(view.search());
  await render.init(view.canvas(), quality);
  view.setRender(render);
  // The governor drives the renderer: it is the one thing that knows what the
  // frame costs and what the renderer may be asked to give up.
  view.setGovernor(new AdaptiveQuality(render));
  return render;
}
