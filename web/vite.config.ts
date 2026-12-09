import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = process.env.ORQ_API || 'http://127.0.0.1:18110';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': target, '/login': target, '/ws': { target, ws: true }, '/pty': { target, ws: true } } },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 900 },
});
