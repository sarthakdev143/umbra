/**
 * Marks left in the world: salt piles poured and broken, and the evidence
 * decals the ghost leaves at its witnessed tells.
 *
 * Salt decals live in this module's own list so the host does not have to
 * track them: pouring appends, breaking swaps the nearest pile for the
 * disturbed mark, clearing disposes them all. The host hands in the scene and
 * its liveProps list each call; evidence decals register a fade-clock entry
 * there so the host's existing prop clock fades and disposes them. Clearing
 * salt is kept separate from clearing the held tool in the host so each module
 * owns what it disposes.
 */

import type * as THREE from 'three';
import type { Vec3 } from '../core/types';
import { createEvidenceDecal } from './equipment/meshes';
import { disposeGroup } from './held-tool';
import type { SpawnableProp } from './props';

/** A live-prop entry the host fades and disposes on its witness clock. */
export interface DecalLiveProp {
  prop: SpawnableProp;
  life: number;
  hold: number;
  fadeIn: number;
  target: number;
}

/** The host state a decal operation reads or writes. */
export interface DecalView {
  scene: THREE.Scene | null | undefined;
  liveProps: DecalLiveProp[];
}

interface SaltDecal {
  pos: Vec3;
  group: THREE.Group;
}

const saltDecals: SaltDecal[] = [];

/**
 * Evidence marks in the world: writing on the book's page, a UV handprint
 * where the ghost touched, footprints leaving the room, breath fogging in
 * the cold. Spawned from witnessed tells beside the props, on the floor at
 * the tell's position, and faded by the witness-prop clock.
 */
export function spawnEvidenceDecal(view: DecalView, kind: string, pos?: Vec3): void {
  if (!pos) return;
  const group = createEvidenceDecal(kind);
  if (!group) return;
  group.position.set(pos.x, pos.y, pos.z);
  const die = (): void => {
    view.scene?.remove(group);
    disposeGroup(group);
  };
  const prop: SpawnableProp = {
    id: `decal:${kind}`,
    group,
    setPosition: (p: Vec3) => group.position.set(p.x, p.y, p.z),
    setPresence: (v: number) => {
      group.visible = v > 0.02;
    },
    dispose: () => die(),
  };
  view.scene?.add(group);
  view.liveProps.push({ prop, life: 0, hold: 25, fadeIn: 0.8, target: 1 });
}

/** A salt pile poured at `pos`: the salt decal, resting on that floor. */
export function pourSaltDecal(view: DecalView, pos: Vec3): void {
  const group = createEvidenceDecal('salt');
  if (!group) return;
  group.position.set(pos.x, pos.y, pos.z);
  view.scene?.add(group);
  saltDecals.push({ pos: { ...pos }, group });
}

/** The pile at `pos` was walked through: swap it for the disturbed mark. */
export function breakSaltDecal(view: DecalView, pos: Vec3): void {
  const idx = saltDecals.findIndex(
    (d) => Math.hypot(d.pos.x - pos.x, d.pos.z - pos.z) < 0.6,
  );
  if (idx >= 0) {
    const [old] = saltDecals.splice(idx, 1);
    view.scene?.remove(old.group);
    disposeGroup(old.group);
  }
  spawnEvidenceDecal(view, 'salt', pos);
}

/** Remove every salt decal (contract end / new building). */
export function clearSaltDecals(view: DecalView): void {
  for (const d of saltDecals) {
    view.scene?.remove(d.group);
    disposeGroup(d.group);
  }
  saltDecals.length = 0;
}
