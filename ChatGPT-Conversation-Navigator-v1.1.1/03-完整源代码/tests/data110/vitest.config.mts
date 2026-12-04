import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/data110/**/*.test.ts'], testTimeout: 30000, hookTimeout: 30000 } });
