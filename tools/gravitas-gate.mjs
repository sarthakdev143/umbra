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

import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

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
const probe = spawnSync(
  python,
  [
    '-c',
    'import gravitas_cli; print(gravitas_cli.__file__); print(gravitas_cli.SCRIPTS)',
  ],
  {
    cwd: repo,
    encoding: 'utf8',
  },
);
if (probe.status !== 0) {
  console.error('Gravitas is not installed for this Python. Install it with:');
  console.error(
    '  python -m pip install git+https://github.com/udaysharmadev/Gravitas.git',
  );
  console.error(probe.stderr ?? '');
  process.exit(2);
}
const [gravitasCli, scriptsDir] = probe.stdout.trim().split(/\r?\n/);
/**
 * The validator runner owns the execution and the evidence record. The console
 * script wraps it without a way to set the wall-clock bound, and the browser
 * suite needs longer than the default, so the runner is called directly.
 */
const validatorRunner = join(scriptsDir, 'validator_runner.py');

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
  { cwd: repo, encoding: 'utf8' },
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
// Cheap validators first so a trivial failure is found before the browser legs.
declared.sort((a, b) => (a.timeout ?? 300) - (b.timeout ?? 300));
if (declared.length === 0) {
  console.error('the contract declares no required validators');
  process.exit(2);
}

// Diagnostic checkpoint, refreshed after every validator: if the job is
// killed at its wall-clock cap mid-run, the session artifact still says how
// far the gate got. This is never read for the verdict — the proof and the
// exit code below are the only pass signals — and the next run deletes the
// session directory (above) before writing a fresh one.
const checkpointPath = join(sessionDir, 'checkpoint.json');
const completedIds = [];
const failedIds = [];
const writeCheckpoint = () => {
  const tmpPath = checkpointPath + '.tmp';
  writeFileSync(
    tmpPath,
    JSON.stringify(
      {
        task_id: contract.task_id,
        phase: 'validators',
        completed: [...completedIds],
        failed: [...failedIds],
        total: declared.length,
        updated_at: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n',
  );
  renameSync(tmpPath, checkpointPath);
};
writeCheckpoint();

// Optional per-leg JSON reports: when UMBRA_GATE_JSON_REPORT_DIR names a
// directory, each validator's harness spawn gets
// UMBRA_E2E_JSON_REPORT=<dir>/e2e-<VALIDATOR_ID>.json, so overlapping legs
// (and serial legs alike) never share a report file. Unset, the child env
// is exactly as before — the harness only adds its json reporter then.
const jsonReportDirRaw = process.env.UMBRA_GATE_JSON_REPORT_DIR;
let jsonReportDir;
if (jsonReportDirRaw !== undefined) {
  if (!jsonReportDirRaw.trim()) {
    console.error(
      'UMBRA_GATE_JSON_REPORT_DIR must name a directory; refusing to start',
    );
    process.exit(2);
  }
  jsonReportDir = resolve(jsonReportDirRaw);
  mkdirSync(jsonReportDir, { recursive: true });
}
const jsonReportEnv = (validator) =>
  jsonReportDir
    ? { UMBRA_E2E_JSON_REPORT: join(jsonReportDir, 'e2e-' + validator.id + '.json') }
    : {};

let failed = 0;

const buildRun = (validator) => {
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
  return run;
};

const recordResult = (validator, code, startedAt) => {
  console.log(
    '--- ' +
      validator.id +
      ' took ' +
      Math.round((Date.now() - startedAt) / 1000) +
      's',
  );
  if (code !== 0) {
    failed += 1;
    failedIds.push(validator.id);
    console.log('--- ' + validator.id + ' FAILED (exit ' + code + ')');
  }
  completedIds.push(validator.id);
  writeCheckpoint();
};

const runSerial = (validator) => {
  const startedAt = Date.now();
  const result = spawnSync(python, buildRun(validator), {
    cwd: repo,
    stdio: 'inherit',
    shell: false,
    env: { ...process.env, ...jsonReportEnv(validator) },
  });
  recordResult(validator, result.status ?? 1, startedAt);
};

// Optional overlap (UMBRA_GATE_OVERLAP=1): VAL-005 and VAL-042 run at the
// same time, each with its own preview/relay ports and artifacts root
// (gravitas-e2e reads UMBRA_PREVIEW_PORT / UMBRA_RELAY_PORT /
// UMBRA_ARTIFACTS). UMBRA_BASE/UMBRA_RELAY are set explicitly per leg, to
// exactly the URLs gravitas-e2e derives from the ports (its PREVIEW/RELAY_WS
// defaults), because a parent UMBRA_BASE/UMBRA_RELAY would otherwise leak
// identically into both legs and defeat the port separation. Sharing one
// session is safe: validator_runner appends
// evidence through append_evidence under the session file lock, which
// serializes chain-verify, write and anchor per append; checkpoints are
// written from this single thread between awaits; and both legs write only
// gitignored artifacts, so snapshot freshness is unaffected. Unset, the
// loop below is the plain serial path, unchanged.
const OVERLAP_ENV = {
  'VAL-005': {
    UMBRA_PREVIEW_PORT: '4173',
    UMBRA_RELAY_PORT: '8787',
    UMBRA_ARTIFACTS: 'e2e-artifacts',
    UMBRA_BASE: 'http://127.0.0.1:4173',
    UMBRA_RELAY: 'ws://127.0.0.1:8787/relay',
  },
  'VAL-042': {
    UMBRA_PREVIEW_PORT: '4273',
    UMBRA_RELAY_PORT: '9787',
    UMBRA_ARTIFACTS: 'e2e-artifacts-042',
    UMBRA_BASE: 'http://127.0.0.1:4273',
    UMBRA_RELAY: 'ws://127.0.0.1:9787/relay',
  },
  'VAL-006': {
    UMBRA_PREVIEW_PORT: '4373',
    UMBRA_RELAY_PORT: '10887',
    UMBRA_ARTIFACTS: 'e2e-artifacts-006',
    UMBRA_BASE: 'http://127.0.0.1:4373',
    UMBRA_RELAY: 'ws://127.0.0.1:10887/relay',
  },
  'VAL-044': {
    UMBRA_PREVIEW_PORT: '4473',
    UMBRA_RELAY_PORT: '11887',
    UMBRA_ARTIFACTS: 'e2e-artifacts-044',
    UMBRA_BASE: 'http://127.0.0.1:4473',
    UMBRA_RELAY: 'ws://127.0.0.1:11887/relay',
  },
};
const byId = new Map(declared.map((validator) => [validator.id, validator]));

// Pairs syntax: UMBRA_GATE_OVERLAP_PAIRS="VAL-005+VAL-042;VAL-006+VAL-044"
// (pairs separated by ';', the two members by '+'). Unset, the default is
// the single VAL-005+VAL-042 pair. A validator may appear in at most one
// pair, must exist in the contract and have an OVERLAP_ENV assignment;
// anything else refuses loudly here rather than double-running a leg.
const parseOverlapPairs = () => {
  if (process.env.UMBRA_GATE_OVERLAP !== '1') return [];
  const raw = process.env.UMBRA_GATE_OVERLAP_PAIRS;
  const specs =
    raw && raw.trim()
      ? raw
          .split(';')
          .map((spec) => spec.trim())
          .filter(Boolean)
      : ['VAL-005+VAL-042'];
  const pairs = [];
  const claimed = new Map();
  const refuse = (message) => {
    console.error('UMBRA_GATE_OVERLAP_PAIRS: ' + message + '; refusing to overlap');
    process.exit(2);
  };
  for (const spec of specs) {
    const members = spec
      .split('+')
      .map((part) => part.trim())
      .filter(Boolean);
    if (members.length !== 2 || members[0] === members[1]) {
      refuse('pair "' + spec + '" must name exactly two distinct validators');
    }
    for (const id of members) {
      if (!byId.has(id))
        refuse('unknown validator "' + id + '" in pair "' + spec + '"');
      if (!OVERLAP_ENV[id]) {
        refuse('validator "' + id + '" has no OVERLAP_ENV port assignment');
      }
      if (claimed.has(id)) {
        refuse(
          'validator "' +
            id +
            '" appears in two pairs ("' +
            claimed.get(id) +
            '" and "' +
            spec +
            '")',
        );
      }
      claimed.set(id, spec);
    }
    pairs.push(members);
  }
  return pairs;
};
const overlapPairs = parseOverlapPairs();
const pairById = new Map();
for (const pair of overlapPairs) {
  for (const id of pair) pairById.set(id, pair);
}
const overlapDone = new Set();

const runOverlapped = (validator) =>
  new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const finish = (code, launchFailed) => {
      if (settled) return;
      settled = true;
      if (launchFailed) {
        console.warn(
          '--- ' +
            validator.id +
            ' failed to launch (' +
            code +
            '); running it serially',
        );
        runSerial(validator);
      } else {
        recordResult(validator, code, startedAt);
      }
      resolve();
    };
    console.log('\n=== ' + validator.id + ': ' + validator.command.join(' '));
    let child;
    try {
      child = spawn(python, buildRun(validator), {
        cwd: repo,
        stdio: 'inherit',
        shell: false,
        env: {
          ...process.env,
          ...OVERLAP_ENV[validator.id],
          ...jsonReportEnv(validator),
        },
      });
    } catch (error) {
      finish(error.message, true);
      return;
    }
    child.on('error', (error) => finish(error.message, true));
    child.on('close', (code) => finish(code ?? 1, false));
  });

for (const validator of declared) {
  if (overlapDone.has(validator.id)) continue;
  const pair = pairById.get(validator.id);
  if (pair) {
    console.log('\n=== overlapping ' + pair.join(' + ') + ' (UMBRA_GATE_OVERLAP=1)');
    for (const id of pair) overlapDone.add(id);
    await Promise.all(pair.map((id) => runOverlapped(byId.get(id))));
    continue;
  }
  console.log('\n=== ' + validator.id + ': ' + validator.command.join(' '));
  runSerial(validator);
}

console.log('\n=== gravitas verify');
const verify = spawnSync(
  python,
  [gravitasCli, 'verify', '--backfill-anchors', '--session-dir', sessionDir],
  { cwd: repo, encoding: 'utf8' },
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
  { cwd: repo, encoding: 'utf8' },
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
