import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5190 },
  build: {
    rollupOptions: {
      input: { main: 'index.html', manual: 'manual.html' },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
