/**
 * Umbra — the floor plan.
 *
 * The plan is drawn from the level's own rooms and doorways, so it is the
 * building and not a picture of one: the same rectangles the generator
 * placed, the same doors, the same walls. It is the one screen that tells an
 * investigator where they are and where the truck is.
 *
 * It is drawn from above in two dimensions, on a canvas, with the player
 * drawn as an arrow that points where they are looking.
 *
 * Depends only on the DOM lib and the level's types.
 */

import type { Vec3 } from '../core/types';
import type { PlanStair } from '../game/level/types.js';
import { t } from '../game/text/index.js';

/** A room, as the plan needs it. */
export interface PlanRoom {
  /** Room archetype id, e.g. 'kitchen'. */
  type: string;
  /** Human readable label. */
  name: string;
  /** Zero based floor index. */
  floor: number;
  /** The height of the room's floor. */
  baseY: number;
  /** The room's footprint on the floor plane. */
  rect: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/** A doorway, as the plan needs it. */
export interface PlanDoor {
  pos: Vec3;
  rotY: number;
  width: number;
  open: boolean;
}

/** The walkable grid the corridors are drawn from. */
export interface PlanNav {
  /** The size of a cell, in metres. */
  cell: number;
  /** The world position of the grid's corner. */
  origin: { x: number; y: number; z: number };
  width: number;
  depth: number;
  /** One byte per cell: 1 when the cell can be walked on. */
  walkable: Uint8Array;
}

/** The part of a level the plan is drawn from. */
export interface PlanLevel {
  rooms: PlanRoom[];
  doors: PlanDoor[];
  vanSpawn: Vec3;
  /** The walkable grid of each floor, ground floor first. */
  navs?: PlanNav[];
  /** Stair flights joining the floors, drawn on both floors they join. */
  stairs?: PlanStair[];
}

/** What a mark on the plan is. */
export type MarkerKind = 'player' | 'ally' | 'ghost' | 'van' | 'objective';

export interface MapMarker {
  kind: MarkerKind;
  pos: Vec3;
  /** Facing in radians. Only the player draws one. */
  yaw?: number;
  /** A short name, drawn beside the mark. */
  label?: string;
}

export interface MapState {
  /** The floor being shown. */
  floor: number;
  markers: MapMarker[];
}

/** The colours the plan is drawn in. */
const INK = {
  ground: '#0a0e13',
  grid: 'rgba(120, 170, 210, 0.07)',
  room: '#223140',
  roomEdge: 'rgba(165, 205, 238, 0.6)',
  roomText: 'rgba(206, 226, 244, 0.78)',
  corridor: '#161f28',
  corridorEdge: 'rgba(150, 195, 230, 0.22)',
  door: 'rgba(232, 205, 140, 0.85)',
  stair: 'rgba(214, 178, 255, 0.85)',
  player: '#7fd4ff',
  ally: '#68d391',
  ghost: '#ff6b6b',
  van: '#e9c46a',
  objective: '#b794f6',
};

const COLORS: Record<MarkerKind, string> = {
  player: INK.player,
  ally: INK.ally,
  ghost: INK.ghost,
  van: INK.van,
  objective: INK.objective,
};

/** A ghost sighting kept by one client: where it was seen, and when (ms). */
export interface GhostSighting {
  pos: Vec3;
  at: number;
}

/**
 * How long a last-seen ghost mark stays on the plan after the sighting.
 * A hunt-speed ghost covers ground fast, so beyond a few seconds the
 * frozen mark would be a lie about where to look.
 */
export const GHOST_MARKER_RECENCY_MS = 4000;

/**
 * The ghost mark for a sighting, or null once it has gone stale. The mark
 * sits where the ghost was seen, frozen: the plan shows where the ghost
 * was last seen, never where it is now.
 */
export function ghostSightingMarker(
  sighting: GhostSighting | null,
  now: number,
): MapMarker | null {
  if (!sighting || now - sighting.at > GHOST_MARKER_RECENCY_MS) return null;
  return { kind: 'ghost', pos: sighting.pos };
}

/** The font every label on the plan is drawn in. */
const PLAN_FONT = 'ui-monospace, "SF Mono", Menlo, monospace';

/** A rectangle on the canvas, in CSS pixels. */
export interface PlanPlate {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One room's label, placed on the plan. */
export interface RoomLabelLayout {
  text: string;
  size: number;
  plate: PlanPlate;
  textX: number;
  textY: number;
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

/** Where the room names and the marks on a floor sit. */
export interface PlanLabelLayout {
  rooms: RoomLabelLayout[];
  markers: PlanPlate[];
}

/** How a floor is named on the plan. */
export function floorName(floor: number): string {
  if (floor === 0) return t('map.floor.ground');
  if (floor === 1) return t('map.floor.upstairs');
  return t('map.floor.number', { floor });
}

/** The plan's framing: the rooms of one floor and the truck, fitted to the canvas. */
function planFrame(
  level: PlanLevel,
  floor: number,
  width: number,
  height: number,
): {
  rooms: PlanRoom[];
  scale: number;
  X: (x: number) => number;
  Z: (z: number) => number;
} {
  const rooms = level.rooms.filter((r) => r.floor === floor);
  const van = level.vanSpawn;

  let minX = van.x;
  let maxX = van.x;
  let minZ = van.z;
  let maxZ = van.z;
  for (const room of rooms) {
    minX = Math.min(minX, room.rect.minX);
    maxX = Math.max(maxX, room.rect.maxX);
    minZ = Math.min(minZ, room.rect.minZ);
    maxZ = Math.max(maxZ, room.rect.maxZ);
  }
  const pad = 34;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
  const ox = pad + (width - pad * 2 - spanX * scale) / 2;
  const oz = pad + (height - pad * 2 - spanZ * scale) / 2;
  return {
    rooms,
    scale,
    X: (x: number): number => ox + (x - minX) * scale,
    Z: (z: number): number => oz + (z - minZ) * scale,
  };
}

function plateUnion(a: PlanPlate, b: PlanPlate): PlanPlate {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}

function plateOverlap(a: PlanPlate, b: PlanPlate, pad: number): boolean {
  return (
    a.x < b.x + b.w + pad &&
    a.x + a.w + pad > b.x &&
    a.y < b.y + b.h + pad &&
    a.y + a.h + pad > b.y
  );
}

function overlapArea(a: PlanPlate, b: PlanPlate): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function outsideArea(r: PlanPlate, width: number, height: number): number {
  const left = Math.max(0, -r.x);
  const top = Math.max(0, -r.y);
  const right = Math.max(0, r.x + r.w - width);
  const bottom = Math.max(0, r.y + r.h - height);
  return (left + right) * r.h + (top + bottom) * r.w;
}

/** Every part of a mark that must stay clear of a room's name. */
function markerPlates(
  marker: MapMarker,
  X: (x: number) => number,
  Z: (z: number) => number,
  scale: number,
  measure: (text: string, size: number) => number,
): PlanPlate {
  const x = X(marker.pos.x);
  const y = Z(marker.pos.z);
  if (marker.kind === 'van') {
    const w = measure('TRUCK', 9) + 8;
    const body: PlanPlate = { x: x - 13, y: y - 7.5, w: 26, h: 15 };
    const text: PlanPlate = { x: x - w / 2, y: y + 12.5, w, h: 14 };
    return plateUnion(body, text);
  }
  if (marker.kind === 'objective') {
    let box: PlanPlate = { x: x - 8, y: y - 8, w: 16, h: 16 };
    if (marker.label) {
      const w = measure(marker.label.toUpperCase(), 9) + 8;
      box = plateUnion(box, { x: x - w / 2, y: y + 10, w, h: 14 });
    }
    return box;
  }
  if (marker.kind === 'player') {
    return { x: x - 10, y: y - 10, w: 20, h: 20 };
  }
  const r = marker.kind === 'ghost' ? 9.5 : 4;
  let box: PlanPlate = { x: x - r, y: y - r, w: r * 2, h: r * 2 };
  if (marker.label) {
    const w = measure(marker.label.toUpperCase(), 9) + 8;
    box = plateUnion(box, { x: x - w / 2, y: y + 7, w, h: 14 });
  }
  return box;
}

function fitInside(
  text: string,
  maxWidth: number,
  measure: (text: string, size: number) => number,
): { size: number; width: number } | null {
  let size = 10;
  let width = measure(text, size);
  while (size > 7 && width > maxWidth - 10) {
    size -= 0.5;
    width = measure(text, size);
  }
  if (width > maxWidth - 6) return null;
  return { size, width };
}

/**
 * Candidate placements for a room name, best first: inside the top and
 * bottom of the room when the room is wide enough, then outside each side
 * with a leader to the room. A narrow room is always named from outside so
 * the name stays at full size instead of shrinking away.
 */
function roomLabelCandidates(
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  width: number,
  height: number,
  measure: (text: string, size: number) => number,
): RoomLabelLayout[] {
  const out: RoomLabelLayout[] = [];
  const cx = x + w / 2;
  const cy = y + h / 2;
  const fit = w >= 40 && h > 18 ? fitInside(text, w, measure) : null;
  if (fit) {
    const plateW = fit.width + 8;
    const plateH = fit.size + 6;
    const topY = y + 3;
    out.push({
      text,
      size: fit.size,
      plate: { x: cx - plateW / 2, y: topY, w: plateW, h: plateH },
      textX: cx,
      textY: topY + 2,
      leader: null,
    });
    const bottomY = y + h - 3 - plateH;
    if (bottomY > topY + plateH) {
      out.push({
        text,
        size: fit.size,
        plate: { x: cx - plateW / 2, y: bottomY, w: plateW, h: plateH },
        textX: cx,
        textY: bottomY + 2,
        leader: null,
      });
    }
  }

  let size = 10;
  let textW = measure(text, size);
  while (size > 7 && textW + 8 > width - 8) {
    size -= 0.5;
    textW = measure(text, size);
  }
  const plateW = textW + 8;
  const plateH = size + 6;
  const clampX = (px: number): number =>
    Math.min(Math.max(px, 4), Math.max(4, width - 4 - plateW));
  const clampY = (py: number): number =>
    Math.min(Math.max(py, 4), Math.max(4, height - 4 - plateH));

  const aboveX = clampX(cx - plateW / 2);
  const aboveY = y - 6 - plateH;
  out.push({
    text,
    size,
    plate: { x: aboveX, y: aboveY, w: plateW, h: plateH },
    textX: aboveX + plateW / 2,
    textY: aboveY + 2,
    leader: { x1: aboveX + plateW / 2, y1: aboveY + plateH, x2: cx, y2: y },
  });

  const belowX = clampX(cx - plateW / 2);
  const belowY = y + h + 6;
  out.push({
    text,
    size,
    plate: { x: belowX, y: belowY, w: plateW, h: plateH },
    textX: belowX + plateW / 2,
    textY: belowY + 2,
    leader: { x1: belowX + plateW / 2, y1: belowY, x2: cx, y2: y + h },
  });

  const rightX = x + w + 6;
  const rightY = clampY(cy - plateH / 2);
  out.push({
    text,
    size,
    plate: { x: rightX, y: rightY, w: plateW, h: plateH },
    textX: rightX + plateW / 2,
    textY: rightY + 2,
    leader: { x1: rightX, y1: rightY + plateH / 2, x2: x + w, y2: cy },
  });

  const leftX = x - 6 - plateW;
  const leftY = clampY(cy - plateH / 2);
  out.push({
    text,
    size,
    plate: { x: leftX, y: leftY, w: plateW, h: plateH },
    textX: leftX + plateW / 2,
    textY: leftY + 2,
    leader: { x1: leftX + plateW, y1: leftY + plateH / 2, x2: x, y2: cy },
  });

  return out;
}

function labelScore(
  plate: PlanPlate,
  obstacles: PlanPlate[],
  placed: PlanPlate[],
  width: number,
  height: number,
): number {
  let score = outsideArea(plate, width, height) * 1000000;
  for (const other of obstacles) {
    if (plateOverlap(plate, other, 2)) score += 10000 + overlapArea(plate, other) * 10;
  }
  for (const other of placed) {
    if (plateOverlap(plate, other, 2)) score += 1 + overlapArea(plate, other);
  }
  return score;
}

/**
 * Places every room name on a floor and measures every mark for collision.
 *
 * A name is never dropped: a narrow or crowded room puts its label outside
 * the walls with a leader line, and if every side is crowded the least
 * overlapping one is chosen. `measure` returns the drawn width of a string
 * at a pixel size in PLAN_FONT, so the inspector can check the geometry
 * without a canvas.
 */
export function layoutFloorPlanLabels(
  level: PlanLevel,
  floor: number,
  width: number,
  height: number,
  markers: MapMarker[],
  measure: (text: string, size: number) => number,
): PlanLabelLayout {
  const { rooms, X, Z, scale } = planFrame(level, floor, width, height);
  const obstacles = markers.map((m) => markerPlates(m, X, Z, scale, measure));
  const placed: PlanPlate[] = [];
  const roomLabels: RoomLabelLayout[] = [];
  for (const room of rooms) {
    const text = (room.name || room.type || '?').toUpperCase();
    const x = X(room.rect.minX);
    const y = Z(room.rect.minZ);
    const w = (room.rect.maxX - room.rect.minX) * scale;
    const h = (room.rect.maxZ - room.rect.minZ) * scale;
    const candidates = roomLabelCandidates(text, x, y, w, h, width, height, measure);
    let best = candidates[0];
    let bestScore = Infinity;
    for (const candidate of candidates) {
      const score = labelScore(candidate.plate, obstacles, placed, width, height);
      if (score < bestScore) {
        best = candidate;
        bestScore = score;
      }
      if (score === 0) break;
    }
    placed.push(best.plate);
    roomLabels.push(best);
  }
  return { rooms: roomLabels, markers: obstacles };
}

/**
 * Draws the building's plan.
 *
 * The canvas owns the drawing; the game hands it the level and the marks
 * every frame it is open.
 */
export class FloorPlanMap {
  private readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private level: PlanLevel | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  /** The level being mapped. A new contract replaces it. */
  setLevel(level: PlanLevel | null): void {
    this.level = level;
  }

  /** The floors the building has, lowest first. */
  floors(): number[] {
    if (!this.level) return [0];
    const seen = new Set<number>();
    for (const room of this.level.rooms) seen.add(room.floor);
    if (seen.size === 0) return [0];
    return [...seen].sort((a, b) => a - b);
  }

  /** True when the level has anything to draw. */
  get ready(): boolean {
    return this.level !== null && this.level.rooms.length > 0;
  }

  /**
   * The floor a point stands on.
   *
   * The plan follows the investigator: it shows the floor they are on, so
   * the upstairs is drawn when they go upstairs. A mark's height is not its
   * floor's height — a standing investigator's capsule centre is about a
   * metre above the floor, a carried objective about two, and the ghost
   * stands on the floor itself — so a point belongs to the highest floor
   * whose floor level (baseY) it is at or above. Only a point below every
   * floor falls back to the lowest one.
   */
  floorAt(y: number): number {
    const rooms = this.level?.rooms ?? [];
    if (rooms.length === 0) return 0;
    let below: number | null = null;
    let on: { baseY: number; floor: number } | null = null;
    for (const room of rooms) {
      if (below === null || room.baseY < below) below = room.baseY;
      if (room.baseY <= y && (on === null || room.baseY > on.baseY)) {
        on = { baseY: room.baseY, floor: room.floor };
      }
    }
    if (on) return on.floor;
    return rooms.find((room) => room.baseY === below)?.floor ?? 0;
  }

  /** Draw the plan for this frame. */
  draw(state: MapState): void {
    const ctx = this.ctx;
    const level = this.level;
    if (!ctx || !level) return;

    const width = this.canvas.clientWidth || 760;
    const height = this.canvas.clientHeight || 460;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = INK.ground;
    ctx.fillRect(0, 0, width, height);

    const { rooms, scale, X, Z } = planFrame(level, state.floor, width, height);

    this.drawGrid(ctx, width, height, scale);

    // The walkable floor, so the plan reads as a building and not as a set of
    // boxes with doorways floating between them.
    this.drawFloor(ctx, state.floor, X, Z, scale);

    // The rooms, in the order they were placed, so the halls sit under the
    // rooms that open onto them.
    for (const room of rooms) {
      const x = X(room.rect.minX);
      const y = Z(room.rect.minZ);
      const w = (room.rect.maxX - room.rect.minX) * scale;
      const h = (room.rect.maxZ - room.rect.minZ) * scale;
      ctx.fillStyle = INK.room;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = INK.roomEdge;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
    }

    // The doorways, so the plan reads as a route and not as a set of boxes.
    // A door is only cut on one floor's walls, and its pos.y is that floor's
    // height, so only the doors of the floor being shown are drawn.
    for (const door of level.doors) {
      if (this.floorAt(door.pos.y) !== state.floor) continue;
      const along = Math.cos(door.rotY) * (door.width / 2) * scale;
      const across = Math.sin(door.rotY) * (door.width / 2) * scale;
      const x = X(door.pos.x);
      const y = Z(door.pos.z);
      ctx.strokeStyle = INK.door;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - along, y - across);
      ctx.lineTo(x + along, y + across);
      ctx.stroke();
    }

    // The stairs, so a multi-floor building reads as one building: the
    // flight's projection hatched between its two landings, drawn on
    // both floors it joins.
    for (const stair of level.stairs ?? []) {
      if (stair.fromFloor !== state.floor && stair.toFloor !== state.floor) continue;
      const x1 = X(stair.bottom.x);
      const z1 = Z(stair.bottom.z);
      const x2 = X(stair.top.x);
      const z2 = Z(stair.top.z);
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      ctx.strokeStyle = INK.stair;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, z1);
      ctx.lineTo(x2, z2);
      ctx.stroke();
      if (len > 1) {
        const px = (-dz / len) * 5;
        const pz = (dx / len) * 5;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 1; i <= 4; i++) {
          const t = i / 5;
          const hx = x1 + dx * t;
          const hz = z1 + dz * t;
          ctx.moveTo(hx - px, hz - pz);
          ctx.lineTo(hx + px, hz + pz);
        }
        ctx.stroke();
      }
    }

    // The marks. The truck is outside the building and is the way out, so it
    // is drawn on every floor; every other mark stands at a height (pos.y),
    // so it is only drawn on the floor it is actually on. The ghost mark is
    // a client-local last sighting (floor-plan-sync decides it from this
    // machine's own eye, cone and line), never the host's live position.
    const markers = state.markers.filter(
      (marker) => marker.kind === 'van' || this.floorAt(marker.pos.y) === state.floor,
    );
    // The player is this screen's subject ("WHERE YOU ARE"): draw allies
    // first, then the player arrow on top so a nearby dot cannot bury it
    // (CI 51771831352: cyan YOU absent, three ally dots visible).
    for (const marker of markers) {
      if (marker.kind !== 'player') this.drawMarker(ctx, marker, X, Z, scale);
    }
    for (const marker of markers) {
      if (marker.kind === 'player') this.drawMarker(ctx, marker, X, Z, scale);
    }

    // The room names last, placed clear of the marks and of each other: a
    // narrow room names itself from outside its walls with a leader line,
    // and no name is dropped for want of room.
    const measure = (text: string, size: number): number => {
      ctx.font = '600 ' + size + 'px ' + PLAN_FONT;
      return ctx.measureText(text).width;
    };
    const labels = layoutFloorPlanLabels(
      level,
      state.floor,
      width,
      height,
      markers,
      measure,
    );
    for (const label of labels.rooms) {
      if (label.leader) {
        ctx.strokeStyle = INK.roomEdge;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(label.leader.x1, label.leader.y1);
        ctx.lineTo(label.leader.x2, label.leader.y2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(8, 11, 15, 0.78)';
      ctx.fillRect(label.plate.x, label.plate.y, label.plate.w, label.plate.h);
      ctx.font = '600 ' + label.size + 'px ' + PLAN_FONT;
      ctx.fillStyle = INK.roomText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(label.text, label.textX, label.textY);
    }
  }

  /**
   * The walkable floor of the building, drawn row by row.
   *
   * Every floor carries its own walkable grid, so the corridors upstairs are
   * drawn the same way the corridors downstairs are.
   */
  private drawFloor(
    ctx: CanvasRenderingContext2D,
    floor: number,
    X: (x: number) => number,
    Z: (z: number) => number,
    scale: number,
  ): void {
    const nav = this.level?.navs?.[floor];
    if (!nav || !nav.walkable) return;
    const cell = nav.cell > 0 ? nav.cell : 0.4;
    ctx.fillStyle = INK.corridor;
    for (let cz = 0; cz < nav.depth; cz++) {
      let run = -1;
      for (let cx = 0; cx <= nav.width; cx++) {
        const walkable = cx < nav.width && nav.walkable[cz * nav.width + cx] === 1;
        if (walkable) {
          if (run < 0) run = cx;
          continue;
        }
        if (run < 0) continue;
        const x0 = nav.origin.x + run * cell;
        const x1 = nav.origin.x + cx * cell;
        const z0 = nav.origin.z + cz * cell;
        ctx.fillRect(X(x0), Z(z0), (x1 - x0) * scale, cell * scale);
        run = -1;
      }
    }
  }

  /** A faint grid, so the plan reads as a drawing rather than a diagram. */
  private drawGrid(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    scale: number,
  ): void {
    const step = Math.max(24, Math.round(scale * 2));
    ctx.strokeStyle = INK.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step / 2; x < width; x += step) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, height);
    }
    for (let y = step / 2; y < height; y += step) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(width, Math.round(y) + 0.5);
    }
    ctx.stroke();
  }

  /** One mark on the plan. */
  private drawMarker(
    ctx: CanvasRenderingContext2D,
    marker: MapMarker,
    X: (x: number) => number,
    Z: (z: number) => number,
    scale: number,
  ): void {
    const x = X(marker.pos.x);
    const y = Z(marker.pos.z);
    const color = COLORS[marker.kind];

    if (marker.kind === 'van') {
      // The truck is a box outside the building.
      const w = 26;
      const h = 15;
      ctx.fillStyle = 'rgba(233, 196, 106, 0.22)';
      ctx.fillRect(x - w / 2, y - h / 2, w, h);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - w / 2, y - h / 2, w, h);
      this.label(ctx, 'TRUCK', x, y + h / 2 + 12, color);
      return;
    }

    if (marker.kind === 'objective') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = color;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
      if (marker.label) this.label(ctx, marker.label, x, y + 17, color);
      return;
    }

    if (marker.kind === 'player') {
      // The player is an arrow that points where they are looking.
      const yaw = marker.yaw ?? 0;
      // The camera looks down -Z at yaw 0, so forward = (-sin, 0, -cos).
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const r = Math.max(11, scale * 1.9);
      ctx.fillStyle = 'rgba(127, 212, 255, 0.16)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, r * 1.9, Math.atan2(fz, fx) - 0.52, Math.atan2(fz, fx) + 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(fz, fx));
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, 7);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-7, -7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    // The allies and the ghost are dots.
    const r = marker.kind === 'ghost' ? 5 : 4;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (marker.kind === 'ghost') {
      ctx.strokeStyle = 'rgba(255, 107, 107, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (marker.label) this.label(ctx, marker.label, x, y + 14, color);
  }

  /**
   * A small name beside a mark.
   *
   * The name is written on a plate as well, so it reads over the floor and
   * over the walls instead of disappearing into them.
   */
  private label(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    color: string,
  ): void {
    const label = text.toUpperCase();
    ctx.font = '600 9px ' + PLAN_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const width = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(8, 11, 15, 0.82)';
    ctx.fillRect(x - width / 2 - 4, y - 7, width + 8, 14);
    ctx.fillStyle = color;
    ctx.fillText(label, x, y);
  }
}
