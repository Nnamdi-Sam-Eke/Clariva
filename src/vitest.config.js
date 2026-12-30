import { mergeConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import viteConfig from './vite.config.js';

export default mergeConfig(viteConfig, defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    restoreMocks: true,
    // Full-app tests render a lot of UI; the 5s default made a slow machine fail them at random.
    testTimeout: 20000,
    exclude: ['tests/**', '**/node_modules/**', '**/dist/**'],
  },
}));
