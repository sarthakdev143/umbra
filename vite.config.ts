import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Prefer TypeScript sources over any stray compiled .js that sits beside them.
  resolve: { extensions: ['.ts', '.tsx', '.mjs', '.js', '.json'] },
  server: { port: 5173, host: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    // The entry chunk is ~5.4 MB: three, rapier and trystero are all eagerly in
    // its graph and cannot be split without a load-order rewrite. Accepted; the
    // size warning is advisory only.
    chunkSizeWarningLimit: 6144,
  },
  // Rapier ships its wasm inlined as base64, so it must not be pre-bundled.
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
});
