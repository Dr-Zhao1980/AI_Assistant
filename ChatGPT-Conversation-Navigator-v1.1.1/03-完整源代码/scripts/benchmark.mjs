import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

await mkdir('tmp', { recursive: true });
await build({ entryPoints: ['tests/performance/benchmark.ts'], outfile: 'tmp/benchmark.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external' });
await import(pathToFileURL(resolve('tmp/benchmark.mjs')).href + '?run=' + Date.now());
