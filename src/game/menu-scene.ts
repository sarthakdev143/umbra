/**
 * The building behind the menu and the world behind it.
 *
 * The menu's building is a preview of a place, not the night: built from the
 * generator's menu seed, framed from a lit ground-floor room, and kept out of
 * the contract's world. The host hands in its renderer, level state and
 * cleanup callbacks by view on each call, so this module owns the menu-scene
 * setup and teardown order and needs nothing back from main.ts.
 */

import type * as THREE from 'three';
import type { Phase, Vec3 } from '../core/types';
import { clearSaltDecals, type DecalLiveProp } from './evidence-decals';
import { clearHeldTool, syncHeldTool, type HeldToolPlayer } from './held-tool';
import type { Rect } from './level';

/** The renderer surface the menu scene reads and drives. */
export interface MenuSceneRender {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  setFog(color: number, density: number): void;
  setTorchLit(lit: boolean): void;
}

/** The level surface the menu building is framed from and disposed through. */
export interface MenuSceneLevel {
  group: THREE.Group;
  materials?: { dispose(): void } | null;
  rooms: readonly {
    id?: string;
    type?: string;
    pos: Vec3;
    floor?: number;
    baseY?: number;
    rect?: Rect;
  }[];
  doors: readonly { pos: Vec3 }[];
  practicals?: readonly { pos: Vec3 }[];
}

/** The generator slice the menu building is built from. */
export interface MenuSceneLevelGen {
  generateLevel(spec: unknown, seed: number): MenuSceneLevel;
  MENU_LEVEL_SEED: number;
}

/** The authoring table the menu building's first map spec is read from. */
export interface MenuSceneData {
  MAP_SPECS: readonly {
    id: string;
    name: string;
    subtitle: string;
    spec?: unknown;
  }[];
}

/** Where the menu camera stands and aims for the framed room. */
export interface MenuCamPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** The host state the menu-scene build reads or writes. */
export interface MenuSceneBuildView {
  render: MenuSceneRender | null | undefined;
  levelGen: MenuSceneLevelGen | null | undefined;
  dataModule: MenuSceneData | null | undefined;
  /** The menu building currently standing, replaced by the rebuild. */
  menuLevel: MenuSceneLevel | null | undefined;
  setMenuLevel(level: MenuSceneLevel): void;
  setMenuMapId(mapId: string): void;
  setMenuCam(pose: MenuCamPose): void;
}

/** The host state the menu-scene restore reads or calls. */
export interface MenuSceneRestoreView {
  render: MenuSceneRender | null | undefined;
  ghostAvatar: { despawn(): void } | null | undefined;
  liveProps: DecalLiveProp[];
  phase: Phase;
  carrying: string | null;
  player: HeldToolPlayer | null;
  /** Remove the night's building group from the scene. */
  removeLevelGroup(): void;
  /** Dispose the night's building materials. */
  disposeLevelMaterials(): void;
  /** Clear the host's level pointer and light list after disposal. */
  clearLevel(): void;
  menuLevel: { group: THREE.Group } | null | undefined;
}

/**
 * Build the location that sits behind the menu.
 *
 * A washed-out environment image reads as a stock gradient; a dark corridor with the
 * torch off reads as the game it is. The camera drifts slowly down it.
 */
export async function buildMenuScene(view: MenuSceneBuildView): Promise<void> {
  const render = view.render;
  if (!view.levelGen || !render) return;
  try {
    const data = (view.dataModule ??
      (await import('./data/index.js'))) as unknown as MenuSceneData;
    const first = data.MAP_SPECS[0];
    if (!first) return;
    const spec = first.spec ?? first;
    // The menu's building is a preview of a place, not the night. It is
    // built from the seed the level layer names, so the menu and the
    // contract cannot call the same seed by different names.
    const level = view.levelGen.generateLevel(spec, view.levelGen.MENU_LEVEL_SEED);
    if (view.menuLevel) {
      render.scene.remove(view.menuLevel.group);
      view.menuLevel.materials?.dispose();
    }
    view.setMenuLevel(level);
    view.setMenuMapId(first.id);
    render.scene.add(level.group);
    level.group.traverse((obj) => {
      const mesh = obj as { isMesh?: boolean; castShadow?: boolean };
      if (mesh.isMesh) mesh.castShadow = false;
    });
    // Frame the menu shot from the level itself: the largest ground-floor
    // room that has a practical, from the corner farthest from its doors,
    // aimed across the room at its centre. The old placement sat the
    // camera at the room centre, directly under its pendant, so the lamp
    // filled the top of the frame cropped and the room sat in void.
    const lit = level.rooms.filter((r) => {
      const rect = r.rect;
      if (!rect || r.floor !== 0) return false;
      return (level.practicals ?? []).some(
        (p) =>
          p.pos.x >= rect.minX - 0.3 &&
          p.pos.x <= rect.maxX + 0.3 &&
          p.pos.z >= rect.minZ - 0.3 &&
          p.pos.z <= rect.maxZ + 0.3,
      );
    });
    // Round-11 room choice (menu backdrop audit): prefer the room types a
    // player recognises as a home interior; area alone can tie-break to
    // the basement on a future layout. Falls back to the lit pool, then
    // every room, so the menu always has a building to frame.
    const HOME_TYPES = new Set(['living_room', 'dining_room', 'kitchen', 'foyer']);
    const home = lit.filter((r) => HOME_TYPES.has(r.type ?? ''));
    const pool = home.length > 0 ? home : lit.length > 0 ? lit : level.rooms;
    const room = pool.reduce<(typeof pool)[number] | undefined>((best, r) => {
      if (!best) return r;
      const area = (x: (typeof pool)[number]) =>
        ((x.rect?.maxX ?? 0) - (x.rect?.minX ?? 0)) *
        ((x.rect?.maxZ ?? 0) - (x.rect?.minZ ?? 0));
      return area(r) > area(best) ? r : best;
    }, undefined);
    if (room?.rect) {
      const baseY = room.baseY ?? 0;
      const rect = room.rect;
      // Rect-fraction corner placement with a drift-proof inset: the
      // frame loop adds ±0.45 m of drift (frame-head.ts), walls sit
      // 0.08 m inside the rect, so inset >= 0.45+0.08+0.30 = 0.83 m
      // keeps >= 0.30 m from the wall face at every drift extreme.
      const W = rect.maxX - rect.minX;
      const D = rect.maxZ - rect.minZ;
      const insetX = Math.max(0.1 * W, 0.83);
      const insetZ = Math.max(0.1 * D, 0.83);
      const corners = [
        { x: rect.minX + insetX, z: rect.minZ + insetZ },
        { x: rect.minX + insetX, z: rect.maxZ - insetZ },
        { x: rect.maxX - insetX, z: rect.minZ + insetZ },
        { x: rect.maxX - insetX, z: rect.maxZ - insetZ },
      ];
      // Same-floor doors only: the old scan counted upstairs doors when
      // picking the corner farthest from "its" doors.
      const doorClear = (c: { x: number; z: number }): number =>
        level.doors.reduce((m, d) => {
          if (Math.abs(d.pos.y - baseY) > 0.8) return m;
          return Math.min(m, Math.hypot(d.pos.x - c.x, d.pos.z - c.z));
        }, Infinity);
      const corner = corners.reduce((best, c) =>
        doorClear(c) > doorClear(best) ? c : best,
      );
      const eyeY = baseY + 1.62;
      const targetY = baseY + 1.55;
      const dx = room.pos.x - corner.x;
      const dz = room.pos.z - corner.z;
      view.setMenuCam({
        x: corner.x,
        y: eyeY,
        z: corner.z,
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(targetY - eyeY, Math.hypot(dx, dz)),
      });
    }
    // The menu is darker and colder than a contract, but the hero shot
    // cameras sit ~30 m out: at 0.04 the exponential fog eats the facade
    // and van whole (18-menu-hero bottom luma 6/255). 0.02 keeps the mood.
    // The menu is darker and colder than a contract.
    render.setFog(0x05070c, 0.02);
    // Key light for the grounds: the level's authored fill (hemi 0.09,
    // moon 0.46) is interior night light; from 30 m the facade and van
    // read as silhouettes whatever the fog density (CI 51696726391:
    // scene band mean 8.6 at fog 0.02). Lift the menu building's fill
    // (stamped authored, so torch grading restores this value, and the
    // match's own level re-authors its fill on load) and add one soft
    // warm key over the van apron. The key is scene-level, not a
    // `level:practical:*`, so setTorchLit grading never touches it.
    // Removal happens at level build (every night's funnel) and in
    // restoreMenuScene; the boot->Play Alone path never restores first.
    const hemi = level.group.getObjectByName('level:hemi') as unknown as {
      intensity: number;
      userData: { authoredIntensity?: number };
    } | null;
    if (hemi) {
      // Round-11 rebalance (menu backdrop audit): 0.75 was 8x the game's
      // authored 0.09 and flattened the interior; 0.30 keeps a lift
      // without washing the framed room. Stamped authored so torch
      // grading restores this menu value, not the night value.
      hemi.intensity = 0.3;
      hemi.userData.authoredIntensity = 0.3;
    }
    // The framed room's pendant raised to a menu-only 24 cd (round-11
    // rebalance): the backdrop read as a muddy near-black interior
    // because the room's own 7.5 cd pendant was the only light and
    // every fill sits at night grade (judge round 2, shot 01). Only the
    // FRAMED room's fitting is raised — other practicals stay authored.
    // Menu-only objects, removed with the group at level build.
    if (room?.id) {
      const pendant = level.group.getObjectByName(
        `level:practical:${room.id}`,
      ) as unknown as {
        intensity: number;
        userData: { authoredIntensity?: number; baseIntensity?: number };
      } | null;
      if (pendant) {
        pendant.intensity = 24;
        pendant.userData.authoredIntensity = 24;
      }
    }
    const priorKey = render.scene.getObjectByName('menu:keylight');
    if (priorKey) priorKey.parent?.remove(priorKey);
    const THREE = await import('three');
    // Physical falloff over ~8 m to the facade: intensity sized for that
    // range (60/decay 1.6 left the band at 10.3; 260/decay 1.7 at 11.2 —
    // the point key barely moves the band, so the hemi fill carries the
    // lift and this is sized for the van's near field only).
    // Round-11: distance 12 m bounds it to the van apron — at distance 0
    // it also lit the framed room through walls at several times the
    // pendant (menu backdrop audit). Parenting it to the menu group
    // (not the scene) means restoreMenuScene brings it back with the
    // building, fixing first-boot vs post-match menu parity.
    const key = new THREE.PointLight(0xffe6c4, 500, 12, 1.7);
    key.name = 'menu:keylight';
    const spawn = (level as { vanSpawn?: Vec3 }).vanSpawn;
    key.position.set(
      (spawn?.x ?? room?.pos.x ?? 0) - 4,
      9,
      (spawn?.z ?? room?.pos.z ?? 0) - 4,
    );
    level.group.add(key);
  } catch (e: unknown) {
    console.warn('[main] menu scene unavailable', e);
  }
}

/**
 * Puts the menu's building back behind the menu.
 *
 * The building leaves the scene when the night starts, because the night's
 * own building stands in the same place and two buildings inside each other
 * is neither of them. When the night ends the truck is the menu again, and
 * the menu has a building behind it, so it goes back where it was.
 */
export function restoreMenuScene(view: MenuSceneRestoreView): void {
  const render = view.render;
  if (!render) return;
  // The night's ghost goes with the night's building: the frame loop
  // only poses the avatar inside a contract, so without this it would
  // stand frozen in the menu's building.
  view.ghostAvatar?.despawn();
  // The held tool and poured salt belong to the night, not the menu.
  clearSaltDecals({ scene: render.scene, liveProps: view.liveProps });
  clearHeldTool(render.camera);
  syncHeldTool({
    camera: render.camera,
    phase: view.phase,
    carrying: view.carrying,
    player: view.player,
  });
  // The menu building keeps its authored fill: a torch switched off at
  // the end of the contract must not leave the menu graded dark.
  render.setTorchLit(true);
  // The menu key light belongs to the menu only: it must never light a
  // live contract (rebuilt fresh by buildMenuScene on the next menu).
  const keyLight = render.scene.getObjectByName('menu:keylight');
  if (keyLight) render.scene.remove(keyLight);
  // The night's building goes first: it stands where the menu's building
  // stands.
  view.removeLevelGroup();
  view.disposeLevelMaterials();
  view.clearLevel();
  // The ground belongs to the night's building.
  const ground = render.scene.getObjectByName('exterior:ground') as
    THREE.Mesh | undefined;
  if (ground) {
    render.scene.remove(ground);
    ground.geometry.dispose();
    (ground.material as THREE.Material).dispose();
  }
  const menu = view.menuLevel;
  if (menu?.group && !menu.group.parent) {
    render.scene.add(menu.group);
  }
  // The menu is darker and colder than a contract.
  render.setFog(0x05070c, 0.02);
}
