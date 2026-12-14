import { defineConfig } from 'vite';
import { offlinePlugin } from './offline-plugin.mjs';

export default defineConfig({
  base: './',
  plugins: [offlinePlugin()],
  server: { port: 5190 },
  build: {
    rollupOptions: {
      input: { main: 'index.html', manual: 'manual.html' },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
