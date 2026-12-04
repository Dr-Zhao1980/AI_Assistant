import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['tests/unit/**/*.test.ts','tests/integration/**/*.test.ts','tests/data110/**/*.test.ts','tests/scan110/**/*.test.ts'],exclude:['evidence/**','dist/**','node_modules/**'],maxWorkers:4,testTimeout:30000,hookTimeout:30000}});
