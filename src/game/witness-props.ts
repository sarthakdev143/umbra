/**
 * The props the ghost leaves behind at witnessed tells: the doll it
 * manifests, the candle it puts out, the ball it pushes. Each fades in over
 * its hold and is disposed when its life ends.
 *
 * The host owns the liveProps array and hands it in by view on each call, so
 * evidence decals can push fade-clock entries into the same list and the
 * host's reset paths can clear it. This module owns only the witness-prop
 * lifecycle and needs nothing back from main.ts.
 */

import type * as THREE from 'three';
import type { Vec3 } from '../core/types';
import type { SpawnableProp } from './props';

/** A live-prop entry faded and disposed on the witness clock. */
export interface LivePropEntry {
  prop: SpawnableProp;
  life: number;
  hold: number;
  fadeIn: number;
  target: number;
}

/** The host state the fade clock reads or writes. */
export interface LivePropView {
  scene: THREE.Scene | null | undefined;
  liveProps: LivePropEntry[];
}

/** The host state a spawn reads or writes. */
export interface WitnessPropView extends LivePropView {
  factories: Record<string, () => SpawnableProp> | null | undefined;
}

/**
 * Put the object behind a witnessed tell into the world: the doll the ghost manifests,
 * the candle it puts out, the ball it pushes.
 */
export function spawnWitnessProp(
  view: WitnessPropView,
  kind: string,
  pos?: Vec3,
): void {
  const factories = view.factories;
  if (!factories || !pos) return;
  const id =
    kind === 'ghostDoll'
      ? 'doll'
      : kind === 'ghostCandle'
        ? 'candle'
        : kind === 'ghostBall'
          ? 'ball'
          : null;
  if (!id) return;
  const make = factories[id];
  if (!make) return;
  const prop = make();
  prop.setPosition(pos);
  // A candle has a body that stays when its flame goes out, so it is lit
  // through its own setLit(): the wax, dish and wick are there from the
  // start, and the flame catches over the fade-in.
  const candle = prop as SpawnableProp & { setLit?: (v: number) => void };
  if (typeof candle.setLit === 'function') {
    candle.setLit(0);
  } else {
    prop.setPresence(0);
  }
  view.scene?.add(prop.group);
  view.liveProps.push({
    prop,
    life: 0,
    hold: id === 'doll' ? 25 : id === 'candle' ? 12 : 20,
    fadeIn: 0.8,
    target: 1,
  });
}

/** Fade the witnessed props in and out over their life. */
export function updateWitnessProps(view: LivePropView, dt: number): void {
  for (let i = view.liveProps.length - 1; i >= 0; i--) {
    const entry = view.liveProps[i];
    entry.life += dt;
    let presence = 0;
    if (entry.life < entry.fadeIn) {
      presence = entry.life / Math.max(0.01, entry.fadeIn);
    } else if (entry.life < entry.fadeIn + entry.hold) {
      presence = entry.target;
    } else {
      const out = (entry.life - entry.fadeIn - entry.hold) / 1.5;
      presence = Math.max(0, entry.target * (1 - out));
    }
    // A candle's body is not what goes out: only its flame and the light it
    // casts gutter away, so a snuffed candle stays in the room as dark wax
    // and wick rather than vanishing with its glow.
    const candle = entry.prop as SpawnableProp & {
      setLit?: (v: number) => void;
      flicker?: (t: number) => void;
    };
    if (typeof candle.setLit === 'function') {
      candle.setLit(presence);
      // The flame breathes every frame; entry.life is this candle's clock.
      candle.flicker?.(entry.life);
    } else {
      entry.prop.setPresence(presence);
    }
    if (entry.life > entry.fadeIn + entry.hold + 1.5) {
      view.scene?.remove(entry.prop.group);
      entry.prop.dispose();
      view.liveProps.splice(i, 1);
    }
  }
}
