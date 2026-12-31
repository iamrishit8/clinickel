import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { serviceWorker } from './service-worker-plugin.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  // In development the hub runs separately (`pnpm dev`).
  server: {
    proxy: {
      '/health': 'http://127.0.0.1:3000',
      '/api': 'http://127.0.0.1:3000',
      '/connect': 'http://127.0.0.1:3000',
    },
  },
});
