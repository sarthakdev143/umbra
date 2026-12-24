/**
 * The ghost's line of sight, measured against the boxes a floor is made of.
 *
 * `hasLineOfSight` in src/game/ghosts/util.ts was a plan-view (XZ) test: it
 * asked whether the segment's footprint crossed a collider's footprint. Every
 * room sits on a floor slab that spans the whole room, so a pair of points
 * standing in the same room was always reported as blocked, and the ghost
 * could never see anyone on a generated level.
 *
 * The test threads Y through the segment-vs-box test, so the checks below
 * build the same boxes the level generator emits - a floor slab under baseY 0,
 * a full-height wall, a closed door - and ask the question both ways:
 *
 *   - two points at eye height over a floor slab see each other
 *   - a pair standing inside the slab does not, and a segment that climbs
 *     through the slab from below is stopped by it
 *   - a wall at eye height blocks; the same wall cleared overhead does not
 *   - a collider marked `occludes: false` never blocks
 *   - a closed door blocks at door height and is seen over the top of
 *   - an open door does not block
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-ghost-los.ts
 */

import { FLOOR_THICKNESS, WALL_HEIGHT } from '../src/game/level/rooms.js';
import { hasLineOfSight } from '../src/game/ghosts/util.js';
import type { BoxCollider, DoorDef } from '../src/game/data/schema.js';
import type { LevelData } from '../src/game/level/types.js';
import type { Vec3 } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

/** Eye height of a standing investigator, metres above the finished floor. */
const EYE = 1.6;

/** A box collider with its centre and half extents in world metres. */
function box(
  x: number,
  y: number,
  z: number,
  hx: number,
  hy: number,
  hz: number,
  extra: Partial<BoxCollider> = {},
): BoxCollider {
  return { pos: { x, y, z }, half: { x: hx, y: hy, z: hz }, rotY: 0, ...extra };
}

/** The floor slab the generator lays under a room whose baseY is 0. */
function floorSlab(): BoxCollider {
  return box(0, -FLOOR_THICKNESS / 2, 0, 6, FLOOR_THICKNESS / 2, 6, {
    surface: 'wood',
  });
}

/** A 10 m wide wall standing across x = 2 on the floor, `height` metres tall. */
function wall(height: number, extra: Partial<BoxCollider> = {}): BoxCollider {
  return box(2, height / 2, 0, 0.1, height / 2, 6, { surface: 'concrete', ...extra });
}

/** A door in a wall across the path, as buildDoor() publishes it. */
function door(open: boolean, pos: Vec3, height = 2.1): DoorDef {
  return { id: 'd1', pos, rotY: 0, width: 1, height, open };
}

/** A level carrying nothing but the colliders and doors a check needs. */
function makeLevel(colliders: BoxCollider[], doors: DoorDef[] = []): LevelData {
  return { colliders, doors } as unknown as LevelData;
}

/** Report a boolean against the expected value, with both points in the detail. */
function expectLos(
  label: string,
  level: LevelData,
  from: Vec3,
  to: Vec3,
  want: boolean,
): void {
  const got = hasLineOfSight(level, from, to);
  check(
    label,
    got === want,
    `from (${from.x}, ${from.y}, ${from.z}) to (${to.x}, ${to.y}, ${to.z}) — got ${got}, want ${want}`,
  );
}

/* ------------------------------------------------ floor slabs and eye height */

{
  const level = makeLevel([floorSlab()]);
  expectLos(
    'same-room pair at eye height sees over the floor slab',
    level,
    { x: 0, y: EYE, z: 0 },
    { x: 3, y: EYE, z: 0 },
    true,
  );
  expectLos(
    'a pair inside the slab, below the floor surface, is blocked',
    level,
    { x: 0, y: -FLOOR_THICKNESS / 2, z: 0 },
    { x: 3, y: -FLOOR_THICKNESS / 2, z: 0 },
    false,
  );
  expectLos(
    'a segment climbing through the slab from below is blocked',
    level,
    { x: 0, y: -0.6, z: 0 },
    { x: 0, y: EYE, z: 0 },
    false,
  );
}

/* ------------------------------------------------------------------- walls */

{
  const level = makeLevel([floorSlab(), wall(WALL_HEIGHT)]);
  expectLos(
    'a full-height wall blocks at eye height',
    level,
    { x: 0, y: EYE, z: 0 },
    { x: 4, y: EYE, z: 0 },
    false,
  );
}

{
  // A low partition, 1 m tall, cleared overhead at eye height.
  const level = makeLevel([floorSlab(), wall(1)]);
  expectLos(
    'a segment at eye height clears a 1 m wall',
    level,
    { x: 0, y: EYE, z: 0 },
    { x: 4, y: EYE, z: 0 },
    true,
  );
}

{
  const level = makeLevel([floorSlab(), wall(WALL_HEIGHT, { occludes: false })]);
  expectLos(
    'a collider marked occludes: false does not block',
    level,
    { x: 0, y: EYE, z: 0 },
    { x: 4, y: EYE, z: 0 },
    true,
  );
}

/* ------------------------------------------------------------------- doors */

{
  // Door pos.y is the floor level (buildDoor: baseY), the leaf rises `height`.
  const closed = makeLevel([], [door(false, { x: 0, y: 0, z: 2 })]);
  expectLos(
    'a closed door blocks at eye height',
    closed,
    { x: 0, y: EYE, z: 0 },
    { x: 0, y: EYE, z: 4 },
    false,
  );
  expectLos(
    'a closed door is seen over its top',
    closed,
    { x: 0, y: 2.5, z: 0 },
    { x: 0, y: 2.5, z: 4 },
    true,
  );

  const open = makeLevel([], [door(true, { x: 0, y: 0, z: 2 })]);
  expectLos(
    'an open door lets the sight line through',
    open,
    { x: 0, y: EYE, z: 0 },
    { x: 0, y: EYE, z: 4 },
    true,
  );
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const f of failures) console.error('  ' + f);
  process.exit(1);
}
