/**
 * Install the Gravitas reliability runtime and its skills.
 *
 * The runtime is a Python package; the skills are markdown that any agent can
 * load. This script installs the package for the current interpreter and copies
 * the skills into the shared skills directory, so every session picks them up.
 *
 * Usage: node tools/install-gravitas.mjs [--python <interpreter>] [--skills <dir>]
 */

import { spawnSync } from 'node:child_process';
import { cp, mkdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = argv.indexOf('--' + name);
  return index >= 0 ? argv[index + 1] : fallback;
};

const python = flag('python', process.env.UMBRA_PYTHON ?? 'python');
const skillsDir = resolve(flag('skills', join(homedir(), '.minimax', 'skills')));
const repo = resolve(
  new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
);

const SKILLS = [
  'gravitas',
  'gravitas-highstakes',
  'gravitas-typescript',
  'gravitas-python',
];

const install = spawnSync(
  python,
  [
    '-m',
    'pip',
    'install',
    '--user',
    'git+https://github.com/udaysharmadev/Gravitas.git',
  ],
  { stdio: 'inherit', shell: false },
);
if (install.status !== 0) {
  console.warn(
    'the package install did not finish cleanly; the skills below still apply',
  );
}

const probe = spawnSync(
  python,
  ['-c', 'import gravitas_cli; print(gravitas_cli.__file__)'],
  {
    encoding: 'utf8',
  },
);
if (probe.status === 0) {
  console.log('gravitas cli: ' + probe.stdout.trim());
}

await mkdir(skillsDir, { recursive: true });
for (const skill of SKILLS) {
  const source = join(repo, '.agents', 'skills', skill);
  const target = join(skillsDir, skill);
  try {
    await stat(join(source, 'SKILL.md'));
  } catch {
    console.warn('skipping ' + skill + ': no SKILL.md in the repository');
    continue;
  }
  await mkdir(dirname(target), { recursive: true });
  await cp(source, target, { recursive: true, force: true });
  console.log('installed skill: ' + target);
}
