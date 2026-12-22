import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: 'localhost' },
  worker: { format: 'es' },
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
