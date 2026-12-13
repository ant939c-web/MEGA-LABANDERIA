import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // versions/ guarda otras ediciones del juego (p. ej. versions/caricatura), cada una
  // con su propio proyecto: no forman parte de esta compilación ni del servidor
  server: { host: true, port: 5173, watch: { ignored: ['**/versions/**'] } },
  optimizeDeps: { entries: ['index.html'] },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
});
