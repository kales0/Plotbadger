import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev only: `badger dev` runs Vite on 5173 and proxies data calls to the Plotbadger server on 4747.
// Normal use: `badger start` serves the built app from dist/ on 4747.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:4747', changeOrigin: false },
      '/media': { target: 'http://localhost:4747', changeOrigin: false },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
