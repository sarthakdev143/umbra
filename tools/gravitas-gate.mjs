/**
 * Run a Gravitas task contract and refuse to pass without fresh evidence.
 *
 * The contract declares its acceptance criteria and the validators allowed to
 * satisfy them. This script creates a clean session, runs every required validator
 * through Gravitas' own validator runner (which binds each result to the contract
 * digest and to the worktree snapshot), and then asks Gravitas whether the ledger
 * actually covers the contract.
 *
 * A criterion only counts when a validator that the contract assigns to it passed
 * after the last change to the tree. Self-review and prose are not evidence.
 *
 * Usage: node tools/gravitas-gate.mjs <contract.json> [--repo <dir>]
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveRuntime } from './gravitas-runtime.mjs';

const argv = process.argv.slice(2);
const contractArg = argv.find((a) => !a.startsWith('--'));
const repoFlag = argv.indexOf('--repo');
const repo = resolve(repoFlag >= 0 ? argv[repoFlag + 1] : process.cwd());

if (!contractArg) {
  console.error('usage: node tools/gravitas-gate.mjs <contract.json> [--repo <dir>]');
  process.exit(2);
}

const contractPath = resolve(repo, contractArg);
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));

/** The python that runs Gravitas. */
const python = process.env.UMBRA_PYTHON ?? 'python';

/**
 * The runtime: the validator runner, the console script, and the path the
 * runtime's modules are imported from.
 */
const runtime = resolveRuntime(python, repo);

if (!runtime.found) {
  console.error('The Gravitas runtime was not found. Looked in:');
  for (const dir of runtime.candidates) console.error('  ' + dir);
  console.error('');
  console.error('Install it with:');
  console.error(
    '  python -m pip install git+https://github.com/udaysharmadev/Gravitas.git',
  );
  process.exit(2);
}

console.log('gravitas runtime: ' + runtime.scripts);

/**
 * The validator runner owns the execution and the evidence record. The console
 * script wraps it without a way to set the wall-clock bound, and the browser
 * suite needs longer than the default, so the runner is called directly.
 */
const validatorRunner = join(runtime.scripts, 'validator_runner.py');

/** The console script, which verifies the ledger and writes the receipt. */
const gravitasCli = runtime.cli;

/**
 * The runtime's modules are imported by name, so the directory that holds
 * them has to be on the path of every python the gate runs.
 */
const pythonEnv = { ...process.env, ...runtime.env };

const sessionDir = join(repo, '.gravitas', 'sessions', contract.task_id);
rmSync(sessionDir, { recursive: true, force: true });
mkdirSync(sessionDir, { recursive: true });

/**
 * The anchor store lives outside the session directory, so resetting a ledger
 * leaves a stale anchor behind that points at a head which no longer exists.
 * The gate refuses to pass on that, so the stale anchor is cleared first.
 */
const reset = spawnSync(
  python,
  [
    '-c',
    'import gravitas_cli, sys; from pathlib import Path;' +
      ' from evidence_chain import anchor_path;' +
      ' p = anchor_path(Path(sys.argv[1]));' +
      ' p.unlink(missing_ok=True);' +
      ' print(p)',
    sessionDir,
  ],
  { cwd: repo, encoding: 'utf8', env: pythonEnv },
);
if (reset.status !== 0) {
  console.warn('could not clear the anchor store: ' + (reset.stderr ?? '').trim());
}

writeFileSync(
  join(sessionDir, 'contract.json'),
  JSON.stringify(contract, null, 2) + '\n',
);
writeFileSync(join(sessionDir, 'evidence.jsonl'), '');
writeFileSync(join(sessionDir, 'failures.jsonl'), '');
writeFileSync(join(sessionDir, 'coverage.json'), '{}');
writeFileSync(
  join(sessionDir, 'state.json'),
  JSON.stringify(
    {
      task_id: contract.task_id,
      phase: 'verify',
      completed_criteria: [],
      pending_criteria: (contract.acceptance_criteria ?? []).map((c) => c.id),
      files_touched: [],
      known_failures: [],
    },
    null,
    2,
  ) + '\n',
);

const required = new Set(contract.required_validators ?? []);
const declared = (contract.validators ?? []).filter((v) => required.has(v.id));
if (declared.length === 0) {
  console.error('the contract declares no required validators');
  process.exit(2);
}

let failed = 0;
for (const validator of declared) {
  const run = [
    validatorRunner,
    '--session-dir',
    sessionDir,
    '--validator-id',
    validator.id,
    '--cwd',
    repo,
    '--timeout',
    String(validator.timeout ?? 300),
  ];
  for (const criterion of validator.criterion_ids ?? [])
    run.push('--criterion-id', criterion);
  run.push('--', ...validator.command);

  console.log('\n=== ' + validator.id + ': ' + validator.command.join(' '));
  const result = spawnSync(python, run, {
    cwd: repo,
    stdio: 'inherit',
    shell: false,
    env: pythonEnv,
  });
  if (result.status !== 0) {
    failed += 1;
    console.log('--- ' + validator.id + ' FAILED (exit ' + result.status + ')');
  }
}

console.log('\n=== gravitas verify');
const verify = spawnSync(
  python,
  [gravitasCli, 'verify', '--backfill-anchors', '--session-dir', sessionDir],
  { cwd: repo, encoding: 'utf8', env: pythonEnv },
);
console.log((verify.stdout ?? '').trim());
if (verify.stderr) console.log((verify.stderr ?? '').trim());
let chainValid = false;
try {
  chainValid = JSON.parse(verify.stdout).valid === true;
} catch {
  chainValid = false;
}

const proofPath = join(repo, '.gravitas', 'proof-' + contract.task_id + '.json');
spawnSync(
  python,
  [gravitasCli, 'proof', '--session-dir', sessionDir, '--json', '--output', proofPath],
  { cwd: repo, encoding: 'utf8', env: pythonEnv },
);

let proof = null;
if (existsSync(proofPath)) {
  try {
    proof = JSON.parse(readFileSync(proofPath, 'utf8'));
  } catch {
    proof = null;
  }
}

if (proof) {
  const fresh = proof.evidence_freshness ?? {};
  console.log('\n=== completion receipt');
  console.log('  status                  : ' + proof.status);
  console.log('  criteria fresh and pass : ' + fresh.all_criteria_fresh_pass);
  console.log(
    '  validators fresh and pass: ' + fresh.all_required_validators_fresh_pass,
  );
  for (const criterion of proof.criteria ?? []) {
    console.log(
      '  ' +
        criterion.id +
        ' -> ' +
        criterion.status +
        ' (fresh: ' +
        criterion.fresh +
        ')',
    );
  }
}

const freshPass =
  proof &&
  proof.evidence_freshness &&
  proof.evidence_freshness.all_criteria_fresh_pass === true &&
  proof.evidence_freshness.all_required_validators_fresh_pass === true;

if (failed > 0) {
  console.log('\nVERDICT: FAIL -- ' + failed + ' validator(s) failed');
  process.exit(1);
}
if (!chainValid) {
  console.log('\nVERDICT: FAIL -- the evidence chain does not verify');
  process.exit(1);
}
if (!freshPass) {
  console.log('\nVERDICT: FAIL -- a criterion has no fresh passing validator');
  process.exit(1);
}
console.log(
  '\nVERDICT: PASS -- every acceptance criterion has fresh contract-bound evidence',
);
