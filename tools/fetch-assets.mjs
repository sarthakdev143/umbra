#!/usr/bin/env node
/* global AbortSignal, Buffer, console, fetch, process, setTimeout */
/**
 * Umbra asset pipeline - fetch-assets.mjs
 *
 * Downloads the curated, open-licence asset list from tools/asset-manifest.json and
 * normalises it into the exact layout the renderer and the audio engine load.
 *
 * ZERO npm dependencies: global fetch, node:fs, node:zlib, node:child_process.
 *
 * Usage:
 *   node tools/fetch-assets.mjs [--only=tex|hdri|audio] [--limit=N] [--dry-run] [--out=DIR]
 *
 * Flags:
 *   --only=tex|hdri|audio   Restrict to one asset class. Aliases: textures, hdris/hdr, audio/sfx/sounds.
 *   --limit=N               Cap the number of items fetched per asset class (0 = no cap).
 *   --dry-run               Print the full plan and exit without downloading anything.
 *   --out=DIR               Output root. Default: <repo>/public/assets
 *
 * Emitted layout (relative to --out):
 *   textures/<set_name>/{Color,NormalGL,Roughness,AmbientOcclusion,Displacement}.jpg
 *   hdri/<id>_1k.hdr
 *   audio/<category>/<name>.mp3
 *   manifest.json
 *   CREDITS.md
 *
 * Behaviour:
 *   - Idempotent: an asset whose files already exist and are non-empty is skipped.
 *   - Robust: 3 attempts per request with exponential backoff, 60s per-request timeout,
 *     one failure never aborts the run (it is logged and the run continues).
 *   - Exit code is always 0, even when some assets fail.
 */

import {
  mkdir,
  writeFile,
  readFile,
  readdir,
  rename,
  rm,
  stat,
} from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import { dirname, join, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { inflateRawSync } from 'node:zlib';

const execFileAsync = promisify(execFile);

/* ------------------------------------------------------------------ config */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_SRC = join(REPO_ROOT, 'tools', 'asset-manifest.json');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MAX_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 1000;
const REQUEST_TIMEOUT_MS = 60000;

const MAPS = ['Color', 'NormalGL', 'Roughness', 'AmbientOcclusion', 'Displacement'];
/** Maps a PBR set must have. Displacement is always optional; some ambientCG
 *  sets are published without an ambient-occlusion map, so AO is optional too. */
const REQUIRED_MAPS = ['Color', 'NormalGL', 'Roughness'];
const MAP_SUFFIX = {
  Color: '_Color.jpg',
  NormalGL: '_NormalGL.jpg',
  Roughness: '_Roughness.jpg',
  AmbientOcclusion: '_AmbientOcclusion.jpg',
  Displacement: '_Displacement.jpg',
};
/** manifest map name -> manifest.json output key */
const MAP_KEY = {
  Color: 'color',
  NormalGL: 'normal',
  Roughness: 'roughness',
  AmbientOcclusion: 'ao',
  Displacement: 'displacement',
};

const log = (msg) => console.log(msg);
const fmtBytes = (n) => (n == null ? '-' : (n / 1048576).toFixed(1) + 'MB');
const toPosix = (p) => p.split('\\').join('/');

/* ------------------------------------------------------------------- args */

function parseArgs(argv) {
  const opts = { only: null, limit: Infinity, dryRun: false, out: null, help: false };
  for (const arg of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(arg);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2];
    switch (key) {
      case 'only': {
        const v = String(val ?? '').toLowerCase();
        const map = {
          tex: 'tex',
          texture: 'tex',
          textures: 'tex',
          hdri: 'hdri',
          hdr: 'hdri',
          hdris: 'hdri',
          audio: 'audio',
          sfx: 'audio',
          sounds: 'audio',
        };
        if (!map[v])
          throw new Error('unknown --only value: ' + v + ' (expected tex|hdri|audio)');
        opts.only = map[v];
        break;
      }
      case 'limit': {
        const n = Number.parseInt(String(val ?? ''), 10);
        if (!Number.isFinite(n) || n < 0) throw new Error('bad --limit value: ' + val);
        opts.limit = n === 0 ? Infinity : n;
        break;
      }
      case 'dry-run':
        opts.dryRun = true;
        break;
      case 'out':
        opts.out = String(val ?? '');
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
  'Umbra asset pipeline',
  '',
  '  node tools/fetch-assets.mjs [--only=tex|hdri|audio] [--limit=N] [--dry-run] [--out=DIR]',
  '',
  '  --only   tex | hdri | audio   fetch a single asset class (default: all three)',
  '  --limit  N                    cap items per asset class (default: no cap)',
  '  --dry-run                    print the plan, download nothing',
  '  --out    DIR                  output root (default: public/assets)',
  '',
  '  Layout: textures/<set>/{Color,NormalGL,Roughness,AmbientOcclusion,Displacement}.jpg',
  '          hdri/<id>_1k.hdr',
  '          audio/<category>/<name>.mp3',
  '          manifest.json, CREDITS.md',
  '',
].join('\n');

/* ------------------------------------------------------------- http utils */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildHeaders(opts = {}) {
  const headers = { 'user-agent': UA, accept: '*/*' };
  if (opts.referer) headers.referer = opts.referer;
  return headers;
}

/**
 * GET a URL with retries and exponential backoff. Returns the Response on success.
 * Throws the last error after MAX_ATTEMPTS attempts.
 */
async function httpGet(url, opts = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        headers: buildHeaders(opts),
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        await res.arrayBuffer().catch(() => {});
        throw new Error('HTTP ' + res.status + ' ' + res.statusText);
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_ATTEMPTS) {
        const wait = BACKOFF_BASE_MS * 2 ** (attempt - 1);
        log(
          '    retry ' +
            attempt +
            '/' +
            MAX_ATTEMPTS +
            ' in ' +
            wait +
            'ms (' +
            err.message +
            ')',
        );
        await sleep(wait);
      }
    }
  }
  throw lastErr;
}

/** Download a URL to a file. Retries, writes to a .part file, then renames. */
async function downloadToFile(url, dest, opts = {}) {
  const tmp = dest + '.part';
  let lastErr;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await httpGet(url, opts);
      await mkdir(dirname(dest), { recursive: true });
      await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
      await rename(tmp, dest);
      return (await stat(dest)).size;
    } catch (err) {
      lastErr = err;
      await rm(tmp, { force: true }).catch(() => {});
      if (attempt < MAX_ATTEMPTS) {
        const wait = BACKOFF_BASE_MS * 2 ** (attempt - 1);
        log(
          '    retry ' +
            attempt +
            '/' +
            MAX_ATTEMPTS +
            ' in ' +
            wait +
            'ms (' +
            err.message +
            ')',
        );
        await sleep(wait);
      }
    }
  }
  throw lastErr;
}

/* --------------------------------------------------------------- zip / tar */

/**
 * Extract a zip archive into destDir. Only members whose name ends with one of
 * wantedSuffixes are kept. Tries tar, then bsdtar, then a built-in pure-JS
 * reader, so the pipeline runs on any CI image with nothing but Node installed.
 */
export async function extractZip(zipPath, destDir, wantedSuffixes, opts = {}) {
  await mkdir(destDir, { recursive: true });
  let extracted = [];
  // Archive member names and the wanted suffixes are compared case-insensitively.
  const suffixes = wantedSuffixes.map((s) => s.toLowerCase());

  const collect = async () => {
    extracted = [];
    for (const entry of await readdir(destDir, { withFileTypes: true })) {
      if (entry.isFile()) extracted.push(entry.name);
    }
  };
  const wanted = (names) => {
    const lower = names.map((n) => n.toLowerCase());
    return REQUIRED_MAPS.every((m) =>
      lower.some((n) => n.endsWith('_' + m.toLowerCase() + '.jpg')),
    );
  };

  for (const cmd of opts.preferTar === false ? [] : ['tar', 'bsdtar']) {
    try {
      await execFileAsync(cmd, ['-xf', zipPath, '-C', destDir], {
        timeout: REQUEST_TIMEOUT_MS,
      });
      await collect();
      if (wanted(extracted)) {
        log('    extracted via ' + cmd);
        return extracted;
      }
      log('    ' + cmd + ' extraction incomplete, trying built-in zip reader');
    } catch {
      /* fall through to the next extractor */
    }
    await rm(destDir, { recursive: true, force: true });
    await mkdir(destDir, { recursive: true });
  }

  // Built-in reader: central directory + inflateRaw, no external tools required.
  extracted = [];
  const buf = await readFile(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0)
    throw new Error('not a zip archive (no end-of-central-directory record)');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50)
      throw new Error('corrupt central directory');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    if (suffixes.some((s) => name.toLowerCase().endsWith(s))) {
      const raw = buf.subarray(dataStart, dataStart + compSize);
      let content;
      if (method === 0) content = Buffer.from(raw);
      else if (method === 8) content = inflateRawSync(raw);
      else
        throw new Error(
          'unsupported zip compression method ' + method + ' for ' + name,
        );
      await writeFile(join(destDir, basename(name)), content);
      extracted.push(basename(name));
    }
    off += 46 + nameLen + extraLen + commentLen;
  }
  log('    extracted via built-in zip reader');
  return extracted;
}

/* ------------------------------------------------------------------ utils */

async function isNonEmpty(path) {
  try {
    const s = await stat(path);
    return s.isFile() && s.size > 0;
  } catch {
    return false;
  }
}

/** Which of the standard maps exist (and are non-empty) inside a set directory. */
async function presentMaps(setDir) {
  const out = [];
  for (const map of MAPS) {
    if (await isNonEmpty(join(setDir, map + '.jpg'))) out.push(map);
  }
  return out;
}

async function dirSize(dir) {
  let total = 0;
  try {
    for (const name of await readdir(dir)) {
      const s = await stat(join(dir, name)).catch(() => null);
      if (s && s.isFile()) total += s.size;
    }
  } catch {
    /* ignore */
  }
  return total;
}

/* --------------------------------------------------------------- fetchers */

export async function fetchAmbientCgTexture(entry, outDir, results) {
  const setDir = join(outDir, 'textures', entry.set);
  const targets = MAPS.map((m) => join(setDir, m + '.jpg'));
  const present = await Promise.all(targets.map(isNonEmpty));
  if (present.every(Boolean)) {
    const size = await dirSize(setDir);
    results.push({
      id: entry.id,
      skipped: true,
      size,
      maps: await presentMaps(setDir),
    });
    log('  skip  ' + entry.id.padEnd(20) + ' (already present)');
    return;
  }
  await mkdir(setDir, { recursive: true });

  const zipUrl =
    entry.zipUrl || 'https://ambientcg.com/get?file=' + entry.assetId + '_1K-JPG.zip';
  const zipPath = join(outDir, '.tmp', entry.assetId + '.zip');
  await mkdir(dirname(zipPath), { recursive: true });
  await downloadToFile(zipUrl, zipPath);

  const tmpExtract = join(outDir, '.tmp', entry.set + '-extract');
  let found = [];
  try {
    const names = await extractZip(zipPath, tmpExtract, Object.values(MAP_SUFFIX));
    for (const map of MAPS) {
      const suffix = MAP_SUFFIX[map].toLowerCase();
      const member = names.find((n) => n.toLowerCase().endsWith(suffix));
      if (!member) {
        if (REQUIRED_MAPS.includes(map))
          throw new Error('required map ' + map + ' missing from archive');
        log(
          '    note  ' +
            entry.id.padEnd(18) +
            'archive has no ' +
            map +
            ' map (optional)',
        );
        continue;
      }
      await rename(join(tmpExtract, member), join(setDir, map + '.jpg'));
      found.push(map);
    }
  } finally {
    await rm(tmpExtract, { recursive: true, force: true }).catch(() => {});
    await rm(zipPath, { force: true }).catch(() => {});
  }
  const size = await dirSize(setDir);
  results.push({ id: entry.id, size, maps: found });
  log('  ok    ' + entry.id.padEnd(20) + fmtBytes(size) + '  maps: ' + found.join(','));
}

export async function fetchPolyHavenTexture(entry, outDir, results) {
  const setDir = join(outDir, 'textures', entry.set);
  const targets = MAPS.map((m) => join(setDir, m + '.jpg'));
  const present = await Promise.all(targets.map(isNonEmpty));
  if (present.every(Boolean)) {
    const size = await dirSize(setDir);
    results.push({
      id: entry.id,
      skipped: true,
      size,
      maps: await presentMaps(setDir),
    });
    log('  skip  ' + entry.id.padEnd(20) + ' (already present)');
    return;
  }
  await mkdir(setDir, { recursive: true });
  for (const map of MAPS) {
    const url = entry.urls?.[map];
    if (!url) throw new Error('no source url for map ' + map);
    await downloadToFile(url, join(setDir, map + '.jpg'));
  }
  const size = await dirSize(setDir);
  results.push({ id: entry.id, size, maps: await presentMaps(setDir) });
  log('  ok    ' + entry.id.padEnd(20) + fmtBytes(size));
}

async function fetchHdri(entry, outDir, results) {
  const rel = join('hdri', entry.id + '_1k.hdr');
  const dest = join(outDir, rel);
  if (await isNonEmpty(dest)) {
    results.push({
      id: entry.id,
      skipped: true,
      size: (await stat(dest)).size,
      file: rel,
    });
    log('  skip  ' + entry.id.padEnd(20) + ' (already present)');
    return;
  }
  await mkdir(dirname(dest), { recursive: true });
  const size = await downloadToFile(entry.url, dest);
  results.push({ id: entry.id, size, file: rel });
  log('  ok    ' + entry.id.padEnd(20) + fmtBytes(size));
}

async function fetchAudio(entry, outDir, results) {
  const rel = join('audio', entry.category, entry.file);
  const dest = join(outDir, rel);
  if (await isNonEmpty(dest)) {
    results.push({
      id: entry.id,
      skipped: true,
      size: (await stat(dest)).size,
      file: rel,
    });
    log('  skip  ' + entry.id.padEnd(20) + ' (already present)');
    return;
  }
  await mkdir(dirname(dest), { recursive: true });
  const size = await downloadToFile(entry.url, dest, { referer: 'https://mixkit.co/' });
  results.push({ id: entry.id, size, file: rel });
  log('  ok    ' + entry.id.padEnd(20) + fmtBytes(size));
}

/* --------------------------------------------------------------- manifest */

async function fileSize(outDir, rel) {
  try {
    return (await stat(join(outDir, rel))).size;
  } catch {
    return 0;
  }
}

/**
 * Build the output manifest entries for the classes that were processed.
 * Every entry carries id, path, size, source and license.
 */
async function buildOutputManifest(src, classes, outDir) {
  const out = { textures: [], hdri: [], audio: [] };

  if (classes.tex) {
    for (const r of classes.tex.ok) {
      const entry = src.textures.find((t) => t.id === r.id);
      if (!entry) continue;
      const setRel = toPosix(join('textures', entry.set));
      const maps = {};
      const mapSizes = {};
      const have = r.maps ?? MAPS;
      for (const map of MAPS) {
        if (!have.includes(map)) {
          maps[MAP_KEY[map]] = null;
          mapSizes[MAP_KEY[map]] = 0;
          continue;
        }
        const rel = setRel + '/' + map + '.jpg';
        maps[MAP_KEY[map]] = rel;
        mapSizes[MAP_KEY[map]] = await fileSize(outDir, rel);
      }
      out.textures.push({
        id: entry.id,
        path: setRel,
        maps,
        mapSizes,
        size: r.size ?? 0,
        source: entry.provider === 'ambientcg' ? entry.zipUrl : entry.urls?.Color,
        sourcePage: entry.page,
        sourceAssetId: entry.assetId,
        provider: entry.provider,
        title: entry.title,
        license: entry.license,
        use: entry.use,
      });
    }
  }

  if (classes.hdri) {
    for (const r of classes.hdri.ok) {
      const entry = src.hdri.find((h) => h.id === r.id);
      if (!entry) continue;
      const rel = toPosix(r.file);
      out.hdri.push({
        id: entry.id,
        file: rel,
        path: rel,
        size: r.size ?? 0,
        source: entry.url,
        sourcePage: entry.page,
        title: entry.title,
        license: entry.license,
        use: entry.use,
      });
    }
  }

  if (classes.audio) {
    for (const r of classes.audio.ok) {
      const entry = src.audio.find((a) => a.id === r.id);
      if (!entry) continue;
      const rel = toPosix(r.file);
      out.audio.push({
        id: entry.id,
        file: rel,
        path: rel,
        category: entry.category,
        size: r.size ?? 0,
        source: entry.url,
        sourcePage: entry.page,
        title: entry.title,
        duration: entry.duration,
        provider: entry.provider,
        license: entry.license,
        use: entry.use,
        // Whether the game plays this recording, from the entry's own
        // `played` metadata in tools/asset-manifest.json.
        //
        // The engine resolves a published recording FIRST (decodeAudioData,
        // synthesis only as fallback), so an entry marked played is heard
        // whenever the game asks for its id. Unmarked entries stay false:
        // published-but-unheard must never read as heard.
        played: entry.played === true,
      });
    }
  }

  return out;
}

/**
 * CREDITS.md lists every asset present in the output manifest, with its source
 * URL and licence, so the file always covers the whole shipped asset set.
 */
function buildCredits(src, manifest) {
  const L = [];
  L.push('# Asset Credits');
  L.push('');
  L.push('Every asset shipped with Umbra, with its source URL and licence.');
  L.push('Generated by tools/fetch-assets.mjs from tools/asset-manifest.json.');
  L.push('');
  L.push('| Provider | Licence | Terms |');
  L.push('| --- | --- | --- |');
  for (const [key, l] of Object.entries(src.licenses)) {
    L.push('| ' + key + ' | ' + l.name + ' | ' + l.url + ' |');
  }
  L.push('');

  if (manifest.textures.length) {
    L.push('## Textures');
    L.push('');
    L.push(
      'Each set contains Color / NormalGL / Roughness / AmbientOcclusion / Displacement.',
    );
    L.push('');
    L.push('| Asset | Set | Provider | Source URL | Source page | Licence | Path |');
    L.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const m of manifest.textures) {
      const e = src.textures.find((t) => t.id === m.id);
      if (!e) continue;
      L.push(
        '| ' +
          e.title +
          ' | ' +
          e.set +
          ' | ' +
          e.provider +
          ' | ' +
          m.source +
          ' | ' +
          e.page +
          ' | ' +
          e.license +
          ' | ' +
          m.path +
          '/ |',
      );
    }
    L.push('');
  }

  if (manifest.hdri.length) {
    L.push('## HDRIs');
    L.push('');
    L.push('| Asset | Source URL | Source page | Licence | Path |');
    L.push('| --- | --- | --- | --- | --- |');
    for (const m of manifest.hdri) {
      const e = src.hdri.find((h) => h.id === m.id);
      if (!e) continue;
      L.push(
        '| ' +
          e.title +
          ' | ' +
          m.source +
          ' | ' +
          e.page +
          ' | ' +
          e.license +
          ' | ' +
          m.path +
          ' |',
      );
    }
    L.push('');
  }

  if (manifest.audio.length) {
    L.push('## Audio (real recorded sound effects)');
    L.push('');
    if (manifest.playback) {
      L.push(
        (manifest.playback.recordedFilesPlayedByTheGame
          ? 'The engine plays published recordings first (synthesis is the fallback): '
          : 'These are fetched and published, and the game does not play them: ') +
          manifest.playback.why,
      );
      L.push('');
    }
    L.push('| Asset | Category | Title | Source URL | Source page | Licence | Path |');
    L.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const m of manifest.audio) {
      const e = src.audio.find((a) => a.id === m.id);
      if (!e) continue;
      L.push(
        '| ' +
          m.id +
          ' | ' +
          m.category +
          ' | ' +
          e.title +
          ' | ' +
          m.source +
          ' | ' +
          e.page +
          ' | ' +
          m.license +
          ' | ' +
          m.path +
          ' |',
      );
    }
    L.push('');
  }

  if (src.missing?.length) {
    L.push('## Missing / procedurally substituted');
    L.push('');
    L.push(
      'These could not be sourced from the open-licence catalogues. The game falls back to the',
    );
    L.push(
      'procedural generator (tools/gen-textures.mjs) or to the documented substitute below, so it',
    );
    L.push('never hard-fails on a missing asset.');
    L.push('');
    L.push('| Asset | Kind | Why missing | Substitute | Procedural fallback |');
    L.push('| --- | --- | --- | --- | --- |');
    for (const m of src.missing) {
      L.push(
        '| ' +
          m.id +
          ' | ' +
          m.kind +
          ' | ' +
          m.reason +
          ' | ' +
          (m.proxy ?? 'none') +
          ' | ' +
          m.fallback +
          ' |',
      );
    }
    L.push('');
  }

  return L.join('\n');
}

/* ------------------------------------------------------------------- main */

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error('[assets] ' + err.message);
    console.error(HELP);
    process.exit(0);
  }
  if (opts.help) {
    console.log(HELP);
    process.exit(0);
  }

  const outDir = opts.out
    ? resolve(process.cwd(), opts.out)
    : join(REPO_ROOT, 'public', 'assets');

  const src = JSON.parse(await readFile(MANIFEST_SRC, 'utf8'));

  const want = (cls) => !opts.only || opts.only === cls;
  const pick = (arr) => (opts.limit === Infinity ? arr : arr.slice(0, opts.limit));

  const plan = {
    tex: want('tex') ? pick(src.textures) : [],
    hdri: want('hdri') ? pick(src.hdri) : [],
    audio: want('audio') ? pick(src.audio) : [],
  };

  /* ---- dry run --------------------------------------------------------- */
  if (opts.dryRun) {
    console.log('[assets] DRY RUN - no files will be written');
    console.log('[assets] out: ' + outDir);
    console.log('');
    let planTotal = 0;
    for (const t of plan.tex) {
      const url = t.provider === 'ambientcg' ? t.zipUrl : t.urls?.Color;
      const mb = t.zipSize ? fmtBytes(t.zipSize) : 'polyhaven 1k jpg';
      console.log(
        '[plan] tex   ' +
          t.set.padEnd(20) +
          t.provider.padEnd(11) +
          String(t.assetId).padEnd(17) +
          '-> textures/' +
          t.set +
          '/{' +
          MAPS.join(',') +
          '}.jpg  ' +
          mb,
      );
      console.log('       url:  ' + url);
      if (t.provider === 'polyhaven') {
        for (const m of MAPS) console.log('       ' + m.padEnd(20) + t.urls[m]);
      }
      planTotal++;
    }
    for (const h of plan.hdri) {
      console.log(
        '[plan] hdri  ' +
          h.id.padEnd(20) +
          'polyhaven'.padEnd(11) +
          h.id.padEnd(17) +
          '-> hdri/' +
          h.id +
          '_1k.hdr',
      );
      console.log('       url:  ' + h.url);
      planTotal++;
    }
    for (const a of plan.audio) {
      console.log(
        '[plan] audio ' +
          a.id.padEnd(20) +
          'mixkit'.padEnd(11) +
          String(a.assetId).padEnd(17) +
          '-> audio/' +
          a.category +
          '/' +
          a.file +
          '   ' +
          a.duration,
      );
      console.log('       url:  ' + a.url);
      planTotal++;
    }
    console.log('');
    console.log(
      '[plan] textures ' +
        plan.tex.length +
        ' | hdri ' +
        plan.hdri.length +
        ' | audio ' +
        plan.audio.length +
        ' | total ' +
        planTotal,
    );
    if (src.missing?.length)
      console.log(
        '[plan] documented missing entries: ' +
          src.missing.length +
          ' (procedural fallbacks)',
      );
    console.log('[assets] dry run complete');
    process.exit(0);
  }

  /* ---- real run -------------------------------------------------------- */
  await mkdir(outDir, { recursive: true });
  for (const d of ['textures', 'hdri', 'audio', 'models']) {
    await mkdir(join(outDir, d), { recursive: true });
  }

  const classes = {};
  const summary = {};

  for (const cls of ['tex', 'hdri', 'audio']) {
    const items = plan[cls];
    if (!items.length) continue;
    const ok = [];
    const failed = [];
    let skipped = 0;
    console.log('[assets] ' + cls + ': ' + items.length + ' item(s)');
    for (const item of items) {
      try {
        const results = [];
        if (cls === 'tex') {
          if (item.provider === 'ambientcg')
            await fetchAmbientCgTexture(item, outDir, results);
          else await fetchPolyHavenTexture(item, outDir, results);
        } else if (cls === 'hdri') {
          await fetchHdri(item, outDir, results);
        } else {
          await fetchAudio(item, outDir, results);
        }
        const r = results[0];
        if (r.skipped) skipped++;
        ok.push(r);
      } catch (err) {
        failed.push({ id: item.id, error: err.message });
        log('  FAIL  ' + String(item.id).padEnd(20) + err.message);
      }
    }
    classes[cls] = { ok, failed, skipped };
    summary[cls] = { succeeded: ok.length, failed: failed.length, skipped };
  }

  /* ---- merge into manifest.json ---------------------------------------- */
  let manifest = {
    generated: new Date().toISOString(),
    textures: [],
    hdri: [],
    audio: [],
    models: [],
  };
  const existingPath = join(outDir, 'manifest.json');
  if (existsSync(existingPath)) {
    try {
      const prev = JSON.parse(await readFile(existingPath, 'utf8'));
      manifest = {
        generated: prev.generated ?? manifest.generated,
        textures: Array.isArray(prev.textures) ? prev.textures : [],
        hdri: Array.isArray(prev.hdri) ? prev.hdri : [],
        audio: Array.isArray(prev.audio) ? prev.audio : [],
        models: Array.isArray(prev.models) ? prev.models : [],
      };
    } catch {
      log('[assets] existing manifest.json is unreadable, starting a fresh one');
    }
  }

  const built = await buildOutputManifest(src, classes, outDir);
  // Keep entries this run did not produce (the in-repo procedural sets and
  // the generated sky): their files ship in the artifact, and replacing
  // the arrays wholesale dropped them from the shipped manifest, leaving
  // those slots flat in the built game even though the PNGs were present.
  const mergeEntries = (prev, next) => [
    ...next,
    ...prev.filter((p) => p && !next.some((n) => n.id === p.id)),
  ];
  if (classes.tex) manifest.textures = mergeEntries(manifest.textures, built.textures);
  if (classes.hdri) manifest.hdri = mergeEntries(manifest.hdri, built.hdri);
  if (classes.audio) manifest.audio = mergeEntries(manifest.audio, built.audio);
  manifest.generated = new Date().toISOString();
  if (src.missing) manifest.missing = src.missing;
  // What the game plays, in the manifest the game reads.
  if (src.playback) manifest.playback = src.playback;

  // Track download failures so tools/gen-textures.mjs can fill the gaps.
  const prevFailed = Array.isArray(manifest.failed) ? manifest.failed : [];
  const newFailed = [];
  for (const cls of ['tex', 'hdri', 'audio']) {
    for (const f of classes[cls]?.failed ?? [])
      newFailed.push({ id: f.id, class: cls, error: f.error });
  }
  manifest.failed = [
    ...prevFailed.filter((f) => !newFailed.some((n) => n.id === f.id)),
    ...newFailed,
  ];

  await writeFile(
    join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
  await writeFile(join(outDir, 'CREDITS.md'), buildCredits(src, manifest));
  await rm(join(outDir, '.tmp'), { recursive: true, force: true }).catch(() => {});

  /* ---- summary --------------------------------------------------------- */
  console.log('');
  console.log('[assets] summary');
  console.log('  class      succeeded  failed  skipped');
  console.log('  ---------  ---------  ------  -------');
  let ts = 0;
  let tf = 0;
  let tk = 0;
  for (const cls of ['tex', 'hdri', 'audio']) {
    const s = summary[cls];
    if (!s) continue;
    ts += s.succeeded;
    tf += s.failed;
    tk += s.skipped;
    console.log(
      '  ' +
        cls.padEnd(11) +
        String(s.succeeded).padStart(9) +
        String(s.failed).padStart(8) +
        String(s.skipped).padStart(9),
    );
  }
  console.log(
    '  ' +
      'TOTAL'.padEnd(11) +
      String(ts).padStart(9) +
      String(tf).padStart(8) +
      String(tk).padStart(9),
  );
  if (tf > 0) {
    console.log('');
    console.log(
      '[assets] failures (the run continues; the game falls back to procedural assets):',
    );
    for (const cls of ['tex', 'hdri', 'audio']) {
      for (const f of classes[cls]?.failed ?? [])
        console.log('  ' + cls + ' ' + f.id + ': ' + f.error);
    }
  }
  console.log('');
  console.log('[assets] manifest : ' + toPosix(join(outDir, 'manifest.json')));
  console.log('[assets] credits  : ' + toPosix(join(outDir, 'CREDITS.md')));
  console.log('[assets] done');
  process.exit(0);
}

// Only run when invoked directly, so the helpers stay importable for tests.
const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((err) => {
    console.error('[assets] fatal: ' + (err && err.stack ? err.stack : err));
    process.exit(0);
  });
}
