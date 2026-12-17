import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' permite cargar el build desde file:// en Electron empaquetado
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 6969,
  },
  build: {
    outDir: 'dist',
  },
});
