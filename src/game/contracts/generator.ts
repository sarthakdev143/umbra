/**
 * The contract generator.
 *
 * A contract is a promise: this building, this ghost, this tier, this
 * objective, this money. The generator builds the whole promise at once and
 * refuses to hand over one it cannot stand behind.
 *
 * HOW IT PICKS
 *
 * The caller says what it knows - the tier, and maybe the building, the ghost
 * and the kind of contract - and the generator fills in the rest and checks
 * every combination it tries. Whatever it is left free to choose, it chooses
 * from the tier's pool of contracts, from the map table and from the ghost
 * roster, and it prefers a ghost that has a room of its own in the building
 * it was given.
 *
 * WHY IT REFUSES
 *
 * A combination that cannot be made honest is never returned. The refusal
 * says which proof failed and why, in words the caller can show: the item
 * could not be reached, the reading cannot be produced in that building, the
 * board cannot name that ghost, or another ghost fits the same readings.
 * A generator that hands back a contract nobody can finish is worse than no
 * generator at all.
 *
 * THE PROOFS
 *
 *   finishable  the objective can be completed in this building
 *   solvable    the readings name this ghost and no other one, and a reading
 *               that lies can never rule it out
 *   hauntable   the ghost has a room of its own here; a building with none
 *               of the ghost's rooms refuses the combination
 *   paid        the award is exactly what the rules pay for this night
 */

import { Rng, hashSeed } from '../../core/rng.js';
import type { Difficulty } from '../../core/types.js';
import { GHOST_ROSTER } from '../data/ghosts.js';
import { MAP_SPECS, getMap } from '../data/maps.js';
import type { GhostDef, MapSpec } from '../data/schema.js';
import { consistentGhosts, identifyGhost, narrowGhosts } from '../deduction.js';
import {
  isPreferredRoom,
  ownRoomTypes,
  preferredRoomTypes,
} from '../ghosts/behaviours.js';
import { generateLevel } from '../level/index.js';
import type { LevelData } from '../level/types.js';
import { objectivePool } from '../match.js';
import { objectiveRule } from '../objectives/rules.js';
import type { ObjectiveKind } from '../objectives/rules.js';
import { TEAM_SIZE, contractOutcomeReward, contractReward } from '../rules/reward.js';
import { tierFor } from '../rules/difficulty.js';
import { proveFinishable } from './finishing.js';
import {
  identifyingReadings,
  obtainableReadings,
  readingObstacles,
  toolsForReadings,
} from './readings.js';
import type {
  Contract,
  ContractProof,
  ContractRefusal,
  ContractResult,
} from './types.js';

/** What the caller knows about the night it wants. */
export interface ContractRequest {
  /** The seed the night is built from. */
  seed: number;
  /** The tier the night is played on. */
  difficulty: Difficulty;
  /** The building. Left open, the generator picks one. */
  mapId?: string;
  /** The ghost that is in the building. Left open, the generator picks one. */
  ghostId?: string;
  /** The kind of contract. Left open, the generator picks one from the tier. */
  objective?: ObjectiveKind;
  /** How many investigators are standing at the end of the night. */
  survivors?: number;
  /** The seed the building is built from. Defaults to the contract seed. */
  levelSeed?: number;
  /** A building the caller has already built, for the map it names. */
  level?: LevelData;
}

/** How the generator goes about it. */
export interface ContractOptions {
  /** How many combinations to try before it gives up. */
  maxAttempts?: number;
}

/** The default number of combinations tried. */
const DEFAULT_ATTEMPTS = 96;

/**
 * The buildings the generator has already made.
 *
 * A contract is checked against the real building, so the generator needs
 * one. Making the same building twice for two contracts would be wasteful,
 * so they are kept - a few at a time, because a building holds meshes.
 */
const LEVELS = new Map<string, LevelData>();

/** How many buildings are kept at once. */
const LEVEL_LIMIT = 12;

/** Empty the cache of generated buildings. */
export function clearContractLevels(): void {
  LEVELS.clear();
}

/**
 * The building for a map and a seed, made once and kept.
 */
function levelFor(spec: MapSpec, seed: number): LevelData {
  const key = spec.id + ':' + seed;
  const cached = LEVELS.get(key);
  if (cached) return cached;
  const level = generateLevel(spec, seed);
  LEVELS.set(key, level);
  if (LEVELS.size > LEVEL_LIMIT) {
    const oldest = LEVELS.keys().next().value;
    if (oldest !== undefined) LEVELS.delete(oldest);
  }
  return level;
}

/**
 * Build a whole contract, and refuse to build one that cannot be kept.
 *
 * The caller says what it knows; the generator fills in the rest and returns
 * either a contract with its four proofs attached, or a refusal with the
 * reason.
 */
export function generateContract(
  request: ContractRequest,
  options: ContractOptions = {},
): ContractResult {
  const survivors = request.survivors ?? TEAM_SIZE;
  const levelSeed = request.levelSeed ?? request.seed;
  const pool = objectivePool(request.difficulty);

  if (request.objective && !pool.includes(request.objective)) {
    return refuse({
      code: 'objective-not-offered',
      reason:
        'the ' +
        request.difficulty +
        ' tier does not offer a ' +
        request.objective +
        ' contract',
      mapId: request.mapId ?? null,
      difficulty: request.difficulty,
      ghostId: request.ghostId ?? null,
      objective: request.objective,
    });
  }

  let map: MapSpec | null = null;
  if (request.mapId) {
    map = getMap(request.mapId) ?? null;
    if (!map) {
      return refuse({
        code: 'unknown-map',
        reason: 'there is no building called ' + request.mapId,
        mapId: request.mapId,
        difficulty: request.difficulty,
        ghostId: request.ghostId ?? null,
        objective: request.objective ?? null,
      });
    }
  }

  let ghost: GhostDef | null = null;
  if (request.ghostId) {
    ghost = GHOST_ROSTER.find((entry) => entry.id === request.ghostId) ?? null;
    if (!ghost) {
      return refuse({
        code: 'unknown-ghost',
        reason: 'there is no ghost called ' + request.ghostId,
        mapId: request.mapId ?? null,
        difficulty: request.difficulty,
        ghostId: request.ghostId,
        objective: request.objective ?? null,
      });
    }
  }

  const objectives = request.objective
    ? [request.objective]
    : shuffle(pool, request.seed, 'objective');
  const maps = map ? [map] : shuffle(MAP_SPECS, request.seed, 'map');
  const ghosts = ghost ? [ghost] : shuffle(GHOST_ROSTER, request.seed, 'ghost');

  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_ATTEMPTS);
  let attempts = 0;
  let firstRefusal: ContractRefusal | null = null;
  const refused: ContractRefusal[] = [];

  for (const objective of objectives) {
    if (attempts >= maxAttempts) break;
    for (const spec of maps) {
      if (attempts >= maxAttempts) break;
      // A ghost that has a room of its own in this building comes first: it
      // is the better contract, and the caller can always ask for the other.
      for (const candidate of orderedGhosts(ghosts, spec)) {
        if (attempts >= maxAttempts) break;
        attempts++;
        const level =
          request.level && request.mapId === spec.id
            ? request.level
            : levelFor(spec, levelSeed);
        const result = buildContract({
          request,
          spec,
          ghost: candidate,
          objective,
          level,
          survivors,
          levelSeed,
        });
        if (result.ok) return { ok: true, contract: result.contract, refused };
        refused.push(result.refusal);
        if (!firstRefusal) firstRefusal = result.refusal;
      }
    }
  }

  if (firstRefusal) return { ok: false, refusal: firstRefusal, refused };
  return refuse({
    code: 'no-honest-combination',
    reason:
      'no combination of building, ghost and contract could be made honest on the ' +
      request.difficulty +
      ' tier',
    mapId: request.mapId ?? null,
    difficulty: request.difficulty,
    ghostId: request.ghostId ?? null,
    objective: request.objective ?? null,
  });
}

/**
 * The ghosts that haunt this building first, the rest after them.
 *
 * This asks a different question from the hauntable proof below: not
 * "where does this ghost haunt", but "which ghosts belong here by their
 * own nature". A ghost whose own rooms are in this building belongs here;
 * the building's own rooms are what every ghost in it haunts, so they
 * cannot answer this one.
 */
function orderedGhosts(ghosts: readonly GhostDef[], spec: MapSpec): GhostDef[] {
  const types = new Set(spec.rooms.map((room) => room.type));
  const haunting: GhostDef[] = [];
  const others: GhostDef[] = [];
  for (const ghost of ghosts) {
    const preferred = ownRoomTypes(ghost);
    if (preferred.some((room) => types.has(room))) haunting.push(ghost);
    else others.push(ghost);
  }
  return haunting.concat(others);
}

/**
 * A list in a shuffled order, so two contracts with the same seed are the
 * same contract and two contracts with different seeds are not.
 */
function shuffle<T>(items: readonly T[], seed: number, salt: string): T[] {
  const rng = new Rng((seed ^ hashSeed(salt)) >>> 0);
  return rng.shuffle(items.slice());
}

/**
 * Build one contract and prove it.
 */
function buildContract(input: {
  request: ContractRequest;
  spec: MapSpec;
  ghost: GhostDef;
  objective: ObjectiveKind;
  level: LevelData;
  survivors: number;
  levelSeed: number;
}): ContractResult {
  const { request, spec, ghost, objective, level, survivors } = input;
  const identifying = identifyingReadings(ghost);
  const obtainable = obtainableReadings(level, ghost.evidence, ghost);
  const proofs: ContractProof[] = [];

  /* ---------------------------------------------------------- finishable */
  const finish = proveFinishable({
    kind: objective,
    difficulty: request.difficulty,
    level,
    seed: request.seed,
    ghost,
    readings: identifying,
  });
  proofs.push({ id: 'finishable', ok: finish.ok, detail: finish.detail });
  if (!finish.ok) {
    return refuse({
      code: finish.code ?? 'no-honest-combination',
      reason: finish.detail,
      mapId: spec.id,
      difficulty: request.difficulty,
      ghostId: ghost.id,
      objective,
    });
  }

  /* ------------------------------------------------------------ solvable */
  const named = identifyGhost(GHOST_ROSTER, identifying);
  const consistent = consistentGhosts(GHOST_ROSTER, identifying);
  let solvable = named !== null && named.id === ghost.id && consistent.length === 1;
  let solvableDetail =
    'the board names the ' +
    ghost.name +
    ' from ' +
    identifying.join(', ') +
    ', and no other ghost fits those readings';

  if (solvable) {
    // A tier that lies may make one of the readings unreliable. An
    // unreliable reading is left out of every ruling, so it must never be
    // able to rule the ghost that is in the building out of the contract.
    for (let mask = 0; mask < 1 << identifying.length; mask++) {
      const entries = identifying.map((reading, index) => ({
        evidence: reading,
        unreliable: (mask & (1 << index)) !== 0,
      }));
      const candidates = narrowGhosts(GHOST_ROSTER, entries);
      if (!candidates.some((candidate) => candidate.id === ghost.id)) {
        solvable = false;
        solvableDetail =
          'a reading that lies could rule the ' + ghost.name + ' out of the contract';
        break;
      }
    }
  } else if (!named) {
    solvableDetail =
      'the board cannot name the ' +
      ghost.name +
      ' from ' +
      identifying.join(', ') +
      ': ' +
      consistent.length +
      ' ghosts fit those readings';
  } else {
    solvableDetail = 'the board names the ' + named.name + ', not the ' + ghost.name;
  }
  proofs.push({ id: 'solvable', ok: solvable, detail: solvableDetail });
  if (!solvable) {
    return refuse({
      code: named && named.id !== ghost.id ? 'another-ghost-fits' : 'board-cannot-name',
      reason: solvableDetail,
      mapId: spec.id,
      difficulty: request.difficulty,
      ghostId: ghost.id,
      objective,
    });
  }

  /* ----------------------------------------------------------- hauntable */
  // The one rule, asked the same way the game asks it: the building's own
  // rooms are where its ghost haunts, and the ghost's own rooms are the
  // answer when the building names none.
  const preferred = preferredRoomTypes(ghost, spec.activityRooms);
  const matches = level.rooms.filter((room) =>
    isPreferredRoom(ghost, room.type, spec.activityRooms),
  );
  const hauntRoom = matches[0]?.type ?? null;
  const hauntNote = hauntRoom
    ? null
    : 'The ' +
      ghost.name +
      ' has no room of its own in this building - it prefers ' +
      preferred.join(', ') +
      ' - so it will haunt whatever it finds.';
  const hauntable = matches.length > 0;
  proofs.push({
    id: 'hauntable',
    ok: hauntable,
    detail: hauntRoom
      ? 'the ' + ghost.name + ' haunts the ' + hauntRoom
      : (hauntNote ?? ''),
  });
  if (!hauntable) {
    return refuse({
      code: 'no-honest-combination',
      reason:
        hauntNote ?? 'the ' + ghost.name + ' has no room of its own in this building',
      mapId: spec.id,
      difficulty: request.difficulty,
      ghostId: ghost.id,
      objective,
    });
  }

  /* ---------------------------------------------------------------- paid */
  const award = contractReward(
    request.difficulty,
    objective,
    ghost.difficulty,
    true,
    survivors,
  );
  const settlement = contractOutcomeReward(
    'win',
    request.difficulty,
    objective,
    ghost.difficulty,
    survivors,
  );
  const sum =
    award.base + award.difficulty + award.objective + award.ghost + award.survival;
  const paid = award.total === sum && award.total === settlement.total;
  proofs.push({
    id: 'paid',
    ok: paid,
    detail: paid
      ? 'the award is the ' +
        award.total +
        ' dollars the rules pay for a ' +
        request.difficulty +
        ' ' +
        objective +
        ' contract'
      : 'the award is not the award the rules pay',
  });
  if (!paid) {
    return refuse({
      code: 'award-mismatch',
      reason: 'the award is not the award the rules pay for this night',
      mapId: spec.id,
      difficulty: request.difficulty,
      ghostId: ghost.id,
      objective,
    });
  }

  const obstacles = readingObstacles(level, ghost.evidence, ghost);
  const contract: Contract = {
    id:
      spec.id +
      ':' +
      request.difficulty +
      ':' +
      objective +
      ':' +
      ghost.id +
      ':' +
      request.seed,
    seed: request.seed,
    levelSeed: input.levelSeed,
    mapId: spec.id,
    mapName: spec.name,
    difficulty: request.difficulty,
    tier: tierFor(request.difficulty),
    objective,
    objectiveLabel: objectiveRule(objective).label,
    ghostId: ghost.id,
    ghostName: ghost.name,
    ghostDifficulty: ghost.difficulty,
    evidence: ghost.evidence.slice(),
    identifying,
    obtainable,
    requiredTools: toolsForReadings(identifying),
    hauntRoom,
    hauntNote,
    award,
    survivors,
    item: finish.item,
    proofs,
  };

  // The readings the building cannot produce are not hidden: the contract
  // says which ones they are.
  if (obstacles.length > 0) {
    contract.readingNote =
      'This building cannot produce ' +
      obstacles.map((entry) => entry.reading).join(', ') +
      '.';
  }

  return { ok: true, contract, refused: [] };
}

/**
 * A refusal, with the reason in plain words.
 */
function refuse(refusal: ContractRefusal): ContractResult {
  return { ok: false, refusal, refused: [] };
}
