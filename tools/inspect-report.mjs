/**
 * How a failed inspector is reported.
 *
 * The report is kept apart from the runner so that it can be tested without
 * the bundler: what a failure says is worth proving, and a proof that needs
 * a whole build to run is a proof nobody runs.
 */

/**
 * The last lines of an inspector's output, for a failure message.
 *
 * The tail is what matters: an inspector prints what it measured and then
 * says what is broken, so the end of its output is the reason.
 *
 * @param {string} output
 * @param {number} [lines]
 * @returns {string}
 */
export function failureReason(output, lines = 40) {
  const all = String(output ?? '')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  return all.slice(-lines).join('\n');
}

/**
 * Print a failure as a workflow annotation.
 *
 * A build server shows the annotation on the check itself, so the reason a
 * check failed is readable without scrolling through the whole log.
 *
 * @param {string} title
 * @param {string} detail
 */
export function annotateFailure(title, detail) {
  const oneLine = String(detail ?? '')
    .replace(/\r/g, '')
    .replace(/\n/g, '%0A');
  console.log(`::error title=${title}::${oneLine}`);
}
