#!/usr/bin/env node
/* global Buffer, console, process */
/**
 * Umbra asset pipeline - gen-textures.mjs
 *
 * Procedural PBR generator. Produces a complete PBR set (Color, NormalGL,
 * Roughness, AmbientOcclusion, Displacement) for any material that could not be
 * sourced from an open-licence catalogue, so the build never hard-fails on a
 * missing asset.
 *
 * ZERO npm dependencies: a hand-rolled PNG encoder on top of node:zlib.
 *
 * Usage:
 *   node tools/gen-textures.mjs --all
 *   node tools/gen-textures.mjs --out=public/assets/textures --spec=my-spec.json
 *   node tools/gen-textures.mjs --set=water_puddle --size=512 --seed=1337
 *
 * Flags:
 *   --all        Generate every procedural set listed in tools/asset-manifest.json
 *                (the "missing" entries of kind "texture"), plus the built-in safety net.
 *   --spec=FILE  Generate the sets described by a JSON spec file (or inline JSON).
 *   --set=ID     Generate one named built-in set.
 *   --out=DIR    Output root. Default: public/assets/textures
 *   --size=N     Texture size in pixels. Default: 512
 *   --seed=N     Base seed. Default: 1337
 *   --no-manifest  Do not merge the generated sets into public/assets/manifest.json
 *
 * Output layout (relative to --out):
 *   <set_name>/{Color,NormalGL,Roughness,AmbientOcclusion,Displacement}.png
 *
 * The generator is deterministic: the same seed always produces the same bytes.
 */

import { mkdir, writeFile, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_SRC = join(REPO_ROOT, 'tools', 'asset-manifest.json');
const DEFAULT_OUT = join(REPO_ROOT, 'public', 'assets', 'textures');

const MAPS = ['Color', 'NormalGL', 'Roughness', 'AmbientOcclusion', 'Displacement'];

/** map name -> manifest.json output key */
const MAP_KEY = {
  Color: 'color',
  NormalGL: 'normal',
  Roughness: 'roughness',
  AmbientOcclusion: 'ao',
  Displacement: 'displacement',
  Alpha: 'alpha',
};

const toPosix = (p) => p.split('\\').join('/');

/* --------------------------------------------------------------- png codec */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/**
 * Encode raw 8-bit samples into a PNG buffer.
 * channels: 1 -> greyscale (colour type 0), 3 -> truecolour (colour type 2).
 */
function encodePng(width, height, channels, pixels) {
  const bpp = channels;
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const cur = pixels.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null;

    let bestType = 0;
    let bestScore = Infinity;
    let best = null;
    for (let type = 0; type <= 2; type++) {
      const cand = Buffer.alloc(stride);
      applyFilter(type, cur, prev, bpp, cand);
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const s = cand[i];
        score += s < 128 ? s : 256 - s;
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = type;
        best = cand;
      }
    }
    raw[rowStart] = bestType;
    best.copy(raw, rowStart + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 1 ? 0 : 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function applyFilter(type, cur, prev, bpp, out) {
  const n = cur.length;
  for (let i = 0; i < n; i++) {
    const a = i >= bpp ? cur[i - bpp] : 0;
    const b = prev ? prev[i] : 0;
    let v;
    if (type === 0) v = cur[i];
    else if (type === 1) v = cur[i] - a;
    else v = cur[i] - b;
    out[i] = v & 0xff;
  }
}

/* ------------------------------------------------------------------ noise */

/** Deterministic 32-bit integer hash -> [0,1). */
function hash2(x, y, seed) {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Periodic value noise so every generated texture tiles seamlessly. */
function makeValueNoise(seed, period) {
  return (x, y) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const wx0 = ((x0 % period) + period) % period;
    const wy0 = ((y0 % period) + period) % period;
    const wx1 = (wx0 + 1) % period;
    const wy1 = (wy0 + 1) % period;
    const n00 = hash2(wx0, wy0, seed);
    const n10 = hash2(wx1, wy0, seed);
    const n01 = hash2(wx0, wy1, seed);
    const n11 = hash2(wx1, wy1, seed);
    const a = n00 + (n10 - n00) * fx;
    const b = n01 + (n11 - n01) * fx;
    return a + (b - a) * fy;
  };
}

/** Fractal Brownian motion over the periodic value noise. */
function makeFbm(seed, period, octaves, lacunarity, gain) {
  const noise = makeValueNoise(seed, period);
  return (x, y) => {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  };
}

/* --------------------------------------------------------------- profiles */

const PROFILES = {
  water_puddle: {
    base: [20, 36, 48],
    tint: [46, 78, 94],
    roughness: [0.03, 0.14],
    octaves: 4,
    freq: 5,
    strength: 1.1,
    colorVariation: 0.22,
    aoStrength: 0.25,
    ripple: { freq: 7, amp: 0.14, warp: 1.6 },
  },
  wood_floor: {
    base: [104, 70, 44],
    tint: [58, 36, 22],
    roughness: [0.42, 0.74],
    octaves: 6,
    freq: 3,
    strength: 2.6,
    colorVariation: 0.3,
    aoStrength: 0.55,
    stripes: { count: 6, depth: 0.42, sharp: 0.1 },
  },
  wood_wall_panel: {
    base: [92, 62, 40],
    tint: [52, 34, 22],
    roughness: [0.46, 0.76],
    octaves: 6,
    freq: 3,
    strength: 2.4,
    colorVariation: 0.26,
    aoStrength: 0.55,
    stripes: { count: 4, depth: 0.38, sharp: 0.09 },
  },
  wood_trim: {
    base: [235, 232, 228],
    tint: [154, 151, 140],
    roughness: [0.5, 0.72],
    octaves: 6,
    freq: 7,
    strength: 2.2,
    colorVariation: 0.2,
    aoStrength: 0.5,
    stripes: { count: 6, depth: 0.3, sharp: 0.08 },
  },
  metal: {
    base: [255, 255, 255],
    tint: [177, 158, 131],
    roughness: [0.35, 0.8],
    octaves: 6,
    freq: 5,
    strength: 2.6,
    colorVariation: 0.22,
    aoStrength: 0.5,
  },
  metal_dark: {
    base: [255, 255, 255],
    tint: [175, 154, 128],
    roughness: [0.5, 0.9],
    octaves: 6,
    freq: 5,
    strength: 2.4,
    colorVariation: 0.2,
    aoStrength: 0.55,
  },
  plaster_wall: {
    base: [198, 193, 184],
    tint: [172, 168, 160],
    roughness: [0.74, 0.94],
    octaves: 7,
    freq: 8,
    strength: 1.7,
    colorVariation: 0.12,
    aoStrength: 0.45,
  },
  plaster_accent: {
    base: [158, 148, 128],
    tint: [128, 116, 96],
    roughness: [0.78, 0.95],
    octaves: 7,
    freq: 9,
    strength: 2.0,
    colorVariation: 0.18,
    aoStrength: 0.55,
  },
  ceiling_plaster: {
    base: [190, 186, 178],
    tint: [166, 162, 154],
    roughness: [0.76, 0.95],
    octaves: 7,
    freq: 9,
    strength: 1.6,
    colorVariation: 0.11,
    aoStrength: 0.42,
  },
  brick: {
    base: [132, 74, 58],
    tint: [88, 48, 40],
    roughness: [0.66, 0.92],
    octaves: 6,
    freq: 4,
    strength: 2.8,
    colorVariation: 0.26,
    aoStrength: 0.7,
    stripes: { count: 8, depth: 0.5, sharp: 0.07 },
  },
  concrete: {
    base: [140, 139, 134],
    tint: [112, 111, 106],
    roughness: [0.72, 0.95],
    octaves: 7,
    freq: 7,
    strength: 2.0,
    colorVariation: 0.13,
    aoStrength: 0.55,
  },
  carpet: {
    base: [82, 64, 56],
    tint: [52, 42, 38],
    roughness: [0.86, 1.0],
    octaves: 7,
    freq: 11,
    strength: 3.2,
    colorVariation: 0.2,
    aoStrength: 0.6,
  },
  fabric: {
    base: [112, 106, 96],
    tint: [88, 82, 74],
    roughness: [0.88, 1.0],
    octaves: 7,
    freq: 12,
    strength: 2.4,
    colorVariation: 0.14,
    aoStrength: 0.5,
  },
  paper: {
    base: [222, 214, 196],
    tint: [196, 188, 170],
    roughness: [0.85, 1.0],
    octaves: 5,
    freq: 14,
    strength: 0.9,
    colorVariation: 0.05,
    aoStrength: 0.25,
  },
  cardboard: {
    base: [185, 145, 100],
    tint: [138, 102, 64],
    roughness: [0.8, 0.95],
    octaves: 6,
    freq: 8,
    strength: 1.8,
    colorVariation: 0.22,
    aoStrength: 0.5,
  },
  leather: {
    base: [232, 222, 208],
    tint: [167, 152, 139],
    roughness: [0.55, 0.8],
    octaves: 8,
    freq: 10,
    strength: 3.2,
    colorVariation: 0.16,
    aoStrength: 0.45,
  },
  plastic: {
    base: [235, 238, 240],
    tint: [200, 205, 212],
    roughness: [0.25, 0.5],
    octaves: 5,
    freq: 10,
    strength: 0.8,
    colorVariation: 0.08,
    aoStrength: 0.3,
  },
  leaf: {
    base: [225, 235, 215],
    tint: [170, 185, 160],
    roughness: [0.7, 0.9],
    octaves: 6,
    freq: 8,
    strength: 1.6,
    colorVariation: 0.18,
    aoStrength: 0.4,
    alpha: { vein: { centre: 0.5, width: 0.06, depth: 0.8 } },
  },
  glass: {
    base: [230, 238, 245],
    tint: [190, 200, 215],
    roughness: [0.08, 0.3],
    octaves: 5,
    freq: 6,
    strength: 0.5,
    colorVariation: 0.05,
    aoStrength: 0.15,
    alpha: { min: 0.82 },
  },
  gravel: {
    base: [124, 118, 108],
    tint: [88, 84, 76],
    roughness: [0.78, 0.99],
    octaves: 6,
    freq: 13,
    strength: 3.6,
    colorVariation: 0.24,
    aoStrength: 0.65,
  },
  ceramic_tile: {
    base: [206, 202, 194],
    tint: [176, 174, 170],
    roughness: [0.08, 0.28],
    octaves: 4,
    freq: 3,
    strength: 1.4,
    colorVariation: 0.06,
    aoStrength: 0.5,
    stripes: { count: 4, depth: 0.45, sharp: 0.06 },
  },
  generic: {
    base: [142, 140, 136],
    tint: [118, 116, 112],
    roughness: [0.5, 0.92],
    octaves: 6,
    freq: 6,
    strength: 2.0,
    colorVariation: 0.16,
    aoStrength: 0.5,
  },
};

function profileFor(id) {
  if (PROFILES[id]) return { id, ...PROFILES[id] };
  const guess = Object.keys(PROFILES).find((k) => id.includes(k));
  return { id, ...(guess ? PROFILES[guess] : PROFILES.generic) };
}

/* -------------------------------------------------------------- generators */

/** Height field in [0,1] built from fBm plus optional ripple / groove terms. */
function buildHeight(size, p, seed) {
  const period = Math.max(2, Math.round(p.freq));
  const fbm = makeFbm(seed, period, p.octaves, 2, 0.5);
  const detail = makeFbm(seed + 7919, period * 4, 3, 2, 0.55);
  const h = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let value = fbm(u * period, v * period);
      value = value * 0.82 + detail(u * period, v * period) * 0.18;

      if (p.ripple) {
        const warp = (fbm(u * period, v * period) - 0.5) * p.ripple.warp;
        const wave = Math.sin((u + warp) * Math.PI * 2 * p.ripple.freq);
        value = value * (1 - p.ripple.amp) + (wave * 0.5 + 0.5) * p.ripple.amp;
      }
      if (p.stripes) {
        const b = u * p.stripes.count;
        const f = b - Math.floor(b);
        const d = Math.min(f, 1 - f) * 2;
        const t = Math.min(1, d / p.stripes.sharp);
        value -= (1 - t) * p.stripes.depth * 0.5;
      }
      h[y * size + x] = Math.max(0, Math.min(1, value));
    }
  }
  return h;
}

/**
 * Optional alpha map from the height field, emitted only by sets that
 * define `alpha`. Two shapes: `vein` cuts a soft band along a height
 * contour (leaf veins / cracks, for alphaTest), `grime` keeps alpha in
 * [min, 1] (glass dulling, where transparency stays material-level).
 */
function buildAlpha(height, size, alpha) {
  const out = new Uint8Array(size * size);
  for (let i = 0; i < height.length; i++) {
    const h = height[i];
    let a;
    if (alpha.vein) {
      const d = (h - alpha.vein.centre) / alpha.vein.width;
      a = 1 - alpha.vein.depth * Math.exp(-d * d);
    } else {
      const min = alpha.min ?? 0.85;
      a = min + (1 - min) * h;
    }
    out[i] = Math.round(Math.max(0, Math.min(1, a)) * 255);
  }
  return out;
}

/**
 * Tangent-space normal map from the height field (OpenGL convention: green up,
 * which is what three.js expects). Central differences on a wrapped grid.
 */
function buildNormal(h, size, strength) {
  const out = new Uint8Array(size * size * 3);
  const at = (x, y) =>
    h[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dhdu = (at(x + 1, y) - at(x - 1, y)) * 0.5;
      const dhdv = (at(x, y + 1) - at(x, y - 1)) * 0.5;
      let nx = -dhdu * strength;
      let ny = dhdv * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * size + x) * 3;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    }
  }
  return out;
}

/** Greyscale roughness map; rougher in the crevices. */
function buildRoughness(h, size, p, seed) {
  const out = new Uint8Array(size * size);
  const period = Math.max(2, Math.round(p.freq));
  const fbm = makeFbm(seed + 104729, period, 4, 2, 0.5);
  const [lo, hi] = p.roughness;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm((x / size) * period, (y / size) * period);
      let r = lo + (hi - lo) * n;
      r += (0.5 - h[y * size + x]) * (hi - lo) * 0.35;
      out[y * size + x] = Math.round(Math.max(0, Math.min(1, r)) * 255);
    }
  }
  return out;
}

/** Greyscale ambient-occlusion approximation from height and local concavity. */
function buildAo(h, size, p) {
  const out = new Uint8Array(size * size);
  const at = (x, y) =>
    h[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const lap =
        (at(x + 1, y) + at(x - 1, y) + at(x, y + 1) + at(x, y - 1)) * 0.25 -
        h[y * size + x];
      let ao =
        1 - p.aoStrength * ((1 - h[y * size + x]) * 0.55 + Math.max(0, -lap) * 3.0);
      out[y * size + x] = Math.round(Math.max(0, Math.min(1, ao)) * 255);
    }
  }
  return out;
}

/** Base colour map: tint mixed by noise, shaded by height. */
function buildColor(h, size, p, seed) {
  const out = new Uint8Array(size * size * 3);
  const period = Math.max(2, Math.round(p.freq));
  const fbm = makeFbm(seed + 15485863, period, 4, 2, 0.5);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm((x / size) * period, (y / size) * period);
      const shade =
        1 + (n - 0.5) * p.colorVariation * 2 + (h[y * size + x] - 0.5) * 0.22;
      const i = (y * size + x) * 3;
      for (let c = 0; c < 3; c++) {
        const mixed = p.base[c] + (p.tint[c] - p.base[c]) * n;
        out[i + c] = Math.round(Math.max(0, Math.min(255, mixed * shade)));
      }
    }
  }
  return out;
}

/** One channel row of an RGBE scanline, Radiance RLE (runs >128, literals <=128). */
function rleChannel(row, out) {
  let i = 0;
  while (i < row.length) {
    const val = row[i];
    let run = 1;
    while (i + run < row.length && row[i + run] === val && run < 127) run++;
    if (run > 1) {
      out.push(128 + run, val);
      i += run;
      continue;
    }
    let lit = 1;
    while (i + lit < row.length && lit < 128) {
      if (lit > 1 && row[i + lit] === row[i + lit - 1]) break;
      lit++;
    }
    out.push(lit, ...row.slice(i, i + lit));
    i += lit;
  }
}

/** Linear RGB floats -> Radiance RGBE bytes (shared-exponent encoding). */
function toRgbe(r, g, b) {
  const m = Math.max(r, g, b);
  if (m < 1e-32) return [0, 0, 0, 0];
  const exp = Math.floor(Math.log2(m)) + 1;
  const scale = Math.pow(2, -exp) * 255;
  const byte = (c) => Math.max(0, Math.min(255, Math.round(c * scale)));
  return [byte(r), byte(g), byte(b), exp + 128];
}

/** Encode an equirectangular float image as a Radiance HDR (new-style RLE). */
function encodeHdr(width, height, pixels) {
  const chunks = [Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n', 'ascii')];
  chunks.push(Buffer.from(`-Y ${height} +X ${width}\n`, 'ascii'));
  const scanline = [];
  for (let y = 0; y < height; y++) {
    const channels = [[], [], [], []];
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const [r, g, b, e] = toRgbe(pixels[i], pixels[i + 1], pixels[i + 2]);
      channels[0].push(r);
      channels[1].push(g);
      channels[2].push(b);
      channels[3].push(e);
    }
    scanline.push(2, 2, (width >> 8) & 255, width & 255);
    for (const row of channels) rleChannel(row, scanline);
    chunks.push(Buffer.from(scanline));
    scanline.length = 0;
  }
  return Buffer.concat(chunks);
}

/**
 * The night sky the menu and windows look at: a moonless gradient (deep
 * zenith, a dim horizon glow, dark ground below) with seeded stars.
 * Deterministic per seed; values are linear HDR, kept low so the
 * environment stays a whisper under the practicals.
 */
function buildSkyPixels(width, height, seed) {
  const px = new Float32Array(width * height * 3);
  let state = seed >>> 0 || 1;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const zenith = [0.03, 0.045, 0.09];
  const horizon = [0.17, 0.18, 0.21];
  const ground = [0.012, 0.016, 0.012];
  for (let y = 0; y < height; y++) {
    const v = y / height;
    let c;
    if (v < 0.5) {
      const t = Math.pow(v * 2, 1.3);
      c = horizon.map((h, ch) => h + (zenith[ch] - h) * t);
    } else {
      const t = Math.pow((v - 0.5) * 2, 0.7);
      c = horizon.map((h, ch) => h + (ground[ch] - h) * t);
    }
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
      if (v < 0.46 && rand() > 0.9993) {
        const star = (0.6 + rand() * 1.8) * (1 - v / 0.46);
        px[i] += star * 0.8;
        px[i + 1] += star * 0.9;
        px[i + 2] += star;
      }
    }
  }
  return px;
}

/** Greyscale displacement / height map. */
function buildDisplacement(h, size) {
  const out = new Uint8Array(size * size);
  for (let i = 0; i < h.length; i++)
    out[i] = Math.round(Math.max(0, Math.min(1, h[i])) * 255);
  return out;
}

/* ------------------------------------------------------------------- args */

function parseArgs(argv) {
  const opts = {
    all: false,
    spec: null,
    set: null,
    out: null,
    size: 512,
    seed: 1337,
    manifest: true,
    help: false,
    sky: false,
  };
  for (const arg of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(arg);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2];
    switch (key) {
      case 'all':
        opts.all = true;
        break;
      case 'spec':
        opts.spec = val ?? '';
        break;
      case 'set':
        opts.set = val ?? '';
        break;
      case 'out':
        opts.out = val ?? '';
        break;
      case 'size': {
        const n = Number.parseInt(String(val ?? ''), 10);
        if (!Number.isFinite(n) || n < 16 || n > 4096)
          throw new Error('bad --size value: ' + val);
        opts.size = n;
        break;
      }
      case 'seed': {
        const n = Number.parseInt(String(val ?? ''), 10);
        if (!Number.isFinite(n)) throw new Error('bad --seed value: ' + val);
        opts.seed = n;
        break;
      }
      case 'no-manifest':
        opts.manifest = false;
        break;
      case 'sky':
        opts.sky = true;
        break;
      case 'help':
      case 'h':
        opts.help = true;
        break;
      default:
        throw new Error('unknown flag: ' + arg);
    }
  }
  return opts;
}

const HELP = [
  'Umbra procedural PBR texture generator',
  '',
  '  node tools/gen-textures.mjs --all',
  '  node tools/gen-textures.mjs --out=public/assets/textures --spec=my-spec.json',
  '  node tools/gen-textures.mjs --set=water_puddle --size=512 --seed=1337',
  '',
  '  --all        generate the procedurally substituted sets recorded in the manifest',
  '  --spec=FILE  generate the sets described by a JSON spec file (or inline JSON)',
  '  --set=ID     generate one named set',
  '  --out=DIR    output root (default: public/assets/textures)',
  '  --size=N     texture size in pixels (default: 512)',
  '  --seed=N     base seed (default: 1337)',
  '  --no-manifest  do not merge into public/assets/manifest.json',
  '  --sky          also write the procedural night-sky HDRI (hdri/moonless_golf_1k.hdr)',
  '',
  '  Output: <set>/{Color,NormalGL,Roughness,AmbientOcclusion,Displacement}.png',
  '',
].join('\n');

/* ------------------------------------------------------------------ specs */

function normaliseSpec(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.sets) ? raw.sets : [];
  return list.map((entry, i) => {
    if (!entry || !entry.id) throw new Error('spec entry ' + i + ' has no id');
    return {
      id: String(entry.id),
      seed: Number.isFinite(entry.seed) ? entry.seed : null,
      size: Number.isFinite(entry.size) ? entry.size : null,
      profile: entry.profile ?? null,
      use: entry.use ?? 'Procedural fallback material',
      overrides: entry,
    };
  });
}

/** Every set that should exist procedurally, according to the manifests. */
async function plannedSets() {
  const ids = new Map();
  try {
    const src = JSON.parse(await readFile(MANIFEST_SRC, 'utf8'));
    for (const m of src.missing ?? []) {
      if (m.kind === 'texture')
        ids.set(m.id, m.fallback ?? 'Procedural fallback material');
    }
  } catch {
    /* manifest is optional for the generator */
  }
  try {
    const built = JSON.parse(
      await readFile(join(REPO_ROOT, 'public', 'assets', 'manifest.json'), 'utf8'),
    );
    for (const f of built.failed ?? []) {
      if (typeof f === 'string')
        ids.set(f, 'Procedural fallback for a failed download');
      else if (f && f.id) ids.set(f.id, 'Procedural fallback for a failed download');
    }
  } catch {
    /* no built manifest yet */
  }
  return [...ids.entries()].map(([id, use]) => ({
    id,
    seed: null,
    size: null,
    profile: null,
    use,
    overrides: { id },
  }));
}

/* ------------------------------------------------------------------- main */

/**
 * The procedural night-sky HDRI: written where the renderer already asks
 * for it (assets/hdri/moonless_golf_1k.hdr), merged into the manifest's
 * hdri section with the same atomic temp-then-rename write as the texture
 * merge. A missing or corrupt file keeps the renderer's flat fallback.
 */
async function generateSky(opts, outDir) {
  const width = opts.size;
  const height = Math.max(2, Math.floor(opts.size / 2));
  const data = encodeHdr(width, height, buildSkyPixels(width, height, opts.seed));
  const hdriDir = join(dirname(outDir), 'hdri');
  await mkdir(hdriDir, { recursive: true });
  await writeFile(join(hdriDir, 'moonless_golf_1k.hdr'), data);
  console.log(
    '  ok    moonless_golf_1k     ' +
      width +
      'x' +
      height +
      '  ' +
      (data.length / 1024).toFixed(1) +
      'KB',
  );
  if (!opts.manifest) return;
  const manifestPath = join(REPO_ROOT, 'public', 'assets', 'manifest.json');
  let manifest = {
    generated: new Date().toISOString(),
    textures: [],
    hdri: [],
    audio: [],
    models: [],
  };
  try {
    const prev = JSON.parse(await readFile(manifestPath, 'utf8'));
    manifest = { ...prev, hdri: Array.isArray(prev.hdri) ? prev.hdri : [] };
    if (!Array.isArray(manifest.textures)) manifest.textures = [];
  } catch {
    /* start a fresh manifest */
  }
  const entry = {
    id: 'moonless_golf_1k',
    path: 'hdri/moonless_golf_1k.hdr',
    size: data.length,
    source: 'procedural://tools/gen-textures.mjs --sky',
    provider: 'procedural',
    license: 'CC0 1.0 (generated in-repo)',
  };
  const at = manifest.hdri.findIndex((h) => h && h.id === entry.id);
  if (at >= 0) manifest.hdri[at] = entry;
  else manifest.hdri.push(entry);
  manifest.generated = new Date().toISOString();
  // Same pid-unique temp + atomic rename as mergeManifest below: concurrent
  // --sky runs (or a --sky racing a texture merge) would otherwise interleave
  // on one shared `.tmp` name. Failed write/rename cleans up and rethrows.
  const tmpPath = manifestPath + '.tmp-' + process.pid;
  try {
    await writeFile(tmpPath, JSON.stringify(manifest, null, 2) + '\n');
    await rename(tmpPath, manifestPath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
  console.log('[gen-textures] merged hdri into ' + toPosix(manifestPath));
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error('[gen-textures] ' + err.message);
    console.error(HELP);
    process.exit(2);
  }
  if (opts.help) {
    console.log(HELP);
    process.exit(0);
  }
  if (opts.sky) {
    await generateSky(opts, opts.out ? resolve(process.cwd(), opts.out) : DEFAULT_OUT);
    if (!opts.set && !opts.spec && !opts.all) process.exit(0);
  }

  const outDir = opts.out ? resolve(process.cwd(), opts.out) : DEFAULT_OUT;

  let specs = [];
  if (opts.set) {
    specs.push({
      id: opts.set,
      seed: null,
      size: null,
      profile: null,
      use: 'Procedural fallback material',
      overrides: { id: opts.set },
    });
  }
  if (opts.spec) {
    const raw =
      opts.spec.trim().startsWith('{') || opts.spec.trim().startsWith('[')
        ? JSON.parse(opts.spec)
        : JSON.parse(await readFile(resolve(process.cwd(), opts.spec), 'utf8'));
    specs.push(...normaliseSpec(raw));
  }
  if (opts.all) {
    const planned = await plannedSets();
    for (const p of planned) if (!specs.some((s) => s.id === p.id)) specs.push(p);
  }

  if (!specs.length) {
    console.log('[gen-textures] nothing to do - pass --all, --set=ID or --spec=FILE');
    console.log(HELP);
    process.exit(0);
  }

  console.log('[gen-textures] out: ' + outDir);
  console.log(
    '[gen-textures] generating ' + specs.length + ' set(s) at ' + opts.size + 'px',
  );

  const written = [];
  for (const spec of specs) {
    const p = profileFor(spec.profile ?? spec.id);
    for (const key of Object.keys(spec.overrides)) {
      if (
        key === 'id' ||
        key === 'seed' ||
        key === 'size' ||
        key === 'use' ||
        key === 'profile'
      )
        continue;
      if (key === 'base' || key === 'tint') p[key] = spec.overrides[key];
      else if (key === 'roughness') p.roughness = spec.overrides[key];
      else p[key] = spec.overrides[key];
    }
    const size = spec.size ?? opts.size;
    const seed = spec.seed ?? opts.seed + hashString(spec.id);

    const setDir = join(outDir, spec.id);
    await mkdir(setDir, { recursive: true });

    const height = buildHeight(size, p, seed);
    const maps = {
      Color: { data: buildColor(height, size, p, seed), channels: 3 },
      NormalGL: { data: buildNormal(height, size, p.strength), channels: 3 },
      Roughness: { data: buildRoughness(height, size, p, seed), channels: 1 },
      AmbientOcclusion: { data: buildAo(height, size, p), channels: 1 },
      Displacement: { data: buildDisplacement(height, size), channels: 1 },
    };

    let total = 0;
    for (const name of MAPS) {
      const m = maps[name];
      const png = encodePng(size, size, m.channels, m.data);
      await writeFile(join(setDir, name + '.png'), png);
      total += png.length;
    }
    if (p.alpha) {
      const png = encodePng(size, size, 1, buildAlpha(height, size, p.alpha));
      await writeFile(join(setDir, 'Alpha.png'), png);
      total += png.length;
    }
    written.push({ id: spec.id, size, total, use: spec.use, alpha: !!p.alpha });
    console.log(
      '  ok    ' +
        spec.id.padEnd(22) +
        size +
        'px  ' +
        (total / 1048576).toFixed(2) +
        'MB  ' +
        (MAPS.length + (p.alpha ? 1 : 0)) +
        ' maps',
    );
  }

  if (opts.manifest) await mergeManifest(written, outDir);

  console.log('');
  console.log('[gen-textures] generated ' + written.length + ' set(s)');
  for (const w of written)
    console.log(
      '  ' +
        w.id.padEnd(22) +
        ' -> ' +
        toPosix(join(relative(REPO_ROOT, outDir), w.id)) +
        '/{' +
        (w.alpha ? [...MAPS, 'Alpha'] : MAPS).join(',') +
        '}.png',
    );
  // Every write above was awaited to completion (fs.promises resolves after
  // write + close), so this exit cannot truncate a file or strand a handle.
  process.exit(0);
}

/** Merge the generated sets into public/assets/manifest.json without clobbering downloads. */
async function mergeManifest(written, outDir) {
  const manifestPath = join(REPO_ROOT, 'public', 'assets', 'manifest.json');
  let manifest = {
    generated: new Date().toISOString(),
    textures: [],
    hdri: [],
    audio: [],
    models: [],
  };
  try {
    const prev = JSON.parse(await readFile(manifestPath, 'utf8'));
    manifest = {
      generated: prev.generated ?? manifest.generated,
      textures: Array.isArray(prev.textures) ? prev.textures : [],
      hdri: Array.isArray(prev.hdri) ? prev.hdri : [],
      audio: Array.isArray(prev.audio) ? prev.audio : [],
      models: Array.isArray(prev.models) ? prev.models : [],
    };
    if (Array.isArray(prev.missing)) manifest.missing = prev.missing;
  } catch {
    /* start a fresh manifest */
  }

  const relRoot = toPosix(relative(join(REPO_ROOT, 'public', 'assets'), outDir));
  for (const w of written) {
    const rel = (relRoot ? relRoot + '/' : '') + w.id;
    const maps = {};
    const mapSizes = {};
    let total = 0;
    for (const name of MAPS) {
      const path = rel + '/' + name + '.png';
      maps[MAP_KEY[name]] = path;
      let bytes = 0;
      try {
        bytes = (await stat(join(outDir, w.id, name + '.png'))).size;
      } catch {
        bytes = 0;
      }
      mapSizes[MAP_KEY[name]] = bytes;
      total += bytes;
    }
    try {
      const bytes = (await stat(join(outDir, w.id, 'Alpha.png'))).size;
      maps[MAP_KEY.Alpha] = rel + '/Alpha.png';
      mapSizes[MAP_KEY.Alpha] = bytes;
      total += bytes;
    } catch {
      /* sets without an alpha map keep the five-map entry */
    }
    const existing = manifest.textures.findIndex((t) => t.id === w.id);
    const entry = {
      id: w.id,
      path: rel,
      maps,
      mapSizes,
      size: total,
      source: 'procedural://tools/gen-textures.mjs',
      sourcePage: 'docs/reference/assets.md',
      sourceAssetId: null,
      provider: 'procedural',
      title: w.id.replace(/_/g, ' '),
      license: 'CC0 1.0 (generated in-repo)',
      use: w.use,
    };
    if (existing >= 0) {
      if (manifest.textures[existing].provider === 'procedural')
        manifest.textures[existing] = entry;
      else
        console.log(
          '  keep  ' +
            w.id.padEnd(22) +
            '(downloaded asset already present, procedural fallback not applied)',
        );
    } else {
      manifest.textures.push(entry);
    }
  }

  manifest.generated = new Date().toISOString();
  await mkdir(dirname(manifestPath), { recursive: true });
  // Write to a sibling temp file, then rename over the manifest: the merge
  // target is shared with concurrent asset work, and a direct in-place write
  // there is the one await in this tool that can block indefinitely on a
  // locked file (observed as a hang on exit with the CPU idle). The rename
  // either lands atomically or fails fast and loud. The temp name carries
  // this process's pid because concurrent generator runs (multi-lane waves)
  // would otherwise interleave on one shared `.tmp` name — one run renaming
  // the other's half-written file — while pid-unique temps stay private
  // until the atomic rename. A failed write or rename cleans its temp up
  // best-effort and rethrows, so the run still exits nonzero and loud.
  const tmpManifestPath = manifestPath + '.tmp-' + process.pid;
  try {
    await writeFile(tmpManifestPath, JSON.stringify(manifest, null, 2) + '\n');
    await rename(tmpManifestPath, manifestPath);
  } catch (err) {
    await rm(tmpManifestPath, { force: true }).catch(() => {});
    throw err;
  }
  console.log('[gen-textures] merged into ' + toPosix(manifestPath));
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return Math.abs(h % 100000);
}

main().catch((err) => {
  console.error('[gen-textures] fatal: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
