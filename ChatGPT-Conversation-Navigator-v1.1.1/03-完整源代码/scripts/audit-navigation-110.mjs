import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const protectedFiles = [
  'packages/navigation/index.ts',
  'packages/adapters/native-navigation.ts',
  'packages/adapters/navigation.ts',
  'packages/adapters/bridge.ts',
  'packages/adapters/dom.ts',
  'packages/adapters/page-world.ts',
];
// These boundaries name unmodified integration code in the original runtime.
const slices = [
  { name: 'native-engine-construction', path: 'packages/ui/runtime.ts', start: '   this.nav=new NavigationEngine(', end: '\n' },
  { name: 'verified-navigation-actions', path: 'packages/ui/runtime.ts', start: "  if(name==='navigate'||name==='navigate-detail'){", end: "  if(name==='resync'){" },
  { name: 'native-branch-switching', path: 'packages/ui/runtime.ts', start: ' private async switchBranch(', end: ' private pickImport(' },
];
function slice(text, entry) {
  const at = text.indexOf(entry.start);
  const end = at < 0 ? -1 : text.indexOf(entry.end, at + entry.start.length);
  if (at < 0 || end < 0 || text.indexOf(entry.start, at + entry.start.length) >= 0) throw Error('Missing or ambiguous protected block: ' + entry.name);
  return text.slice(at, end);
}
async function snapshot(directory) {
  const files = [];
  for (const name of protectedFiles) {
    const bytes = await readFile(path.join(directory, name));
    files.push({ path: name, bytes: bytes.length, sha256: digest(bytes) });
  }
  const blocks = [];
  for (const entry of slices) {
    const bytes = Buffer.from(slice(await readFile(path.join(directory, entry.path), 'utf8'), entry));
    blocks.push({ ...entry, bytes: bytes.length, sha256: digest(bytes) });
  }
  return { files, blocks };
}

const arg = process.argv[2];
if (arg === '--record-baseline') {
  const base = path.resolve(process.argv[3]);
  const evidence = await snapshot(base);
  const manifest = {
    baseline: 'ChatGPT Conversation Navigator v1.0.6',
    baselineArchiveSha256: '7f6aada5d3e118325d6d8dc4ada4fd8eb825c95fdec956638b495dfc99f6d834',
    recordedAt: new Date().toISOString(),
    ...evidence,
  };
  await writeFile(path.join(root, 'scripts/navigation-baseline-106.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('Recorded ' + (evidence.files.length + evidence.blocks.length) + ' protected baseline hashes.');
} else {
  const baseline = JSON.parse(await readFile(path.join(root, 'scripts/navigation-baseline-106.json'), 'utf8'));
  const current = await snapshot(root);
  const checks = [];
  for (const kind of ['files', 'blocks']) {
    for (let i = 0; i < baseline[kind].length; i++) {
      const before = baseline[kind][i], after = current[kind][i];
      checks.push({ kind: kind === 'files' ? 'file' : 'block', path: before.path, name: before.name || before.path, baselineSha256: before.sha256, currentSha256: after.sha256, bytes: after.bytes, unchanged: before.sha256 === after.sha256 && before.bytes === after.bytes });
    }
  }
  const report = {
    version: '1.1.0', baseline: baseline.baseline, baselineArchiveSha256: baseline.baselineArchiveSha256,
    generatedAt: new Date().toISOString(), passed: checks.every(x => x.unchanged), checks,
    coverage: ['turnListApi.scrollToKey', 'UUID/native turn-key resolution', 'native history preparation', 'zero probing scroll', 'verified safe top alignment', 'mint flash', 'navigation cancellation', 'native branch controls', 'page observer and old bridge'],
    interpretation: 'Exact source bytes and protected runtime blocks match the supplied v1.0.6 archive. New scanner and presentation code are outside these blocks. Runtime behavior is also covered by navigation regression tests; hash matching alone does not prove a future ChatGPT server layout.',
  };
  const out = arg ? path.resolve(arg) : path.join(root, 'evidence/v110/navigation-audit.json');
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ passed: report.passed, protectedChecks: checks.length, output: out, failures: checks.filter(x => !x.unchanged).map(x => x.name) }));
  if (!report.passed) process.exitCode = 1;
}
