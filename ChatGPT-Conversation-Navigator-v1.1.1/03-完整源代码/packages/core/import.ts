import { strFromU8, unzipSync } from 'fflate';

const LIMIT = 128 * 1024 * 1024;
type ImportFile = { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer>; text(): Promise<string> };
const isObject = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
function items(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.some(v => isObject(v) && (v.mapping || v.nodes)) ? value : [];
  if (!isObject(value)) return [];
  if (Array.isArray(value.conversations)) return value.conversations;
  if (value.conversation && isObject(value.conversation)) return items(value.conversation);
  return value.mapping || value.nodes ? [value] : [];
}

/** Read only bounded JSON entries; no path is extracted to disk and no script runs. */
export async function readImportFile(file: ImportFile): Promise<unknown> {
  if (file.size > LIMIT) throw new Error('导入文件超过 128 MB，请拆分备份后导入');
  if (!file.name.toLowerCase().endsWith('.zip')) return JSON.parse(await file.text());
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries: { name: string; originalSize: number }[] = [];
  let entryCount = 0;
  // Pass one examines the central-directory metadata without inflating any entry.
  unzipSync(bytes, { filter: info => {
    if (++entryCount > 10_000) throw new Error('ZIP 文件条目过多');
    if (!Number.isSafeInteger(info.originalSize) || info.originalSize < 0) throw new Error('ZIP 文件大小字段无效');
    if (/\.json$/i.test(info.name) && !/(^|\/)(?:[^/]*manifest|resource-map|user|account|metadata)\.json$/i.test(info.name) && !/(^|\/)resources\//i.test(info.name)) entries.push({ name: info.name, originalSize: info.originalSize });
    return false;
  } });
  const official = entries.filter(e => /(^|\/)conversations\.json$/i.test(e.name));
  const selected = official.length ? official : entries;
  if (!selected.length) throw new Error('ZIP 中没有会话 JSON；支持官方 conversations.json、CCN 单会话或批量归档');
  if (selected.length > 1000) throw new Error('ZIP 中的会话 JSON 文件过多，请分批导入');
  const total = selected.reduce((sum, e) => sum + e.originalSize, 0);
  if (total > LIMIT || selected.some(e => e.originalSize > LIMIT)) throw new Error('ZIP 声明的会话解压总大小超过 128 MB，已在解压前拒绝');
  const names = new Set(selected.map(e => e.name));
  const archive = unzipSync(bytes, { filter: info => names.has(info.name) });
  let actual = 0; const conversations: unknown[] = []; const revisions: unknown[] = [];
  for (const [name, value] of Object.entries(archive)) {
    actual += value.length; if (actual > LIMIT) throw new Error('解压后的会话数据超过 128 MB');
    let data: unknown;
    try { data = JSON.parse(strFromU8(value)); } catch { throw new Error(`会话 JSON 无法解析：${name.slice(0,160)}`); }
    if (isObject(data) && data.format === 'ccn-backup' && data.version !== 1) throw new Error('不支持的 CCN 备份版本');
    const found = items(data); conversations.push(...found);
    if (isObject(data) && data.format === 'ccn-backup' && Array.isArray(data.revisions)) revisions.push(...data.revisions);
    if (conversations.length > 10_000) throw new Error('导入会话数量超过 10,000');
  }
  if (!conversations.length) throw new Error('ZIP JSON 文件中没有受支持的会话结构');
  return { format: 'ccn-backup', version: 1, conversations, revisions };
}
