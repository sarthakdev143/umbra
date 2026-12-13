import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5173, host: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 4096,
  },
  // Rapier ships its wasm inlined as base64, so it must not be pre-bundled.
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
});
