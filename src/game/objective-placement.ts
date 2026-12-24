/**
 * The objective-item placement, moved out of main.ts.
 *
 * The host hands in its state and sinks by view on each call, so this module
 * owns the published placement read, the objective system build, the
 * bone/urn/relic/escape gate, the solo-only contract fallback and the item's
 * spawn into the scene, and needs nothing back from main.ts.
 *
 * The placement is the host's: the contract the host proved says where the
 * item goes, and the room was told, so the bone stands in the same place on
 * every machine. In multiplayer (a session exists) a missing placement is
 * never regenerated locally: local inputs can diverge from the host's, so
 * warn loudly and skip the item this pass - an absent item beats a
 * wrong-place item. Regenerating via contractOf is solo-only (no session).
 */

import type { Vec3 } from '../core/types';
import { contractOf, placementFor, type ContractPublishView } from './contract-publish';
import type { ObjectiveKind } from './match';

/** The objective item as far as placement reads it. */
export interface PlacementObjectiveItem {
  readonly mesh?: unknown;
}

/** The objective system slice placement builds and spawns in. */
export interface PlacementObjectives {
  spawn(
    kind: string,
    level: unknown,
    seed: number,
    place?: Vec3,
  ): PlacementObjectiveItem | null;
}

/** The objective factory slice placement asks for the night's system. */
export interface PlacementObjectiveFactory {
  createObjectiveSystem(): PlacementObjectives;
}

/** The scene sink a spawned item's mesh is added to. */
export interface PlacementScene {
  add(object: never): void;
}

/** The host state and sinks placing the objective item reads or writes. */
export interface ObjectivePlacementView {
  /** The contract publication state shared with the match entry. */
  contractPublish(): ContractPublishView;
  /** The objective system currently held. */
  objectives(): PlacementObjectives | null | undefined;
  /** Store the freshly built objective system, or clear it. */
  setObjectives(objectives: PlacementObjectives | null): void;
  /** The objective factory, loaded at runtime; null until then. */
  objectiveFactory(): PlacementObjectiveFactory | null | undefined;
  /** The chosen objective kind, used when the room published none. */
  objectiveKind(): ObjectiveKind;
  /** The room session, when a room is open. */
  session(): object | null | undefined;
  /** The building the item stands in. */
  level(): unknown;
  /** The scene sink, when the renderer is up. */
  scene(): PlacementScene | null | undefined;
}

/**
 * Place the objective item, if this contract needs one.
 *
 * @param view the host state and sinks the placement reads or writes
 * @param mapId the building the night is played in
 * @param seed the seed the night was built from
 */
export function placeObjectiveItem(
  view: ObjectivePlacementView,
  mapId: string,
  seed: number,
): void {
  const contractPublish = view.contractPublish();
  const published = placementFor(contractPublish, mapId, seed);
  const kind = (published?.objective ?? view.objectiveKind()) as ObjectiveKind;
  const factory = view.objectiveFactory();
  view.setObjectives(factory ? factory.createObjectiveSystem() : null);
  const objectives = view.objectives();
  if (
    objectives &&
    (kind === 'bone' || kind === 'urn' || kind === 'relic' || kind === 'escape')
  ) {
    // The contract says where the item goes: the generator put it in a room
    // the investigators can walk to, so the objective can be finished.
    const publishedPos = published?.item?.pos;
    const place =
      publishedPos ??
      (!view.session()
        ? contractOf(contractPublish, mapId, seed)?.item?.pos
        : undefined);
    if (!place && view.session()) {
      console.warn(
        '[main] host contract carried no objective-item placement for ' +
          kind +
          '; skipping item spawn rather than regenerating locally and diverging from the host',
      );
    } else {
      const item = objectives.spawn(kind, view.level(), seed, place);
      const mesh = item?.mesh as { isObject3D?: boolean } | undefined;
      if (mesh && mesh.isObject3D) view.scene()?.add(mesh as never);
    }
  }
}
