import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
await mkdir('tmp',{recursive:true});
await build({entryPoints:['tests/generate-samples.ts'],outfile:'tmp/generate-samples.mjs',bundle:true,platform:'node',format:'esm',target:'node22',packages:'external'});
await import(pathToFileURL(resolve('tmp/generate-samples.mjs')).href+'?t='+Date.now());
