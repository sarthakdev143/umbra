/**
 * Walkable navigation grid and A* pathfinding.
 *
 * The level is rasterised into a 0.4 m grid per floor. Walls carve a one-cell
 * band out of the walkable space (doorways punch a gap in that band so closed
 * doors stay passable — the ghost opens them), furniture blocks its footprint,
 * and stairs link the floors together.
 */

import type { Vec3 } from '../../core/types';
import type { NavGrid } from '../data/schema';
import type { BuildingPlan, StairPlan } from './types';
import { CELL, FLOOR_HEIGHT } from './rooms';

export const NAV_CELL = 0.4;
/** How far a wall band reaches out from the wall centre line. */
const WALL_BAND = 0.4;
/** Extra clearance added around furniture so agents do not clip through it. */
const PROP_CLEARANCE = 0.12;

export interface NavBlocker {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Floor the blocker belongs to. Omit to block every floor. */
  floor?: number;
}

export interface NavBuildInput {
  plan: BuildingPlan;
  /** World-space footprints of furniture that must be walked around. */
  blockers?: NavBlocker[];
  /** Staircase geometry, used to link the floors. */
  stairs?: Array<{ plan: StairPlan; bottom: Vec3; top: Vec3; flight: Vec3[] }>;
  cell?: number;
}

export interface NavFloorLink {
  fromFloor: number;
  toFloor: number;
  bottom: Vec3;
  top: Vec3;
  flight: Vec3[];
}

export interface NavGridIndex {
  /** One grid per floor; they share origin and dimensions. */
  floors: NavGrid[];
  baseY: number[];
  links: NavFloorLink[];
}

/** Multi-floor information, keyed by the grid that generateLevel() hands out. */
const NAV_REGISTRY = new WeakMap<NavGrid, NavGridIndex>();

/* ------------------------------------------------------------------ grid */

function makeGrid(origin: Vec3, width: number, depth: number): NavGrid {
  return {
    cell: NAV_CELL,
    origin,
    width,
    depth,
    walkable: new Uint8Array(width * depth),
  };
}

/** Converts world XZ into grid cell coordinates (may be out of range). */
function worldToCell(grid: NavGrid, x: number, z: number): { cx: number; cz: number } {
  return {
    cx: Math.floor((x - grid.origin.x) / grid.cell),
    cz: Math.floor((z - grid.origin.z) / grid.cell),
  };
}

/** Converts grid cell coordinates back to world space (cell centre). */
export function cellToWorld(grid: NavGrid, cx: number, cz: number): Vec3 {
  return {
    x: grid.origin.x + (cx + 0.5) * grid.cell,
    y: grid.origin.y,
    z: grid.origin.z + (cz + 0.5) * grid.cell,
  };
}

/** True when the cell exists and is walkable. */
export function isWalkable(grid: NavGrid, cx: number, cz: number): boolean {
  if (cx < 0 || cz < 0 || cx >= grid.width || cz >= grid.depth) return false;
  return grid.walkable[cz * grid.width + cx] === 1;
}

/**
 * Nearest walkable cell to (cx, cz), scanning outward ring by ring.
 * Positions handed in from world space often land inside a wall band or under
 * furniture, and A* refuses those outright; this finds the cell just beside it.
 * Returns null when nothing walkable lies within maxR rings.
 */
function snapWalkable(
  grid: NavGrid,
  cx: number,
  cz: number,
  maxR = 8,
): { cx: number; cz: number } | null {
  if (isWalkable(grid, cx, cz)) return { cx, cz };
  for (let r = 1; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        if (isWalkable(grid, cx + dx, cz + dz)) return { cx: cx + dx, cz: cz + dz };
      }
    }
  }
  return null;
}

/* -------------------------------------------------------------- rasterise */

/** Layout cells of a stair shaft that are walkable on a given floor. */
function stairCellsForFloor(stair: StairPlan, floor: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const rows = stair.gz;
  if (floor === stair.fromFloor) {
    // Bottom landing: the first row of the shaft.
    for (let dx = 0; dx < stair.cellsX; dx++) out.push([stair.gx + dx, rows]);
  }
  if (floor === stair.toFloor) {
    // Top landing: the last row of the shaft.
    for (let dx = 0; dx < stair.cellsX; dx++)
      out.push([stair.gx + dx, rows + stair.cellsZ - 1]);
  }
  return out;
}

/**
 * Rasterises the plan into one navigation grid per floor and returns the
 * ground floor grid. Multi-floor routing is registered so findPath() can walk
 * between floors through the staircases.
 */
export function buildNavGrid(input: NavBuildInput): NavGrid {
  const { plan, blockers = [], stairs = [] } = input;
  const cell = input.cell ?? NAV_CELL;
  const perLayout = Math.round(CELL / cell);
  if (perLayout < 1) throw new Error('nav cell size larger than the layout cell');

  // Grid extent: the union of every occupied layout cell.
  let minGx = Infinity;
  let minGz = Infinity;
  let maxGx = -Infinity;
  let maxGz = -Infinity;
  for (const floor of plan.floors) {
    for (let gz = 0; gz < floor.depth; gz++) {
      for (let gx = 0; gx < floor.width; gx++) {
        if (floor.cells[gz * floor.width + gx] === 0) continue;
        minGx = Math.min(minGx, gx);
        maxGx = Math.max(maxGx, gx);
        minGz = Math.min(minGz, gz);
        maxGz = Math.max(maxGz, gz);
      }
    }
  }
  if (!Number.isFinite(minGx)) {
    minGx = 0;
    minGz = 0;
    maxGx = 1;
    maxGz = 1;
  }

  const origin: Vec3 = { x: minGx * CELL, y: 0, z: minGz * CELL };
  const width = (maxGx - minGx + 1) * perLayout;
  const depth = (maxGz - minGz + 1) * perLayout;

  const floors: NavGrid[] = [];
  const baseY: number[] = [];

  for (const floor of plan.floors) {
    const grid = makeGrid(origin, width, depth);
    floors.push(grid);
    baseY.push(floor.baseY);

    // 1. Mark the walkable region (rooms, corridors, stair landings).
    const region = new Uint8Array(width * depth);
    // The landings of this floor, kept apart from the rest of the region so
    // that furniture can be kept off them: they are the only way between the
    // floors, so a chair over one severs the building.
    const landing = new Uint8Array(width * depth);
    const markCell = (target: Uint8Array, gx: number, gz: number): void => {
      const cx0 = (gx - minGx) * perLayout;
      const cz0 = (gz - minGz) * perLayout;
      for (let dz = 0; dz < perLayout; dz++) {
        for (let dx = 0; dx < perLayout; dx++) {
          const cx = cx0 + dx;
          const cz = cz0 + dz;
          if (cx < 0 || cz < 0 || cx >= width || cz >= depth) continue;
          target[cz * width + cx] = 1;
        }
      }
    };

    for (let gz = 0; gz < floor.depth; gz++) {
      for (let gx = 0; gx < floor.width; gx++) {
        const idx = gz * floor.width + gx;
        if (floor.cells[idx] === 0) continue;
        markCell(region, gx, gz);
      }
    }
    for (const stair of plan.stairs) {
      for (const [gx, gz] of stairCellsForFloor(stair, floor.floor)) {
        markCell(region, gx, gz);
        markCell(landing, gx, gz);
      }
    }

    // 2. Carve the wall bands (doorways leave a gap).
    const blocked = new Uint8Array(width * depth);
    for (const run of plan.walls) {
      if (Math.round(run.baseY / FLOOR_HEIGHT) !== floor.floor) continue;
      const spans = run.openings.map((o) => ({
        min: run.start + o.offset - o.width / 2,
        max: run.start + o.offset + o.width / 2,
      }));
      const inOpening = (along: number): boolean => {
        for (const span of spans)
          if (along >= span.min && along <= span.max) return true;
        return false;
      };
      if (run.axis === 'z') {
        const cx0 = Math.floor((run.fixed - WALL_BAND - origin.x) / cell);
        const cx1 = Math.ceil((run.fixed + WALL_BAND - origin.x) / cell);
        const cz0 = Math.floor((run.start - origin.z) / cell);
        const cz1 = Math.ceil((run.end - origin.z) / cell);
        for (let cz = cz0; cz < cz1; cz++) {
          if (cz < 0 || cz >= depth) continue;
          for (let cx = cx0; cx < cx1; cx++) {
            if (cx < 0 || cx >= width) continue;
            const wx = origin.x + (cx + 0.5) * cell;
            const wz = origin.z + (cz + 0.5) * cell;
            if (Math.abs(wx - run.fixed) >= WALL_BAND) continue;
            if (inOpening(wz)) continue;
            blocked[cz * width + cx] = 1;
          }
        }
      } else {
        const cz0 = Math.floor((run.fixed - WALL_BAND - origin.z) / cell);
        const cz1 = Math.ceil((run.fixed + WALL_BAND - origin.z) / cell);
        const cx0 = Math.floor((run.start - origin.x) / cell);
        const cx1 = Math.ceil((run.end - origin.x) / cell);
        for (let cz = cz0; cz < cz1; cz++) {
          if (cz < 0 || cz >= depth) continue;
          for (let cx = cx0; cx < cx1; cx++) {
            if (cx < 0 || cx >= width) continue;
            const wx = origin.x + (cx + 0.5) * cell;
            const wz = origin.z + (cz + 0.5) * cell;
            if (Math.abs(wz - run.fixed) >= WALL_BAND) continue;
            if (inOpening(wx)) continue;
            blocked[cz * width + cx] = 1;
          }
        }
      }
    }

    // 3. Block furniture. Only the blockers that belong to this floor count,
    // otherwise upper floor furniture would sever the ground floor corridors.
    for (const blocker of blockers) {
      if (blocker.floor !== undefined && blocker.floor !== floor.floor) continue;
      const cx0 = Math.floor((blocker.minX - origin.x) / cell);
      const cx1 = Math.ceil((blocker.maxX - origin.x) / cell);
      const cz0 = Math.floor((blocker.minZ - origin.z) / cell);
      const cz1 = Math.ceil((blocker.maxZ - origin.z) / cell);
      for (let cz = cz0; cz < cz1; cz++) {
        if (cz < 0 || cz >= depth) continue;
        for (let cx = cx0; cx < cx1; cx++) {
          if (cx < 0 || cx >= width) continue;
          const wx = origin.x + (cx + 0.5) * cell;
          const wz = origin.z + (cz + 0.5) * cell;
          if (
            wx < blocker.minX ||
            wx > blocker.maxX ||
            wz < blocker.minZ ||
            wz > blocker.maxZ
          )
            continue;
          // A landing is the only way between the floors: furniture that
          // overlaps one would cut the building in two, so the landing wins.
          if (landing[cz * width + cx] === 1) continue;
          blocked[cz * width + cx] = 1;
        }
      }
    }

    for (let i = 0; i < region.length; i++) {
      grid.walkable[i] = region[i] === 1 && blocked[i] === 0 ? 1 : 0;
    }
  }

  const links: NavFloorLink[] = stairs.map((s) => ({
    fromFloor: s.plan.fromFloor,
    toFloor: s.plan.toFloor,
    bottom: s.bottom,
    top: s.top,
    flight: s.flight,
  }));

  const index: NavGridIndex = { floors, baseY, links };
  const primary = floors[0];
  if (!primary) {
    // Degenerate plan (no floors) — hand back an empty but valid grid.
    const empty = makeGrid(origin, 1, 1);
    NAV_REGISTRY.set(empty, index);
    return empty;
  }
  NAV_REGISTRY.set(primary, index);
  return primary;
}

/* --------------------------------------------------------------- pathing */

class BinaryHeap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    this.items.push(item);
    this.keys.push(key);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= this.keys[i]) break;
      this.swap(parent, i);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0];
    const lastItem = this.items.pop() as number;
    const lastKey = this.keys.pop() as number;
    if (this.items.length > 0) {
      this.items[0] = lastItem;
      this.keys[0] = lastKey;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < this.items.length && this.keys[l] < this.keys[smallest]) smallest = l;
        if (r < this.items.length && this.keys[r] < this.keys[smallest]) smallest = r;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const ti = this.items[a];
    this.items[a] = this.items[b];
    this.items[b] = ti;
    const tk = this.keys[a];
    this.keys[a] = this.keys[b];
    this.keys[b] = tk;
  }
}

const SQRT2 = Math.SQRT2;

function octile(dx: number, dz: number): number {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  return ax > az ? ax + (SQRT2 - 1) * az : az + (SQRT2 - 1) * ax;
}

/** A* over a single grid. Returns the cell indices of the path, or null. */
function astar(
  grid: NavGrid,
  startCx: number,
  startCz: number,
  goalCx: number,
  goalCz: number,
): number[] | null {
  if (!isWalkable(grid, startCx, startCz) || !isWalkable(grid, goalCx, goalCz))
    return null;
  const total = grid.width * grid.depth;
  const gScore = new Float32Array(total).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const startIdx = startCz * grid.width + startCx;
  const goalIdx = goalCz * grid.width + goalCx;
  gScore[startIdx] = 0;

  const open = new BinaryHeap();
  open.push(startIdx, octile(goalCx - startCx, goalCz - startCz));

  while (open.size > 0) {
    const current = open.pop();
    if (current === goalIdx) {
      const path: number[] = [];
      let cur = current;
      while (cur !== -1) {
        path.push(cur);
        cur = cameFrom[cur];
      }
      path.reverse();
      return path;
    }
    if (closed[current] === 1) continue;
    closed[current] = 1;

    const cx = current % grid.width;
    const cz = Math.floor(current / grid.width);
    const g = gScore[current];

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (!isWalkable(grid, nx, nz)) continue;
        if (dx !== 0 && dz !== 0) {
          // No corner cutting: both orthogonal neighbours must be open.
          if (!isWalkable(grid, cx + dx, cz)) continue;
          if (!isWalkable(grid, cx, cz + dz)) continue;
        }
        const nIdx = nz * grid.width + nx;
        if (closed[nIdx] === 1) continue;
        const step = dx !== 0 && dz !== 0 ? SQRT2 : 1;
        const tentative = g + step;
        if (tentative >= gScore[nIdx]) continue;
        gScore[nIdx] = tentative;
        cameFrom[nIdx] = current;
        open.push(nIdx, tentative + octile(goalCx - nx, goalCz - nz));
      }
    }
  }
  return null;
}

/** True when a straight line between two cells stays on walkable ground. */
function lineOfSight(
  grid: NavGrid,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  let x = ax;
  let z = az;
  const dx = Math.abs(bx - ax);
  const dz = Math.abs(bz - az);
  const sx = ax < bx ? 1 : -1;
  const sz = az < bz ? 1 : -1;
  let err = dx - dz;
  let guard = 0;
  while (guard++ < 4096) {
    if (!isWalkable(grid, x, z)) return false;
    if (x === bx && z === bz) return true;
    const e2 = 2 * err;
    let moved = false;
    if (e2 > -dz) {
      err -= dz;
      x += sx;
      moved = true;
    }
    if (e2 < dx) {
      err += dx;
      z += sz;
      moved = true;
    }
    if (!moved) return false;
  }
  return false;
}

/** Removes redundant waypoints by string-pulling along walkable ground. */
function smoothPath(grid: NavGrid, cells: number[]): number[] {
  if (cells.length <= 2) return cells;
  const out: number[] = [cells[0]];
  let anchor = 0;
  for (let i = 2; i < cells.length; i++) {
    const a = cells[anchor];
    const b = cells[i];
    const ax = a % grid.width;
    const az = Math.floor(a / grid.width);
    const bx = b % grid.width;
    const bz = Math.floor(b / grid.width);
    if (!lineOfSight(grid, ax, az, bx, bz)) {
      out.push(cells[i - 1]);
      anchor = i - 1;
    }
  }
  out.push(cells[cells.length - 1]);
  return out;
}

/** Finds the floor whose level a world Y belongs to. */
function floorForY(index: NavGridIndex, y: number): number {
  const first = index.baseY[0] ?? 0;
  const f = Math.round((y - first) / FLOOR_HEIGHT);
  return Math.max(0, Math.min(index.floors.length - 1, f));
}

/**
 * Returns the navigation grid for a given floor. The grid handed out by
 * generateLevel() is the ground floor; this reaches the upper floors.
 */
export function getFloorNavGrid(nav: NavGrid, floor: number): NavGrid {
  const index = NAV_REGISTRY.get(nav);
  if (!index || index.floors.length === 0) return nav;
  const f = Math.max(0, Math.min(index.floors.length - 1, Math.floor(floor)));
  return index.floors[f];
}

/**
 * Finds a walkable route between two world positions.
 * Returns world-space waypoints, or null when no route exists.
 */
export function findPath(nav: NavGrid, from: Vec3, to: Vec3): Vec3[] | null {
  const index = NAV_REGISTRY.get(nav);
  if (!index) {
    // Standalone grid: plan on the ground floor only.
    const fromCell = worldToCell(nav, from.x, from.z);
    const toCell = worldToCell(nav, to.x, to.z);
    const s = snapWalkable(nav, fromCell.cx, fromCell.cz);
    const g = snapWalkable(nav, toCell.cx, toCell.cz);
    if (!s || !g) return null;
    const cells = astar(nav, s.cx, s.cz, g.cx, g.cz);
    if (!cells) return null;
    return smoothPath(nav, cells).map((idx) => {
      const p = cellToWorld(nav, idx % nav.width, Math.floor(idx / nav.width));
      return { x: p.x, y: from.y, z: p.z };
    });
  }

  const fromFloor = floorForY(index, from.y);
  const toFloor = floorForY(index, to.y);

  if (fromFloor === toFloor) {
    const grid = index.floors[fromFloor];
    const fromCell = worldToCell(grid, from.x, from.z);
    const toCell = worldToCell(grid, to.x, to.z);
    const s = snapWalkable(grid, fromCell.cx, fromCell.cz);
    const g = snapWalkable(grid, toCell.cx, toCell.cz);
    if (!s || !g) return null;
    const cells = astar(grid, s.cx, s.cz, g.cx, g.cz);
    if (!cells) return null;
    return smoothPath(grid, cells).map((idx) => {
      const p = cellToWorld(grid, idx % grid.width, Math.floor(idx / grid.width));
      return { x: p.x, y: from.y, z: p.z };
    });
  }

  // Different floors: walk to the stair, ride it, then walk to the target.
  const waypoints: Vec3[] = [];
  const gridTo = index.floors[toFloor];
  const toCell = worldToCell(gridTo, to.x, to.z);
  const g = snapWalkable(gridTo, toCell.cx, toCell.cz);
  if (!g) return null;

  const step = fromFloor < toFloor ? 1 : -1;
  let currentFloor = fromFloor;
  let anchor: Vec3 = from;

  while (currentFloor !== toFloor) {
    const link = index.links.find(
      (l) => l.fromFloor === currentFloor && l.toFloor === currentFloor + step,
    );
    if (!link) return null;
    const grid = index.floors[currentFloor];
    const entry = step > 0 ? link.bottom : link.top;
    const exit = step > 0 ? link.top : link.bottom;

    const anchorCell = worldToCell(grid, anchor.x, anchor.z);
    const entryCell = worldToCell(grid, entry.x, entry.z);
    const a = snapWalkable(grid, anchorCell.cx, anchorCell.cz);
    const b = snapWalkable(grid, entryCell.cx, entryCell.cz);
    if (!a || !b) return null;
    const cells = astar(grid, a.cx, a.cz, b.cx, b.cz);
    if (!cells) return null;
    const smoothed = smoothPath(grid, cells);
    for (let i = 0; i < smoothed.length; i++) {
      const p = cellToWorld(
        grid,
        smoothed[i] % grid.width,
        Math.floor(smoothed[i] / grid.width),
      );
      waypoints.push({ x: p.x, y: anchor.y, z: p.z });
    }
    // The flight itself.
    const flight = step > 0 ? link.flight : [...link.flight].reverse();
    for (const point of flight) waypoints.push({ x: point.x, y: point.y, z: point.z });
    waypoints.push({ x: exit.x, y: exit.y, z: exit.z });

    anchor = exit;
    currentFloor += step;
  }

  const lastGrid = index.floors[toFloor];
  const lastCell = worldToCell(lastGrid, anchor.x, anchor.z);
  const a = snapWalkable(lastGrid, lastCell.cx, lastCell.cz);
  if (!a) return null;
  const cells = astar(lastGrid, a.cx, a.cz, g.cx, g.cz);
  if (!cells) return null;
  const smoothed = smoothPath(lastGrid, cells);
  for (let i = 0; i < smoothed.length; i++) {
    const p = cellToWorld(
      lastGrid,
      smoothed[i] % lastGrid.width,
      Math.floor(smoothed[i] / lastGrid.width),
    );
    waypoints.push({ x: p.x, y: to.y, z: p.z });
  }

  return waypoints;
}
