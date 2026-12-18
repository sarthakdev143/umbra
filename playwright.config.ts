import { defineConfig } from '@playwright/test';

/** The runner's environment, without pulling in the node type definitions (as in e2e/helpers.ts). */
declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  testDir: './e2e',
  // ci.yml uploads e2e-artifacts with if: always(), so failure traces and
  // screenshots go inside that directory rather than the default test-results/.
  // The root follows UMBRA_ARTIFACTS (the same variable the harness resolves
  // for its logs), so parallel legs with distinct roots never share a results
  // directory; unset, this is exactly 'e2e-artifacts/results' as before.
  outputDir: `${process.env.UMBRA_ARTIFACTS ?? 'e2e-artifacts'}/results`,
  timeout: 120_000,
  // No retry.
  //
  // A retry is a second chance for a test that failed for a reason that has
  // nothing to do with the game: a relay that was not listening yet, a
  // browser that hiccuped. Both are gone. The harness waits for the relay
  // before it starts the suite (tools/gravitas-e2e.mjs waits for the relay's
  // /health and then for the preview), and every spec pins the ghost it
  // needs and reads its live values with expect.poll, so the suite is
  // deterministic by construction.
  //
  // What a retry really buys is silence: a test that fails for a real reason
  // and passes on the second attempt is green, and the log cannot tell the
  // two apart. The studio's first rule is that a claim counts only when it
  // was observed, and a green bought by a retry is not that.
  //
  // For this to be safe, all four of these have to hold:
  //   1. the harness waits for the relay before the suite starts (it does),
  //   2. every test that depends on the ghost draw pins it (it does),
  //   3. every live value a test waits for is read with expect.poll (it does),
  //   4. the wall-clock windows that prove an absence are longer than the
  //      thing they wait for: 45 s and 30 s against an 8 s respawn.
  // If a test proves flaky on the runner, the honest fix is the test and
  // not the retry.
  retries: 0,
  workers: 1,
  use: {
    headless: true,
    viewport: { width: 1280, height: 720 },
    // A passing run keeps nothing; only a failure writes a trace and a
    // screenshot, so the uploaded artifact stays small enough to inspect.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: [
        // Chromium ignores '--use-gl=swiftshader'; the software GL path is
        // ANGLE with the SwiftShader backend.
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        // A container's /dev/shm is small and a renderer that fills it
        // crashes.
        '--disable-dev-shm-usage',
        '--no-sandbox',
        // Fake devices so the microphone path can be exercised headlessly.
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
      ],
    },
  },
});
