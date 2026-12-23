/**
 * Every inspector on disk is bound to the contract, and every inspector the
 * contract names is on disk.
 *
 * An inspector that no validator runs is a test nobody runs, and it looks
 * exactly like a test that is being run. The contract is where the promises
 * of the repository live, so an inspector belongs there or it does not exist.
 *
 * Usage: node tools/check-inspectors-bound.mjs [contract.json]
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOOLS = join(ROOT, 'tools');

const contractArg = process.argv[2] ?? '.gravitas/contracts/core-systems.json';
const contract = JSON.parse(readFileSync(join(ROOT, contractArg), 'utf8'));

/** Every inspector in the repository. */
const onDisk = new Set(
  readdirSync(TOOLS)
    .filter((name) => /^inspect-.*\.ts$/.test(name))
    .map((name) => 'tools/' + name),
);

/** Every inspector the contract names. */
const bound = new Set(
  (contract.validators ?? [])
    .flatMap((v) => v.command ?? [])
    .filter((token) => /^tools\/inspect-.*\.ts$/.test(token)),
);

const unbound = [...onDisk].filter((p) => !bound.has(p)).sort();
const missing = [...bound].filter((p) => !onDisk.has(p)).sort();

if (unbound.length) {
  console.error('inspectors on disk but unbound: ' + unbound.join(', '));
}
if (missing.length) {
  console.error('bound in the contract but missing on disk: ' + missing.join(', '));
}
if (unbound.length || missing.length) {
  process.exit(1);
}
console.log('inspectors bound exactly: ' + onDisk.size);
