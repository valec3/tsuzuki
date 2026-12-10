import { defineConfig } from 'vitest/config';

process.env['NODE_OPTIONS'] = `${process.env['NODE_OPTIONS'] || ''} --experimental-sqlite`;

export default defineConfig({
  test: {
    include: ['workers/**/*.test.ts'],
  },
});
