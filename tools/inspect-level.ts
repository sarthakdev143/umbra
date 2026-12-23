import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';

const spec = MAP_SPECS[0];
const seed = 20251214;
const level = generateLevel(spec, seed);

const boxes = level.colliders.map((c) => {
  const co = Math.abs(Math.cos(c.rotY));
  const si = Math.abs(Math.sin(c.rotY));
  const ex = c.half.x * co + c.half.z * si;
  const ez = c.half.x * si + c.half.z * co;
  return {
    min: { x: c.pos.x - ex, y: c.pos.y - c.half.y, z: c.pos.z - ez },
    max: { x: c.pos.x + ex, y: c.pos.y + c.half.y, z: c.pos.z + ez },
  };
});

function segT(from, to, box) {
  const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  let tmin = 0;
  let tmax = 1;
  const axes = [
    ['x', from.x, box.min.x],
    ['y', from.y, box.min.y],
    ['z', from.z, box.min.z],
  ];
  const maxes = [
    ['x', box.max.x, from.x],
    ['y', box.max.y, from.y],
    ['z', box.max.z, from.z],
  ];
  for (let i = 0; i < 3; i++) {
    const [axis, o, lo] = axes[i];
    const [axis2, hi, o2] = maxes[i];
    const dd = d[axis];
    if (Math.abs(dd) < 1e-8) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let t1 = (lo - o) / dd;
    let t2 = (hi - o) / dd;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
    void axis2;
    void o2;
  }
  return tmin;
}

/** The first hit distance, like PhysicsWorld.firstHitDistance. */
function firstHitDistance(from, to) {
  const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  if (len < 1e-4) return 0;
  let best = Infinity;
  for (const box of boxes) {
    const t = segT(from, to, box);
    if (t !== null && t < best) best = t;
  }
  return best === Infinity ? Infinity : best * len;
}

const nav = level.nav;
const cell = nav.cell;
function cellOf(x, z) {
  const cx = Math.max(
    0,
    Math.min(nav.width - 1, Math.floor((x - nav.origin.x) / cell)),
  );
  const cz = Math.max(
    0,
    Math.min(nav.depth - 1, Math.floor((z - nav.origin.z) / cell)),
  );
  return { cx, cz, walkable: !!nav.walkable[cz * nav.width + cx] };
}

const van = level.spawnPoints[0];
const EYE = 1.66;

// --- the new spawn: ground floor, walkable centre, nearest the van
const ground = level.rooms.filter((r) => r.floor === 0);
let spawnRoom = null;
let spawnD = Infinity;
for (const room of ground) {
  const d = Math.hypot(room.pos.x - van.x, room.pos.z - van.z);
  if (d >= spawnD) continue;
  if (!cellOf(room.pos.x, room.pos.z).walkable) continue;
  spawnD = d;
  spawnRoom = room;
}

const eye = { x: spawnRoom.pos.x, y: nav.origin.y + EYE, z: spawnRoom.pos.z };
const centre = {
  x: (level.bounds.min.x + level.bounds.max.x) / 2,
  z: (level.bounds.min.z + level.bounds.max.z) / 2,
};
const tcx = centre.x - eye.x;
const tcz = centre.z - eye.z;
const tcl = Math.hypot(tcx, tcz) || 1;

const REACH = 14;
const rows = [];
for (let i = 0; i < 48; i++) {
  const yaw = (i / 48) * Math.PI * 2;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const probe = { x: eye.x + fx * REACH, y: eye.y, z: eye.z + fz * REACH };
  const hit = firstHitDistance(eye, probe);
  const reach = Number.isFinite(hit) ? hit : REACH;
  const align = (fx * tcx + fz * tcz) / tcl;
  rows.push({
    yawDeg: Math.round((yaw * 180) / Math.PI),
    reach: Math.round(reach * 10) / 10,
    align: Math.round(align * 100) / 100,
    score: Math.round((reach + align * 2) * 100) / 100,
  });
}
rows.sort((a, b) => b.score - a.score);

const best = rows[0];
const yaw = (best.yawDeg * Math.PI) / 180;
const fx = -Math.sin(yaw);
const fz = -Math.cos(yaw);
// What the building is made of: the kinds of furniture it holds, and how many
// of them the ghost could pick up and throw.
const counts = new Map<string, number>();
for (const prop of level.props) {
  counts.set(prop.kind, (counts.get(prop.kind) ?? 0) + 1);
}
const THROWABLE = new Set([
  'ball',
  'bottle',
  'can',
  'plate',
  'book',
  'shoe',
  'cup',
  'pan',
]);
let throwables = 0;
for (const [kind, n] of counts) {
  if (THROWABLE.has(kind)) throwables += n;
}

console.log(
  JSON.stringify(
    {
      props: { total: level.props.length, throwables, kinds: counts.size },
      spawnRoom: {
        type: spawnRoom.type,
        x: spawnRoom.pos.x,
        z: spawnRoom.pos.z,
        size: spawnRoom.size.x + 'x' + spawnRoom.size.z,
        dToVan: Math.round(spawnD * 10) / 10,
      },
      eye,
      best,
      top5: rows.slice(0, 5),
      farEnd: {
        x: Math.round((eye.x + fx * best.reach) * 10) / 10,
        z: Math.round((eye.z + fz * best.reach) * 10) / 10,
      },
      roomAtFarEnd: level.rooms
        .filter(
          (r) =>
            Math.abs(r.pos.x - (eye.x + fx * best.reach)) < r.size.x / 2 &&
            Math.abs(r.pos.z - (eye.z + fz * best.reach)) < r.size.z / 2,
        )
        .map((r) => r.type + '/' + r.floor),
    },
    null,
    2,
  ),
);

/* ------------------------------------------------------------- the checks */

console.log('\nTHE CHECKS');

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}

// The investigator starts on the ground floor, in the room nearest the van,
// on a cell an investigator can stand on.
check(
  'the spawn is on the ground floor',
  spawnRoom.floor === 0,
  spawnRoom.type + ' on floor ' + spawnRoom.floor,
);
check('the spawn cell is walkable', cellOf(spawnRoom.pos.x, spawnRoom.pos.z).walkable);
check(
  'the spawn is near the van',
  spawnD <= 15,
  spawnD.toFixed(1) + ' m from the truck',
);
// The first frame looks down a sightline with room in it: the game never
// opens on a plaster surface.
check(
  'the first frame has room in it',
  best.reach >= 6,
  best.reach.toFixed(1) + ' m of sightline',
);
check(
  'the first frame looks into the building',
  best.align >= 0.3,
  'aligned ' + best.align.toFixed(2) + ' with the centre',
);
// The ghost throws what the building holds, so the building has to hold some.
check(
  'the building holds things to throw',
  throwables >= 1,
  throwables + ' of ' + level.props.length + ' props',
);

console.log('');
if (failures > 0) {
  console.error(failures + ' level check(s) failed.');
  process.exitCode = 1;
} else {
  console.log('Every level check passed.\n');
}
