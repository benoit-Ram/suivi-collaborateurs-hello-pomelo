import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// La prod est servie par nginx sur le build Vite (voir Dockerfile stage runtime)
// derrière Traefik, donc les settings `server.*` ci-dessous ne touchent que le
// dev local (npm run dev). L'overlay HMR reste off pour que les erreurs côté
// Vite dev (ex. URL malformée depuis un bot) ne surgissent pas en plein écran.
export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['rh.pomelo-dev.fr'],
    port: 3000,
    host: '0.0.0.0',
    hmr: {
      overlay: false,
    },
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
  build: {
    chunkSizeWarningLimit: 300,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('react-router') ||
              id.includes('react-dom') ||
              id.includes('/react/')
            ) {
              return 'vendor';
            }
          }
        },
      },
    },
  },
});
