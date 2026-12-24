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

/** How a floor is named on the plan. */
export function floorName(floor: number): string {
  if (floor === 0) return t('map.floor.ground');
  if (floor === 1) return t('map.floor.upstairs');
  return t('map.floor.number', { floor });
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

    const rooms = level.rooms.filter((r) => r.floor === state.floor);
    const van = level.vanSpawn;

    // The plan is framed on the rooms and the truck, so both are always in it.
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
    const X = (x: number): number => ox + (x - minX) * scale;
    const Z = (z: number): number => oz + (z - minZ) * scale;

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

      // The name, at the top of the room, so the marks in the middle of it
      // never sit on the lettering. It is drawn on a plate of its own and
      // shrunk until it fits: a name that runs over the wall of the room it
      // names is a name nobody can read.
      if (w > 40 && h > 18) {
        this.roomLabel(ctx, room.name || room.type, x, y, w);
      }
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
    // not drawn: the snapshot it comes from is host-view visibility, so any
    // mark here would be the host's sighting, not this client's. Main must
    // pass a client-local sighting before the mark comes back.
    for (const marker of state.markers) {
      if (marker.kind === 'ghost') continue;
      if (marker.kind !== 'van' && this.floorAt(marker.pos.y) !== state.floor) continue;
      this.drawMarker(ctx, marker, X, Z, scale);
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
      const r = Math.max(9, scale * 1.6);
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
      ctx.moveTo(8, 0);
      ctx.lineTo(-5, 5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, -5);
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
   * The name of a room.
   *
   * The label is measured before it is drawn and shrunk until it fits inside
   * the room. A room whose name does not fit is left unnamed rather than
   * drawn across its own wall.
   */
  private roomLabel(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    w: number,
  ): void {
    const label = (text || '').toUpperCase();
    if (!label) return;
    let size = 10;
    ctx.font = '600 ' + size + 'px ui-monospace, "SF Mono", Menlo, monospace';
    let width = ctx.measureText(label).width;
    while (size > 7 && width > w - 10) {
      size -= 0.5;
      ctx.font = '600 ' + size + 'px ui-monospace, "SF Mono", Menlo, monospace';
      width = ctx.measureText(label).width;
    }
    if (width > w - 6) return;
    // A plate under the name, so the name reads over the room's fill.
    ctx.fillStyle = 'rgba(8, 11, 15, 0.78)';
    ctx.fillRect(x + w / 2 - width / 2 - 4, y + 3, width + 8, size + 6);
    ctx.fillStyle = INK.roomText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, x + w / 2, y + 5);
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
    ctx.font = '600 9px ui-monospace, "SF Mono", Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const width = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(8, 11, 15, 0.82)';
    ctx.fillRect(x - width / 2 - 4, y - 7, width + 8, 14);
    ctx.fillStyle = color;
    ctx.fillText(label, x, y);
  }
}
