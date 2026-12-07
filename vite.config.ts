import { defineConfig } from 'vitest/config';
export default defineConfig({
  base: '/illustrated-mlkem/',
  test: { include: ['test/**/*.test.ts'], reporters: ['verbose'] },
});
