/**
 * Where the Gravitas reliability runtime lives.
 *
 * The package says where its scripts are, and it is usually right. But the
 * installer can put the runtime assets somewhere the package does not look:
 * pip writes them under the interpreter's data directory, which on a system
 * interpreter is /usr/local/share, while the package looks under the prefix
 * (/usr/share) and under the user directory. When that happens the gate says
 * "runtime assets not found" and every validator fails with exit 2, which
 * looks like a broken repository and is not one.
 *
 * So the places are searched here as well, and the first one that holds the
 * validator runner wins.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** The directory the runtime's modules live in, if it can be found. */
export function runtimeCandidates(python, repo) {
  const candidates = [];

  const probe = spawnSync(
    python,
    ['-c', 'import gravitas_cli; print(gravitas_cli.SCRIPTS)'],
    { cwd: repo, encoding: 'utf8' },
  );
  if (probe.status === 0) candidates.push(probe.stdout.trim());

  // Where the installer says it put the runtime: the distribution's own
  // record of its files knows the answer exactly, wherever the installer
  // decided to write them.
  const installed = spawnSync(
    python,
    [
      '-c',
      'import importlib.metadata as md;' +
        ' dist = md.distribution("gravitas-agent-runtime");' +
        ' [print(dist.locate_file(f)) for f in (dist.files or [])' +
        ' if str(f).endswith("validator_runner.py")]',
    ],
    { cwd: repo, encoding: 'utf8' },
  );
  if (installed.status === 0) {
    for (const line of installed.stdout.trim().split(/\r?\n/)) {
      if (line) candidates.push(join(line, '..'));
    }
  }

  const places = spawnSync(
    python,
    [
      '-c',
      'import sysconfig, sys;' +
        ' print(sysconfig.get_path("data"));' +
        ' print(sysconfig.get_path("data", scheme="posix_user"));' +
        ' print(sys.prefix)',
    ],
    { cwd: repo, encoding: 'utf8' },
  );
  if (places.status === 0) {
    const [data, userData, prefix] = places.stdout.trim().split(/\r?\n/);
    const roots = [
      join(data, 'share'),
      data,
      join(userData, 'share'),
      userData,
      join(prefix, 'share'),
      join(prefix, 'local', 'share'),
    ];
    for (const root of roots) {
      if (!root) continue;
      candidates.push(
        join(root, 'gravitas', 'plugins', 'gravitas-antigravity', 'scripts'),
      );
    }
  }

  // A checkout of the harness beside the repository, for a machine that has
  // one and no installed package.
  candidates.push(
    join(repo, 'reference', 'gravitas', 'plugins', 'gravitas-antigravity', 'scripts'),
  );

  return candidates.filter(Boolean);
}

/**
 * The runtime, or nothing.
 *
 * The scripts directory holds the validator runner and the modules it
 * imports; the console script verifies the ledger and writes the receipt.
 * The environment carries the scripts directory on the path, because the
 * runtime's modules are imported by name.
 */
export function resolveRuntime(python, repo) {
  const candidates = runtimeCandidates(python, repo);
  const scripts = candidates.find((dir) =>
    existsSync(join(dir, 'validator_runner.py')),
  );
  if (!scripts) return { found: false, candidates, scripts: null };

  const cli = spawnSync(
    python,
    ['-c', 'import gravitas_cli; print(gravitas_cli.__file__)'],
    { cwd: repo, encoding: 'utf8' },
  ).stdout.trim();

  return {
    found: true,
    candidates,
    scripts,
    cli,
    env: {
      PYTHONPATH: [scripts, process.env.PYTHONPATH].filter(Boolean).join(delimiter),
    },
  };
}
