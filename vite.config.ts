import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Prefer TypeScript sources over any stray compiled .js that sits beside them.
  resolve: { extensions: ['.ts', '.tsx', '.mjs', '.js', '.json'] },
  server: { port: 5173, host: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    // The entry chunk is ~0.9 MB; rapier, trystero and the post-processing
    // composer split into lazy chunks via dynamic import. The size warning
    // is advisory only (the CI gzip gate on index-*.js is the real budget).
    chunkSizeWarningLimit: 6144,
  },
  // Rapier ships its wasm inlined as base64, so it must not be pre-bundled.
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
});
