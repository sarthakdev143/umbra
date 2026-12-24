/**
 * World-event handling: the salt decals an event leaves, the prop the ghost
 * throws and the door it swings, and the sealed-relic refusal toast.
 *
 * The audio director owns the sounds: it maps every world event to a sound
 * and plays it where it happened. What lives here is the part that is not a
 * sound. The host hands in the scene, live props, doors, self id and the
 * throw/toast callbacks by view on each call, so this module needs nothing
 * back from main.ts. It owns the sealed-toast throttle clock.
 */

import type * as THREE from 'three';
import type { WorldEvent } from '../core/types';
import type { DoorDef } from './data/schema';
import { breakSaltDecal, pourSaltDecal, type DecalLiveProp } from './evidence-decals';
import { DOOR_SLAM_SECONDS, swingDoor } from './level/doors';
import { t } from './text';

/** The host state world-event handling reads or writes. */
export interface WorldEventView {
  scene: THREE.Scene | null | undefined;
  liveProps: DecalLiveProp[];
  doors: readonly DoorDef[] | null | undefined;
  selfId: string;
  /** Route an objectThrow to the thrown-prop system. */
  throwProp: (ev: WorldEvent) => void;
  /** Show a toast on the local HUD, if there is one. */
  toast: (text: string) => void;
}

/** Last sealed-relic toast, ms; KeyE mashing must not spam the refusal. */
let sealedToastAt = 0;

export function handleWorldEvents(view: WorldEventView, events: WorldEvent[]): void {
  for (const ev of events) {
    if (ev.kind === 'saltScatter' && ev.pos) {
      // A pile poured: the salt decal lands where it was poured.
      pourSaltDecal({ scene: view.scene, liveProps: view.liveProps }, ev.pos);
    } else if (ev.kind === 'saltBreak' && ev.pos) {
      // The ghost walked through: the pile breaks into a disturbed mark.
      breakSaltDecal({ scene: view.scene, liveProps: view.liveProps }, ev.pos);
    } else if (ev.kind === 'objectThrow') view.throwProp(ev);
    else if (
      ev.kind === 'door' &&
      typeof ev.id === 'string' &&
      typeof ev.data?.open === 'boolean'
    ) {
      const door = view.doors?.find((d) => d.id === ev.id);
      if (door)
        swingDoor(
          door,
          ev.data.open,
          ev.data.slam === true ? DOOR_SLAM_SECONDS : undefined,
        );
    } else if (ev.kind === 'objectiveSealed') {
      // The relic refused a pickup: tell the player who tried, and only
      // them. The event carries its attempter; one relayed or unstamped
      // is treated as local (the objective system always stamps playerId,
      // so unstamped means raised here). Bots never attempt pickups, so
      // no bot refusal can toast on the host screen. Throttled to 4 s:
      // ui.toast replaces its own text and resets its 2.4 s timer, so
      // mashing KeyE would otherwise keep the refusal up forever.
      const who = ev.data?.playerId;
      const now = performance.now();
      if ((who === undefined || who === view.selfId) && now - sealedToastAt > 4000) {
        sealedToastAt = now;
        view.toast(t('objective.relic.sealed'));
      }
    }
  }
}
