// Installs the local git hooks that enforce lint + commit message format.
// Run automatically by the 'prepare' npm script.
import { writeFile, chmod, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const hooksDir = join(process.cwd(), '.git', 'hooks');
if (!existsSync(join(process.cwd(), '.git'))) {
  console.log('[hooks] not a git repository, skipping');
  process.exit(0);
}
await mkdir(hooksDir, { recursive: true });

const preCommit = ['#!/bin/sh', 'node tools/hook-pre-commit.mjs'].join('\n');
const commitMsg = ['#!/bin/sh', 'node tools/hook-commit-msg.mjs "$1"'].join('\n');

await writeFile(join(hooksDir, 'pre-commit'), preCommit, { mode: 0o755 });
await writeFile(join(hooksDir, 'commit-msg'), commitMsg, { mode: 0o755 });
await chmod(join(hooksDir, 'pre-commit'), 0o755);
await chmod(join(hooksDir, 'commit-msg'), 0o755);
console.log('[hooks] installed pre-commit and commit-msg');
