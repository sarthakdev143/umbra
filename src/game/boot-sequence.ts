/**
 * The boot-time loading sequence, moved out of main.ts.
 *
 * The host hands in a view of the floor-plan canvas, the loading bar, the
 * renderer, the optional-module loader and the menu-scene state, so this
 * module owns the floor-plan and thrown-prop construction, the environment
 * load, the optional sub-systems load and the menu-scene kickoff and needs
 * nothing back from main.ts. The loading percentages stay in order and the
 * menu scene is built after the optional sub-systems have loaded.
 */

import type { ModuleLoaderView } from './module-loader';
import { loadOptionalModules } from './module-loader';
import type {
  MenuCamPose,
  MenuSceneData,
  MenuSceneLevel,
  MenuSceneLevelGen,
  MenuSceneRender,
} from './menu-scene';
import { buildMenuScene } from './menu-scene';
import { ThrownProps } from './props/thrown';
import { t } from './text';
import { FloorPlanMap } from '../ui/map';

/** The renderer slice the loading sequence drives. */
export interface BootSequenceRender extends MenuSceneRender {
  applyEnv(url: string): Promise<void>;
}

/** The host state and sinks the boot loading sequence reads or calls. */
export interface BootSequenceView {
  /** The floor-plan canvas, when the page carries one. */
  mapCanvas(): Element | null;
  /** Store the built floor plan as the live map. */
  setMap(map: FloorPlanMap): void;
  /** Store the created thrown-prop system as the live one. */
  setThrown(thrown: ThrownProps): void;
  /** Report a loading step and its message. */
  setLoading(pct: number, message: string): void;
  /** The renderer, once bootRenderer has built it. */
  render(): BootSequenceRender | null | undefined;
  /** The optional sub-systems loader the boot calls. */
  optionalModules(): ModuleLoaderView;
  /** The generator the menu building is built from. */
  levelGen(): MenuSceneLevelGen | null | undefined;
  /** The authored data tables the menu building reads. */
  dataModule(): MenuSceneData | null | undefined;
  /** The menu building currently standing, replaced by the rebuild. */
  menuLevel(): MenuSceneLevel | null | undefined;
  setMenuLevel(level: MenuSceneLevel): void;
  setMenuMapId(mapId: string): void;
  setMenuCam(pose: MenuCamPose): void;
}

/**
 * Build the boot tools, load the environment and sub-systems, then build the
 * location behind the menu.
 *
 * @param view the host state and sinks the loading sequence reads or calls
 */
export async function bootSequence(view: BootSequenceView): Promise<void> {
  // The floor plan is a tool, not a picture, so it is built once and follows
  // whichever level is loaded.
  const mapCanvas = view.mapCanvas();
  if (mapCanvas) view.setMap(new FloorPlanMap(mapCanvas as HTMLCanvasElement));
  view.setThrown(new ThrownProps());

  view.setLoading(52, t('loading.environment'));
  await view.render()?.applyEnv('assets/hdri/moonless_golf_1k.hdr');

  view.setLoading(70, t('loading.subsystems'));
  await loadOptionalModules(view.optionalModules());

  view.setLoading(88, t('loading.location'));
  await buildMenuScene({
    render: view.render(),
    levelGen: view.levelGen(),
    dataModule: view.dataModule(),
    menuLevel: view.menuLevel(),
    setMenuLevel: (level) => {
      view.setMenuLevel(level);
    },
    setMenuMapId: (id) => {
      view.setMenuMapId(id);
    },
    setMenuCam: (pose) => {
      view.setMenuCam(pose);
    },
  });
}
