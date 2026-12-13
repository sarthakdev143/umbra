// Placeholder. The real asset pipeline (ambientCG / Poly Haven / mixkit) replaces this file.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = process.cwd();
const ASSETS = join(ROOT, 'public', 'assets');

for (const dir of ['textures', 'hdri', 'audio', 'models']) {
  await mkdir(join(ASSETS, dir), { recursive: true });
}
await writeFile(
  join(ASSETS, 'manifest.json'),
  JSON.stringify({ generated: new Date().toISOString(), textures: [], hdri: [], audio: [], models: [] }, null, 2)
);
console.log('[assets] placeholder manifest written');
