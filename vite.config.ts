/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        compare: 'compare.html',
      },
    },
  },
  test: {
    environment: 'node',
  },
});
