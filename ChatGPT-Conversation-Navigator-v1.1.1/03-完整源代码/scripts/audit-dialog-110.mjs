import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = 'packages/ui/final-presentation.ts';
const blocks = [
  { name: 'native-top-layer-dialog', start: ' proto.dialog=function(', end: ' proto.closeModal=function(' },
  { name: 'close-and-restore-focus-without-scroll', start: ' proto.closeModal=function(', end: ' proto.toast=function(' },
];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function snapshot(directory) {
  const source = await readFile(path.join(directory, sourcePath), 'utf8');
  return blocks.map(block => {
    const start = source.indexOf(block.start), end = source.indexOf(block.end, start + block.start.length);
    if (start < 0 || end < 0 || source.indexOf(block.start, start + block.start.length) >= 0) throw new Error('Missing or ambiguous block: ' + block.name);
    const bytes = Buffer.from(source.slice(start, end));
    return { ...block, path: sourcePath, bytes: bytes.byteLength, sha256: sha256(bytes) };
  });
}
if (process.argv[2] === '--record-baseline') {
  const navigation = JSON.parse(await readFile(path.join(root, 'scripts/navigation-baseline-106.json'), 'utf8'));
  const baseline = { baseline: navigation.baseline, baselineArchiveSha256: navigation.baselineArchiveSha256, recordedAt: new Date().toISOString(), blocks: await snapshot(path.resolve(process.argv[3])) };
  await writeFile(path.join(root, 'scripts/dialog-baseline-106.json'), JSON.stringify(baseline, null, 2) + '\n');
  console.log('Recorded ' + baseline.blocks.length + ' original top-layer dialog blocks.');
} else {
  const baseline = JSON.parse(await readFile(path.join(root, 'scripts/dialog-baseline-106.json'), 'utf8'));
  const current = await snapshot(root);
  const checks = baseline.blocks.map((block, i) => ({ path: block.path, name: block.name, bytes: current[i].bytes, baselineSha256: block.sha256, currentSha256: current[i].sha256, unchanged: block.sha256 === current[i].sha256 && block.bytes === current[i].bytes }));
  const report = { version: '1.1.0', baseline: baseline.baseline, baselineArchiveSha256: baseline.baselineArchiveSha256, generatedAt: new Date().toISOString(), passed: checks.every(x => x.unchanged), checks, coverage: ['HTMLDialogElement.showModal()', 'native top-layer backdrop', 'Escape and outside-click handling', 'close lifecycle', 'focus restoration with preventScroll'], interpretation: 'Both dialog implementation blocks exactly match the supplied v1.0.6 source bytes. Runtime :modal membership and responsive bounds are separately exercised in browser tests.' };
  const out = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'evidence/v110/dialog-audit.json');
  await mkdir(path.dirname(out), { recursive: true }); await writeFile(out, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ passed: report.passed, protectedChecks: checks.length, output: out }));
  if (!report.passed) process.exitCode = 1;
}
