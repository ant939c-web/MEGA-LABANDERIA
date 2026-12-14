import { defineConfig } from 'vite';

// MEGA LAVANDERÍA 3D · Modo Historia (proyecto independiente de las otras versiones)
export default defineConfig({
  base: './',
  server: { host: true, port: 5175 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
});
