// Pre-commit hook: typecheck the project before anything lands.
import { execFileSync } from 'node:child_process';

const isWin = process.platform === 'win32';
const cmd = isWin ? process.execPath : 'npx';
const args = isWin
  ? ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.json']
  : ['tsc', '--noEmit', '-p', 'tsconfig.json'];

try {
  execFileSync(cmd, args, { stdio: 'inherit', cwd: process.cwd() });
} catch {
  console.error('[pre-commit] typecheck failed');
  process.exit(1);
}
console.log('[pre-commit] typecheck passed');
