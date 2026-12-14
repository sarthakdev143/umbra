// commit-msg hook: enforce Conventional Commits.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) process.exit(0);

const msg = readFileSync(file, 'utf8').trim();
const subject = msg.split('\n')[0];

const TYPES = [
  'feat',
  'fix',
  'chore',
  'docs',
  'refactor',
  'test',
  'build',
  'ci',
  'perf',
  'revert',
];
const pattern = '^(' + TYPES.join('|') + ')(!)?(\\([a-z0-9\\-]+\\))?: .+';
const re = new RegExp(pattern);

if (msg.startsWith('Merge ') || msg.startsWith('Revert ') || msg.startsWith('WIP ')) {
  process.exit(0);
}

if (!re.test(subject)) {
  console.error('[commit-msg] Commit message must follow Conventional Commits.');
  console.error('[commit-msg] Expected: type(scope): description');
  console.error('[commit-msg] Allowed types: ' + TYPES.join(', '));
  console.error('[commit-msg] Got: ' + subject);
  process.exit(1);
}
process.exit(0);
