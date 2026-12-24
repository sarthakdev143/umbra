/**
 * The light culling rule.
 *
 * Every lamp in the building is a light the shader has to carry: three.js
 * puts every visible light into the fragment shader and evaluates all of them
 * for every pixel it draws. A building with a lamp in every room therefore
 * grows a shader as the building grows, and the picture costs more the
 * further the player walks from the front door.
 *
 * The rule is simple, and it is the same at every distance: a fixed number
 * of point lights and a fixed number of spot lights stay lit, and they are the
 * ones nearest the camera. The count is fixed on purpose - three.js compiles
 * a new shader whenever the number of lights of a kind changes, so a count
 * that moved with the player would stutter the whole way down a corridor.
 *
 * The numbers come from the budget, so the rule and the budget cannot
 * disagree. The game reads the rule every frame and the performance
 * inspector checks the scene against it.
 */

import * as THREE from 'three';
import type { QualityLevel } from '../../core/types';
import { LIGHT_BUDGET } from './budget';

/** What kind of light a level light is. */
export type LevelLightKind = 'point' | 'spot' | 'directional' | 'hemisphere' | 'other';

/** A light the building owns, and where it hangs. */
export interface LevelLight {
  /** The light itself. The culling sets its `visible` flag. */
  light: THREE.Light;
  /** The kind of light, which is what the shader counts separately. */
  kind: LevelLightKind;
  /** Where the light is, in world space. */
  position: THREE.Vector3;
}

/** How many lights of each kind stay lit at once. */
export interface LightCullRule {
  /** How many point lights stay lit at once. */
  readonly points: number;
  /** How many spot lights stay lit at once. */
  readonly spots: number;
}

/**
 * The rule at a quality level, taken from the budget.
 *
 * @param quality the quality the renderer is running at
 * @returns the rule for that quality
 */
export function ruleFor(quality: QualityLevel): LightCullRule {
  const light = LIGHT_BUDGET[quality];
  return { points: light.points, spots: light.spots };
}

/**
 * The lights a building put in its scene.
 *
 * Every light is collected, not only the point lights: a spot light costs
 * the shader as much as a point light does, and the moonlight through the
 * windows used to be counted by nobody.
 *
 * @param group the level's own group
 * @returns the lights it holds
 */
export function collectLevelLights(group: THREE.Object3D): LevelLight[] {
  const lights: LevelLight[] = [];
  group.traverse((obj) => {
    const light = obj as THREE.Light & {
      isPointLight?: boolean;
      isSpotLight?: boolean;
      isDirectionalLight?: boolean;
      isHemisphereLight?: boolean;
      isLight?: boolean;
    };
    if (!light.isLight) return;
    const kind: LevelLightKind = light.isPointLight
      ? 'point'
      : light.isSpotLight
        ? 'spot'
        : light.isDirectionalLight
          ? 'directional'
          : light.isHemisphereLight
            ? 'hemisphere'
            : 'other';
    lights.push({
      light: light as THREE.Light,
      kind,
      position: new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z),
    });
  });
  return lights;
}

/** What the culling did. */
export interface LightCullResult {
  /** The lights that stayed lit. */
  readonly drawn: number;
  /** The lights that were switched off. */
  readonly dropped: number;
  /** The point lights that stayed lit. */
  readonly points: number;
  /** The spot lights that stayed lit. */
  readonly spots: number;
  /** The lights that stayed lit, and how far they are from the camera. */
  readonly kept: { name: string; kind: LevelLightKind; distance: number }[];
  /** The lights that were switched off, and how far they are from the camera. */
  readonly droppedByDistance: {
    name: string;
    kind: LevelLightKind;
    distance: number;
  }[];
}

/**
 * Switch off the lights the player cannot see.
 *
 * The lights nearest the camera stay lit, up to the number the rule allows
 * for their kind. The directional light (the moon) and the hemisphere light
 * (the fill) are never switched off: they are not places, they are the light
 * of the place.
 *
 * @param lights the lights the building owns
 * @param cameraPosition where the camera is
 * @param rule how many lights of each kind may stay lit
 * @returns what the culling did
 */
export function cullLevelLights(
  lights: readonly LevelLight[],
  cameraPosition: THREE.Vector3,
  rule: LightCullRule,
): LightCullResult {
  // The culling pass is eager — the game loop discards the result and lives
  // on the `visible` flags — but the per-light records are built only when
  // somebody reads them. The loop culls every frame, so building
  // {name, kind, distance} objects per light per frame was allocation churn
  // for a result nobody looked at. The decision (sorted order, distances,
  // kept flags) is snapshotted in parallel primitive arrays, because a
  // reader may read an older result after later culls have moved the flags
  // (the performance inspector does exactly that): rebuilding from
  // `visible` at read time would report the wrong cull. Names and kinds are
  // read from the entries when the records are built; nothing renames a
  // light or re-kinds it after collecting.
  const order = lights.map((_, index) => index);
  order.sort(
    (a, b) =>
      lights[a].position.distanceTo(cameraPosition) -
      lights[b].position.distanceTo(cameraPosition),
  );
  const distances: number[] = new Array(order.length);
  const keptFlags: boolean[] = new Array(order.length);
  let points = 0;
  let spots = 0;
  let keptCount = 0;

  for (let slot = 0; slot < order.length; slot++) {
    const entry = lights[order[slot]];
    distances[slot] = entry.position.distanceTo(cameraPosition);
    let kept = false;
    if (entry.kind === 'point' && points < rule.points) {
      points++;
      kept = true;
    } else if (entry.kind === 'spot' && spots < rule.spots) {
      spots++;
      kept = true;
    } else if (entry.kind === 'directional' || entry.kind === 'hemisphere') {
      // The moon and the fill are not places: they light every room.
      kept = true;
    }
    keptFlags[slot] = kept;
    if (kept) keptCount++;
  }

  // One slot is reserved for the nearest room practical. Practicals share
  // the point pool with nearer non-room lights (a lit candle beside the
  // camera, the flicker tube), so at the low preset the room the player is
  // standing in could lose its own lamp to three nearer points and read
  // torch-only. The order is sorted by distance, so the first practical
  // met is the nearest one; it approximates the practical of the room the
  // camera is inside (a through-wall neighbour can occasionally be nearer,
  // which still leaves a nearby room lit rather than none). If it was
  // crowded out, the farthest kept point gives its slot up: the count the
  // shader carries does not move.
  if (rule.points > 0) {
    let practicalSlot = -1;
    for (let slot = 0; slot < order.length; slot++) {
      const entry = lights[order[slot]];
      if (entry.kind === 'point' && entry.light.name.startsWith('level:practical:')) {
        practicalSlot = slot;
        break;
      }
    }
    if (practicalSlot >= 0 && !keptFlags[practicalSlot]) {
      for (let slot = order.length - 1; slot >= 0; slot--) {
        if (keptFlags[slot] && lights[order[slot]].kind === 'point') {
          keptFlags[slot] = false;
          keptFlags[practicalSlot] = true;
          break;
        }
      }
    }
  }

  for (let slot = 0; slot < order.length; slot++) {
    lights[order[slot]].light.visible = keptFlags[slot];
  }

  let records: {
    kept: LightCullResult['kept'];
    droppedByDistance: LightCullResult['droppedByDistance'];
  } | null = null;
  const buildRecords = (): NonNullable<typeof records> => {
    if (records !== null) return records;
    const kept: LightCullResult['kept'] = [];
    const droppedByDistance: LightCullResult['droppedByDistance'] = [];
    for (let slot = 0; slot < order.length; slot++) {
      const entry = lights[order[slot]];
      const record = {
        name: entry.light.name || entry.kind,
        kind: entry.kind,
        distance: distances[slot],
      };
      if (keptFlags[slot]) kept.push(record);
      else droppedByDistance.push(record);
    }
    records = { kept, droppedByDistance };
    return records;
  };

  return {
    get drawn() {
      return keptCount;
    },
    get dropped() {
      return order.length - keptCount;
    },
    get points() {
      return points;
    },
    get spots() {
      return spots;
    },
    get kept() {
      return buildRecords().kept;
    },
    get droppedByDistance() {
      return buildRecords().droppedByDistance;
    },
  };
}
