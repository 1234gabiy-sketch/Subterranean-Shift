import { defineConfig } from 'vite';
export default defineConfig({
  base: '/',
  server: { host: '0.0.0.0' },
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three-engine';
          if (id.includes('/node_modules/cannon-es/')) return 'physics-engine';
        }
      }
    }
  }
});