import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { serviceWorker } from './service-worker-plugin.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  // Two pages: the staff app, and the public pages a patient opens on their own phone.
  build: { rollupOptions: { input: ['index.html', 'visit.html'] } },
  // In development the hub runs separately (`pnpm dev`).
  server: {
    proxy: {
      '/health': 'http://127.0.0.1:3000',
      '/api': 'http://127.0.0.1:3000',
      '/connect': 'http://127.0.0.1:3000',
    },
  },
});
