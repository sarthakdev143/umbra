/**
 * Rank the slowest e2e tests from Playwright JSON reports.
 *
 * The harness's human log (line reporter) carries only per-file totals, so
 * per-test durations are unrecoverable after the fact. When a gate run sets
 * UMBRA_E2E_JSON_REPORT per leg (see tools/gravitas-gate.mjs), each leg also
 * leaves an e2e-<VALIDATOR_ID>.json report; this tool consumes a directory
 * of them and answers "which tests are eating the wall clock, and how close
 * are they to their timeouts".
 *
 * Report shape (Playwright 1.66, node_modules/playwright/types/
 * testReporter.d.ts): { config, suites, errors, stats } (:282-292) with
 * suites nesting via JSONReportSuite.specs/suites (:294-301), specs carrying
 * file/line/tests (:303-312), tests carrying results[] + status (:314-322),
 * and each result carrying duration in milliseconds (:329-350, field :334).
 *
 * Ranking choice: a test's duration is the SUM of its attempts
 * (results[].duration), because that is the wall time the test actually
 * cost; the attempt count is shown whenever it is above one (retried tests
 * have one result per attempt via the retry index, :339). Skipped tests are
 * excluded from the ranking but counted. Reports with no executed results
 * at all (--list output) are flagged listing-only and never ranked as 0 ms.
 *
 * Usage: node tools/analyze-e2e-reports.mjs <reportDir>
 *
 * Exit codes: 0 when at least one valid report was read; 1 when none was
 * (invalid files warn by name and are skipped); 2 on usage errors.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dirArg = process.argv[2];
if (!dirArg) {
  console.error('usage: node tools/analyze-e2e-reports.mjs <reportDir>');
  process.exit(2);
}
const dir = resolve(dirArg);

let entries;
try {
  if (!statSync(dir).isDirectory()) throw new Error('not a directory');
  entries = readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
} catch (err) {
  console.error('cannot read report directory ' + dir + ': ' + err.message);
  process.exit(1);
}

/** Every spec in a suite tree, in document order. */
const allSpecs = (suites) => {
  const specs = [];
  for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) specs.push(spec);
    specs.push(...allSpecs(suite.suites));
  }
  return specs;
};

const ranked = [];
const perReport = [];
let skippedTests = 0;
let validReports = 0;

for (const name of entries) {
  const path = join(dir, name);
  let report;
  try {
    report = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    console.log('WARN ' + name + ': not parseable JSON (' + err.message + '), skipped');
    continue;
  }
  if (!report || !Array.isArray(report.suites)) {
    console.log(
      'WARN ' + name + ': not a Playwright JSON report (no suites array), skipped',
    );
    continue;
  }
  validReports += 1;
  const specs = allSpecs(report.suites);
  const tests = specs.flatMap((spec) =>
    (spec.tests ?? []).map((test) => ({ spec, test })),
  );
  const executed = tests.filter(({ test }) =>
    (test.results ?? []).some((r) => r.duration > 0),
  );
  const listingOnly = tests.length > 0 && executed.length === 0;
  if (listingOnly) {
    console.log(
      'LISTING-ONLY ' +
        name +
        ': no executed results (' +
        tests.length +
        ' tests listed), excluded from ranking',
    );
  }
  let reportTotal = 0;
  let reportRanked = 0;
  let reportSkipped = 0;
  if (!listingOnly) {
    for (const { spec, test } of tests) {
      if (test.status === 'skipped') {
        reportSkipped += 1;
        continue;
      }
      const attempts = test.results ?? [];
      const duration = attempts.reduce((sum, r) => sum + (r.duration ?? 0), 0);
      reportTotal += duration;
      reportRanked += 1;
      ranked.push({
        duration,
        attempts: attempts.length,
        file: name,
        specFile: spec.file ?? '(unknown file)',
        line: spec.line ?? '?',
        title: spec.title ?? test.title ?? '(untitled)',
      });
    }
  }
  skippedTests += reportSkipped;
  perReport.push({
    name,
    ranked: reportRanked,
    skipped: reportSkipped,
    total: reportTotal,
    listingOnly,
    listed: tests.length,
  });
}

if (validReports === 0) {
  console.error('no valid Playwright JSON reports found in ' + dir);
  process.exit(1);
}

console.log(
  '\nPer-validator totals (' +
    validReports +
    ' valid report(s), ' +
    skippedTests +
    ' skipped test(s) excluded):',
);
for (const row of perReport) {
  const total = row.listingOnly ? '(listing-only)' : row.total + ' ms';
  console.log(
    '  ' +
      row.name.padEnd(28) +
      total.padStart(14) +
      '  ranked=' +
      row.ranked +
      ' skipped=' +
      row.skipped +
      (row.listingOnly ? ' listed=' + row.listed : ''),
  );
}

ranked.sort((a, b) => b.duration - a.duration);
console.log(
  '\nTop ' + Math.min(10, ranked.length) + ' slowest tests (summed attempts):',
);
ranked.slice(0, 10).forEach((row, index) => {
  const attempts = row.attempts > 1 ? ' (' + row.attempts + ' attempts)' : '';
  console.log(
    '  ' +
      String(index + 1).padStart(2) +
      '. ' +
      String(Math.round(row.duration)).padStart(8) +
      ' ms  ' +
      row.file +
      '  ' +
      row.specFile +
      ':' +
      row.line +
      '  ' +
      row.title +
      attempts,
  );
});
