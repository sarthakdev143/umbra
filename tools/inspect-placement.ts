/**
 * The objective item: the place the contract names, and the place the game
 * puts it.
 *
 * A delivery contract - the bone, the urn, the relic, the keys - is finished
 * by finding an object in the building and carrying it out to the truck. The
 * contract has to say where that object is, the game has to put it exactly
 * there, and every machine in the room has to put it in the same place.
 *
 * The proof used to publish the place the object was carried TO. The proof
 * picks the object up and walks it to the van to show that it can be carried
 * out, and the object travels with the carrier, so the contract ended up
 * naming a room it had nothing to do with and putting the bone at the
 * truck - where the investigators start.
 *
 * These are the checks:
 *
 *   the contract names a room, and the object it publishes lies in that room
 *   the object the game places is at the published position
 *   the placement is out of the truck's reach, so the night is not over
 *     before the investigators have walked to it
 *   the object can still be carried out - that is what the proof is for
 *   the placement is the same for every machine that builds the contract
 *
 * Run it with: node tools/run-inspect.mjs tools/inspect-placement.ts
 */

import {
  clearOfProps,
  generateContract,
  roomAtHeight,
} from '../src/game/contracts/index.js';
import type { Contract } from '../src/game/contracts/index.js';
import { createObjectiveSystem } from '../src/game/objectives/index.js';
import type { ObjectiveContext } from '../src/game/objectives/index.js';
import { generateLevel } from '../src/game/level/index.js';
import { MAP_SPECS } from '../src/game/data/maps.js';
import type { MapSpec } from '../src/game/data/schema.js';
import type { LevelData } from '../src/game/level/types.js';
import type { PlayerId, PlayerState, Vec3 } from '../src/core/types.js';

const failures: string[] = [];

function check(label: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures.push(label);
}

/** The kinds of contract that carry an object out of the building. */
const DELIVERY_KINDS = ['bone', 'urn', 'relic', 'escape'] as const;

/** The investigator the checks walk about with. */
const CARRIER: PlayerId = 'placement-inspector';

/**
 * A delivery contract for a building, or null when none could be made.
 *
 * The contract is asked for by kind, because the kind is what decides
 * whether there is an object in the world at all.
 */
function deliveryContract(spec: MapSpec, seed: number): Contract | null {
  for (const objective of DELIVERY_KINDS) {
    const result = generateContract({
      seed,
      difficulty: 'medium',
      mapId: spec.id,
      objective,
      survivors: 4,
    });
    if (result.ok) return result.contract;
  }
  return null;
}

/** An investigator standing where the caller says. */
function playerAt(pos: Vec3): PlayerState {
  return {
    id: CARRIER,
    pos: { x: pos.x, y: pos.y, z: pos.z },
    yaw: 0,
    pitch: 0,
    crouch: false,
    sprint: false,
    sanity: 100,
    stamina: 100,
    flashlightOn: true,
    dead: false,
    carrying: null,
  };
}

/** The context the objective system is driven with: one carrier at the van. */
function carrierContext(level: LevelData, van: Vec3): ObjectiveContext {
  return {
    level,
    players: [playerAt(van)],
    dt: 1 / 60,
    time: 0,
    vanPos: van,
    ghostPos: null,
    ghostNear: () => false,
    random: () => 0.5,
    emit: () => {},
  };
}

/** A position, written out. */
function at(pos: Vec3): string {
  return `${pos.x.toFixed(2)},${pos.y.toFixed(2)},${pos.z.toFixed(2)}`;
}

/** True when two positions are the same place. */
function samePlace(a: Vec3 | undefined, b: Vec3 | undefined): boolean {
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

console.log(
  '\nThe objective item: where the contract says it is, and where the game puts it.',
);

{
  // The room the contract names, and the place it publishes.
  const problems: string[] = [];
  const placed: string[] = [];
  for (const spec of MAP_SPECS) {
    const contract = deliveryContract(spec, 20251214);
    if (!contract) {
      problems.push(spec.id + ': no delivery contract could be made');
      continue;
    }
    const item = contract.item;
    if (!item) {
      problems.push(spec.id + ': the contract has no object in the world');
      continue;
    }
    // The building the night is played in: the game builds it from the
    // contract's own seed, so this is the building the object is put in.
    const level = generateLevel(spec, contract.levelSeed);
    const named = level.rooms.find((room) => room.name === item.room);
    if (!named) {
      problems.push(
        spec.id +
          ': the contract names the ' +
          item.room +
          ', which the building does not have',
      );
      continue;
    }
    const inside =
      item.pos.x >= named.rect.minX &&
      item.pos.x <= named.rect.maxX &&
      item.pos.z >= named.rect.minZ &&
      item.pos.z <= named.rect.maxZ;
    if (!inside) {
      problems.push(
        spec.id +
          ': the ' +
          item.kind +
          ' is published at ' +
          at(item.pos) +
          ', outside the ' +
          item.room +
          ' (' +
          named.rect.minX +
          '..' +
          named.rect.maxX +
          ', ' +
          named.rect.minZ +
          '..' +
          named.rect.maxZ +
          ')',
      );
    }
    // The room the position is in has to be the room the contract names.
    const holding = roomAtHeight(level, item.pos);
    if (!holding || holding.name !== item.room) {
      problems.push(
        spec.id +
          ': the ' +
          item.kind +
          ' is published at ' +
          at(item.pos) +
          ', which is in the ' +
          (holding ? holding.name : 'no room') +
          ' and not the ' +
          item.room,
      );
    }
    placed.push(
      spec.id + ': ' + item.kind + ' in the ' + item.room + ' at ' + at(item.pos),
    );
  }
  check(
    'the contract publishes an object that lies in the room it names',
    problems.length === 0,
    problems.length === 0 ? 'all eight buildings' : problems.join('; '),
  );
  for (const line of placed) console.log('    ' + line);
}

{
  // The object is never placed inside a prop: a loose crate is throwable
  // and never gets a nav blocker, so a spot that is walkable can still be
  // inside the crate. The proof skips prop footprints, and this checks the
  // published placement over several seeds.
  const problems: string[] = [];
  const refused: string[] = [];
  const seeds = [20251214, 5000, 7919, 424242, 31337, 8080, 90909, 123456];
  let checked = 0;
  for (const spec of MAP_SPECS) {
    for (const seed of seeds) {
      for (const objective of DELIVERY_KINDS) {
        const result = generateContract({
          seed,
          difficulty: 'medium',
          mapId: spec.id,
          objective,
          survivors: 4,
        });
        if (!result.ok) {
          refused.push(
            spec.id + '/' + objective + '/' + seed + ': ' + result.refusal.reason,
          );
          continue;
        }
        if (!result.contract.item) continue;
        const item = result.contract.item;
        // The building the night is played in: each contract builds its own
        // from its own level seed.
        const level = generateLevel(spec, result.contract.levelSeed);
        const room = roomAtHeight(level, item.pos);
        if (!room) continue;
        checked++;
        if (!clearOfProps(level, room.floor, item.pos)) {
          problems.push(
            spec.id +
              '/' +
              objective +
              '/' +
              seed +
              ': the ' +
              item.kind +
              ' is placed inside a prop at ' +
              at(item.pos),
          );
        }
      }
    }
  }
  check(
    'the published object is never inside a prop footprint',
    problems.length === 0,
    problems.length === 0
      ? checked +
          ' placements across 8 buildings x ' +
          seeds.length +
          ' seeds x 4 objects'
      : problems.slice(0, 3).join('; '),
  );
  check(
    'no delivery contract is refused across the placement seed sweep',
    refused.length === 0,
    refused.length === 0
      ? MAP_SPECS.length * seeds.length * DELIVERY_KINDS.length +
          ' delivery contracts proved'
      : refused.slice(0, 3).join('; '),
  );
}

{
  // The game puts the object where the contract says, and the object is out
  // of the truck's reach, and it can still be carried out.
  const problems: string[] = [];
  for (const spec of MAP_SPECS) {
    const contract = deliveryContract(spec, 20251214);
    if (!contract || !contract.item) continue;
    const item = contract.item;
    const level = generateLevel(spec, contract.levelSeed);

    // What the game does: it spawns the object at the published place.
    const objectives = createObjectiveSystem();
    const spawned = objectives.spawn(item.kind, level, contract.seed, item.pos);
    if (!spawned) {
      problems.push(spec.id + ': the ' + item.kind + ' was not placed at all');
      continue;
    }
    if (!samePlace(spawned.pos, item.pos)) {
      problems.push(
        spec.id +
          ': the ' +
          item.kind +
          ' is placed at ' +
          at(spawned.pos) +
          ' and not at ' +
          at(item.pos),
      );
    }

    // The placement is out of the truck's reach: the carrier stands on the
    // spot, so the objective system can answer that itself.
    const picked = objectives.tryPickup(CARRIER, item.pos);
    if (!picked) {
      problems.push(
        spec.id + ': the ' + item.kind + ' could not be picked up where it was placed',
      );
      continue;
    }
    if (objectives.isDelivered(level.vanSpawn)) {
      problems.push(
        spec.id + ': the ' + item.kind + ' is lying within reach of the truck',
      );
      continue;
    }

    // And it can still be carried out: that is what the proof is for.
    objectives.update(1 / 60, carrierContext(level, level.vanSpawn));
    if (!objectives.isDelivered(level.vanSpawn)) {
      problems.push(
        spec.id + ': the ' + item.kind + ' could not be carried out to the truck',
      );
    }
  }
  check(
    "the object the game places is at the published position, out of the truck's reach, and can be carried out",
    problems.length === 0,
    problems.length === 0 ? 'all eight buildings' : problems.join('; '),
  );
}

{
  // Every machine in the room puts the bone in the same place: the contract
  // is a function of the seed, and the building is a function of the seed.
  const problems: string[] = [];
  for (const spec of MAP_SPECS) {
    const one = deliveryContract(spec, 20251214);
    const two = deliveryContract(spec, 20251214);
    if (!one || !two || !one.item || !two.item) {
      problems.push(spec.id + ': the contract could not be built twice');
      continue;
    }
    if (!samePlace(one.item.pos, two.item.pos) || one.item.room !== two.item.room) {
      problems.push(
        spec.id + ': two contracts from the same seed disagree about the object',
      );
    }
    if (one.levelSeed !== one.seed) {
      problems.push(
        spec.id +
          ': the contract is built from seed ' +
          one.levelSeed +
          ' and not from ' +
          one.seed,
      );
    }
    // The building the game builds from the contract's seed is the building
    // the contract was proved against.
    const played = generateLevel(spec, one.seed);
    const proved = generateLevel(spec, one.levelSeed);
    const roomInPlayed = roomAtHeight(played, one.item.pos);
    const roomInProved = roomAtHeight(proved, one.item.pos);
    if (!roomInPlayed || !roomInProved || roomInPlayed.name !== one.item.room) {
      problems.push(
        spec.id + ': the building the night is played in does not hold the object',
      );
    }
  }
  check(
    'every machine that builds the contract puts the object in the same place',
    problems.length === 0,
    problems.length === 0 ? 'all eight buildings' : problems.join('; '),
  );
}

{
  // The other kinds of contract have no object in the world, so there is
  // nothing for them to place wrongly.
  const problems: string[] = [];
  for (const spec of MAP_SPECS) {
    for (const objective of ['identify', 'photo', 'smudge'] as const) {
      const result = generateContract({
        seed: 20251214,
        difficulty: 'medium',
        mapId: spec.id,
        objective,
        survivors: 4,
      });
      if (!result.ok) continue;
      if (result.contract.item !== null) {
        problems.push(
          spec.id + '/' + objective + ': the contract has an object it does not need',
        );
      }
    }
  }
  check(
    'the contracts with no object in the world publish no object',
    problems.length === 0,
    problems.length === 0 ? 'the board, the camera and the smoke' : problems.join('; '),
  );
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('\nEvery placement check passed.');
