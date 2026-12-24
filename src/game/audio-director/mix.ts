/**
 * Umbra — the mix.
 *
 * A night of audio is made of layers, and the layers have an order: where
 * two sounds compete, one of them wins. The order is written down here so
 * that it can be read, checked and argued with, and so that the inspector
 * can prove the mix is the one that was designed.
 *
 *   ambience — the room itself: the wind, the rain, the house settling
 *   drone    — the sanity drone, a bed under everything
 *   player   — the investigator's own body: their breath, their heart, their
 *              steps. It is always in their head, never in the world.
 *   world    — the world around them: doors, props, and their own tools
 *   ghost    — the ghost's own voice. It is over everything, because the
 *              ghost is the thing you are listening for.
 *
 * Two rules do the work:
 *
 *  - the player's own sounds are heard over the drone, so a footstep is
 *    always the loudest thing in the room;
 *  - the ghost's voice is on its own bus, so a hunt cry is never buried
 *    under the ambience, and the room is pushed down while the hunt runs.
 *
 * Depends only on src/audio/index.ts.
 */

import type { AudioEngine, AudioSubBus } from '../../audio/index.js';

/** The layers of the mix, lowest first. */
export type MixLayerId = 'ambience' | 'drone' | 'player' | 'world' | 'ghost';

export interface MixLayer {
  /** Which layer this is. */
  readonly id: MixLayerId;
  /** The bus the layer plays on. */
  readonly bus: AudioSubBus;
  /** The order: a higher number is heard over a lower one. */
  readonly priority: number;
  /** What the layer is, in one line. */
  readonly note: string;
}

/**
 * The mix, in the order it is heard.
 *
 * The order is also the order of the buses, except that the drone shares
 * the ambience bus: it is a bed, and it is pushed down with the room.
 */
export const MIX_LAYERS: readonly MixLayer[] = [
  {
    id: 'ambience',
    bus: 'ambience',
    priority: 10,
    note: 'the room itself: the wind, the rain, the house settling',
  },
  {
    id: 'drone',
    bus: 'ambience',
    priority: 20,
    note: 'the sanity drone: a bed under everything the investigator does',
  },
  {
    id: 'player',
    bus: 'sfx',
    priority: 30,
    note: "the investigator's own body: their breath, their heart, their steps",
  },
  {
    id: 'world',
    bus: 'sfx',
    priority: 40,
    note: 'the world around them: doors, props and the tools in their hands',
  },
  {
    id: 'ghost',
    bus: 'voice',
    priority: 50,
    note: "the ghost's own voice, over everything",
  },
];

/**
 * The loudest each layer may play.
 *
 * The drone is deliberately low: it is a bed, and the investigator's own
 * footstep has to be heard over it. Everything else may play as loud as it
 * likes.
 */
export const LAYER_CEILINGS: Readonly<Record<MixLayerId, number>> = {
  ambience: 0.6,
  drone: 0.5,
  player: 0.9,
  world: 1,
  ghost: 1,
};

/** How far the room is pushed down while the ghost is close. */
export const PRESENCE_DUCK = 0.25;

/** How far the room is pushed down while the ghost is hunting. */
export const HUNT_DUCK = 0.85;

/**
 * The distance at which the ghost counts as close, in metres.
 *
 * It is the same twelve metres the heartbeat and the ghost's own presence
 * voice use, so the room and the investigator react to the ghost at one
 * distance and not two.
 */
export const PRESENCE_DISTANCE = 12;

/** The sanity at which the room starts to tighten, and below it, tension. */
export const TENSION_SANITY_ON = 55;

/** The state the room reacts to. */
export interface MixState {
  /** The investigator's sanity, 0..100. */
  readonly sanity: number;
  /** The distance to the ghost, in metres. Infinity when there is none. */
  readonly ghostDistance: number;
  /** True while the ghost is hunting. */
  readonly hunting: boolean;
  /** True while the contract is running. */
  readonly active: boolean;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * The room's own reaction to the state of the night.
 *
 * Three beds move: 'presence' swells as the ghost comes close, 'tension'
 * tightens as the investigator's nerve goes, and 'hunt' is the sound of the
 * night going wrong. While the ghost hunts, the room itself is pushed down
 * so that the hunt cry is the loudest thing in the night.
 *
 * The gains are moved in steps, so the bed is not re-scheduled every frame.
 */
export class StateBed {
  private readonly audio: AudioEngine | null;
  private readonly last = { presence: -1, tension: -1, hunt: -1, duck: -1 };

  constructor(audio: AudioEngine | null) {
    this.audio = audio;
  }

  /** Bring the beds in line with the state of the night. */
  update(state: MixState): void {
    const audio = this.audio;
    if (!audio) return;

    const near =
      state.active && Number.isFinite(state.ghostDistance)
        ? clamp01(1 - state.ghostDistance / PRESENCE_DISTANCE)
        : 0;
    const tension = state.active
      ? clamp01((TENSION_SANITY_ON - state.sanity) / TENSION_SANITY_ON)
      : 0;
    const hunt = state.active && state.hunting ? 1 : 0;

    this.setBed('presence', near);
    this.setBed('tension', tension);
    this.setBed('hunt', hunt);

    // The room is pushed down by the ghost's closeness, and pushed down hard
    // while it hunts.
    const duck = hunt > 0 ? HUNT_DUCK : near * PRESENCE_DUCK;
    const step = Math.round(duck * 20) / 20;
    if (step !== this.last.duck) {
      this.last.duck = step;
      try {
        audio.duck(step);
      } catch {
        /* the engine must never take the game down */
      }
    }
  }

  /** Release the beds. */
  dispose(): void {
    const audio = this.audio;
    if (!audio) return;
    for (const id of ['presence', 'tension', 'hunt']) {
      try {
        audio.setAmbience(id, false, 0);
      } catch {
        /* ignore */
      }
    }
    // The room comes back up when the night is over.
    try {
      audio.duck(0);
    } catch {
      /* ignore */
    }
    this.last.presence = -1;
    this.last.tension = -1;
    this.last.hunt = -1;
    this.last.duck = -1;
  }

  /** Move one bed to a gain, in steps, switching it off when it is silent. */
  private setBed(id: string, value: number): void {
    const key = id as keyof typeof this.last;
    const step = Math.round(clamp01(value) * 20) / 20;
    if (step === this.last[key]) return;
    this.last[key] = step;
    try {
      this.audio?.setAmbience(id, step > 0, step);
    } catch {
      /* the engine must never take the game down */
    }
  }
}
