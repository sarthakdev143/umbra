/**
 * Restoring the menu behind the truck, moved out of main.ts.
 *
 * The host hands in its state and level-reset sinks by view on each call, so
 * this module owns the mapping onto the menu-scene restore view and needs
 * nothing back from main.ts. The restore order itself stays in menu-scene.
 */

import type * as THREE from 'three';
import type { Phase } from '../core/types';
import type { DecalLiveProp } from './evidence-decals';
import type { HeldToolPlayer } from './held-tool';
import { restoreMenuScene, type MenuSceneRender } from './menu-scene';

/** The night's building the restore removes from the scene and disposes. */
export interface MenuRestoreLevel {
  group?: THREE.Group | null;
  materials?: { dispose(): void } | null;
}

/** The host state and sinks restoring the menu behind the truck reads or calls. */
export interface MenuRestoreView {
  render(): MenuSceneRender | null | undefined;
  ghostAvatar(): { despawn(): void } | null | undefined;
  liveProps(): DecalLiveProp[];
  phase(): Phase;
  carrying(): string | null;
  player(): HeldToolPlayer | null;
  level(): MenuRestoreLevel | null | undefined;
  menuLevel(): { group: THREE.Group } | null | undefined;
  clearLevel(): void;
}

/** Put the menu's building and the menu's world back behind the menu. */
export function restoreMenu(view: MenuRestoreView): void {
  restoreMenuScene({
    render: view.render(),
    ghostAvatar: view.ghostAvatar(),
    liveProps: view.liveProps(),
    phase: view.phase(),
    carrying: view.carrying(),
    player: view.player(),
    removeLevelGroup: () => {
      const level = view.level();
      if (level?.group) view.render()?.scene.remove(level.group);
    },
    disposeLevelMaterials: () => view.level()?.materials?.dispose(),
    clearLevel: () => view.clearLevel(),
    menuLevel: view.menuLevel(),
  });
}
