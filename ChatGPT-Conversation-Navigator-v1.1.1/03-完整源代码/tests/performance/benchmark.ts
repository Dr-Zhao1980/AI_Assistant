import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import { parseConversation, mergeConversation, branchLeaves, contentHash } from '../../packages/core';
import { SearchIndex } from '../../packages/search';
import { ConversationStore } from '../../packages/storage';
import { buildCompactGraph, flattenTree } from '../../packages/ui/graph';
import { exportConversation } from '../../packages/export';
import type { Conversation } from '../../packages/core';

const now = Date.now();
function fixture(count: number) {
  const mapping: Record<string, unknown> = {};
  const mainCount = Math.floor(count * .8);
  for (let i = 0; i < count; i++) {
    const parent = i === 0 ? null : i < mainCount ? `n${i - 1}` : `n${2 + ((i - mainCount) % Math.min(30, mainCount - 2))}`;
    const body = i % 4 === 0 ? '继续' : `## 第 ${i} 条消息\n中文数学问题：定位误差与标准差。navigation engine branch ${i}\n公式 $\\sigma^2=x^2+y^2$\n\`\`\`python\nprint(${i})\n\`\`\`\n${i === count - 1 ? '唯一检索目标 needle_c731' : '这是脱敏合成测试资料。'.repeat(4)}`;
    mapping[`n${i}`] = { id: `n${i}`, parent, message: { id: `message-${i}`, author: { role: i % 2 ? 'assistant' : 'user' }, create_time: now / 1000, content: { content_type: 'text', parts: [body] } } };
  }
  return { conversation_id: `benchmark-${count}`, title: `${count} 条合成消息`, current_node: `n${mainCount - 1}`, mapping };
}
function timed<T>(fn: () => T): [T, number] { const start = performance.now(); const result = fn(); return [result, performance.now() - start]; }
async function timedAsync<T>(fn: () => Promise<T>): Promise<[T, number]> { const start = performance.now(); const result = await fn(); return [result, performance.now() - start]; }
const round = (n: number) => Number(n.toFixed(3));
function percentile(v: number[], p: number) { const a = [...v].sort((a, b) => a - b); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; }

const results: any[] = [];
// Warm independent modules with a small synthetic graph; no performance thresholds are fabricated.
const warm = parseConversation(fixture(20), { scope: 'bench', source: 'network', observedAt: now, requestStartedAt: now })!;
new SearchIndex().updateConversation(warm); buildCompactGraph(warm); await exportConversation(warm, 'md', { scope: 'all' });
for (const count of [100, 500, 1000, 5000, 10000]) {
  const beforeHeap = process.memoryUsage().heapUsed;
  const raw = fixture(count);
  const [parsed, parseMs] = timed(() => parseConversation(raw, { scope: 'bench', source: 'network', observedAt: now, requestStartedAt: now })!);
  let conversation = parsed;
  assert.equal(Object.keys(conversation.nodes).length, count);
  assert.equal(conversation.activePath.length, Math.floor(count * .8));
  const expansionFromMessages = Math.min(160, Math.floor(count * .8));
  const seed = parseConversation({ ...raw, mapping: Object.fromEntries(Object.entries(raw.mapping).slice(0, expansionFromMessages)), current_node: `n${expansionFromMessages - 1}` }, { scope: 'bench', source: 'network', observedAt: now - 1, requestStartedAt: now - 1 })!;
  const [expanded, expandMergeMs] = timed(() => mergeConversation(seed, conversation));
  assert.equal(Object.keys(expanded.conversation.nodes).length, count); assert.equal(expanded.conversation.activePath.length, Math.floor(count * .8));
  const index = new SearchIndex(); const [, indexMs] = timed(() => index.updateConversation(conversation));
  const searchTimes: number[] = [];
  for (let i = 0; i < 20; i++) { const [hits, ms] = timed(() => index.search('唯一检索目标', { scope: 'all' })); assert.equal(hits[0]?.nodeId, `n${count - 1}`); searchTimes.push(ms); }
  const head = conversation.currentNodeId!; let incoming = { ...conversation, nodes: { [head]: { ...conversation.nodes[head], status: 'streaming' as const, updatedAt: now + 1 } }, completeness: 'partial' as const, lastRequestAt: now + 1 };
  const [first, coldDeltaMs] = timed(() => mergeConversation(conversation, incoming)); conversation = first.conversation;
  const mergeTimes: number[] = [], reindexTimes: number[] = []; let maxChanged = first.changedNodeIds.length;
  for (let i = 0; i < 20; i++) {
    const content = `正在生成完整段落 ${i} 中文公式 navigation`;
    incoming = { ...conversation, nodes: { [head]: { ...conversation.nodes[head], status: 'streaming', content, contentHash: contentHash(content), updatedAt: now + 2 + i } }, completeness: 'partial', lastRequestAt: now + 2 + i };
    const [delta, ms] = timed(() => mergeConversation(conversation, incoming)); conversation = delta.conversation; mergeTimes.push(ms); maxChanged = Math.max(maxChanged, delta.changedNodeIds.length);
    const [, reindex] = timed(() => index.updateConversation(conversation, delta.changedNodeIds)); reindexTimes.push(reindex);
    assert.equal(Object.keys(conversation.nodes).length, count); assert.ok(delta.changedNodeIds.length <= 1);
  }
  const [rows, treeMs] = timed(() => flattenTree(conversation)); assert.equal(rows.length, count);
  const [graph, graphMs] = timed(() => buildCompactGraph(conversation)); assert.ok(graph.nodes.length <= 220); assert.ok(graph.hiddenCount >= 0);
  const [leaves, leavesMs] = timed(() => branchLeaves(conversation)); assert.ok(leaves.length > 1);
  const [md, markdownMs] = await timedAsync(() => exportConversation(conversation, 'md', { scope: 'all', timestamps: true }));
  const [json, jsonMs] = await timedAsync(() => exportConversation(conversation, 'json', { scope: 'all' }));
  const restored = parseConversation(JSON.parse(await json.blob.text()), { scope: 'restore-bench', source: 'import' })!; assert.equal(Object.keys(restored.nodes).length, count);
  const store = new ConversationStore(`ccn-benchmark-${count}-${now}`); await store.ready();
  const [, databaseSaveMs] = await timedAsync(() => store.saveDelta(conversation, Object.keys(conversation.nodes)));
  const [loaded, databaseRestoreMs] = await timedAsync(() => store.loadConversation('bench', conversation.id)); assert.equal(Object.keys(loaded!.nodes).length, count);
  conversation.nodes[head].note = '增量注释'; conversation.nodes[head].annotationsUpdatedAt = now + 100;
  const [, databaseDeltaMs] = await timedAsync(() => store.saveDelta(conversation, [head])); store.close();
  const row = { messages: count, activePathMessages: conversation.activePath.length, branches: leaves.length, parseMs: round(parseMs), expansionFromMessages, expandMergeMs: round(expandMergeMs), indexMs: round(indexMs), searchMedianMs: round(percentile(searchTimes, .5)), searchP95Ms: round(percentile(searchTimes, .95)), coldDeltaMs: round(coldDeltaMs), deltaMedianMs: round(percentile(mergeTimes, .5)), deltaP95Ms: round(percentile(mergeTimes, .95)), reindexMedianMs: round(percentile(reindexTimes, .5)), maxChangedNodes: maxChanged, flattenTreeMs: round(treeMs), graphLayoutMs: round(graphMs), graphCards: graph.nodes.length, graphHiddenMessages: graph.hiddenCount, branchLeavesMs: round(leavesMs), markdownMs: round(markdownMs), markdownBytes: md.blob.size, jsonMs: round(jsonMs), jsonBytes: json.blob.size, databaseSaveMs: round(databaseSaveMs), databaseRestoreMs: round(databaseRestoreMs), databaseDeltaMs: round(databaseDeltaMs), heapDeltaMB: round((process.memoryUsage().heapUsed - beforeHeap) / 1024 / 1024) };
  results.push(row); index.clear(); console.log(JSON.stringify(row));
}
const report = { generatedAt: new Date().toISOString(), environment: { node: process.version, platform: process.platform, arch: process.arch, os: `${os.type()} ${os.release()}`, cpu: os.cpus()[0]?.model || 'unknown', cpuCount: os.cpus().length, memoryGB: round(os.totalmem() / 1024 ** 3) }, methodology: { fixture: '80% linear active path plus 20% sibling branches; repeated Chinese prompts; Markdown, code and LaTeX text', repetitions: 'One cold parse/index/export/storage measurement per size; 20 query and warm streaming updates', database: 'fake-indexeddb in Node; measures transaction logic, NOT real browser disk speed', graph: 'Real compact graph model/layout capped at 220 SVG cards; DOM paint measured separately by browser tests', memory: 'Process heap difference without forced GC, includes retained benchmark artifacts; not a memory leak measurement', limits: 'Synthetic fixtures only. No real Edge, ChatGPT server response timing, user network or universal latency guarantee.' }, results };
await mkdir('evidence', { recursive: true }); await writeFile('evidence/performance.json', JSON.stringify(report, null, 2));
const table = (headers: string[], values: unknown[][]) => `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n${values.map(v => `| ${v.join(' | ')} |`).join('\n')}`;
const md = `# 合成对话性能实测\n\n生成时间：${report.generatedAt}\n\n环境：${report.environment.node} / ${report.environment.platform} ${report.environment.arch}；CPU ${report.environment.cpu}。以下为本次执行的实测毫秒数，不设定虚构通过阈值。\n\n## 核心、索引和目录\n\n${table(['消息','解析 ms','建索引 ms','搜索中位 ms','流更新中位 ms','流更新 P95 ms','增量索引 ms','树目录 ms','图布局 ms','图卡片'], results.map(r => [r.messages,r.parseMs,r.indexMs,r.searchMedianMs,r.deltaMedianMs,r.deltaP95Ms,r.reindexMedianMs,r.flattenTreeMs,r.graphLayoutMs,r.graphCards]))}\n\n## 导出及存储逻辑\n\n${table(['消息','MD ms','JSON ms','首次写入 ms','恢复 ms','单节点写入 ms','JSON 字节'],results.map(r => [r.messages,r.markdownMs,r.jsonMs,r.databaseSaveMs,r.databaseRestoreMs,r.databaseDeltaMs,r.jsonBytes]))}\n\n## 方法与边界\n\n- 消息总数精确为 100、500、1,000、5,000、10,000；80% 为主链，20% 为兄弟分支，包含大量重复“继续”、中文、代码、LaTeX。\n- 搜索和普通流式更新各运行 20 次，表中使用中位数及 P95。首次 ID 索引准备单独记录在 JSON 的 coldDeltaMs；后续流更新只处理一个节点，maxChangedNodes 已断言不超过 1。\n- 树目录生成所有逻辑行，实际 UI 使用窗口化显示；分支图使用真实 buildCompactGraph，限制最多 220 个卡片。这里没有测量浏览器绘制时间。\n- IndexedDB 列通过 fake-indexeddb 执行真实事务代码，验证完整和增量保存恢复；它不能代表 Edge 的磁盘写入速度。浏览器实测记录另见 E2E 报告。\n- 所有导出均通过实际导出引擎生成；JSON 重新解析导入并断言节点数量一致。\n- heapDeltaMB 没有强制垃圾回收，不能据此判断内存泄漏。没有实际登录 ChatGPT 的服务端或网络延迟数据。\n`;
const growth = `\n## 已有会话扩容\n\n${table(['最终消息数','起始消息数','增量扩容 ms'], results.map(r => [r.messages, r.expansionFromMessages, r.expandMergeMs]))}\n\n此列从已有最多 160 条主链消息合并完整快照，断言最终消息数量和当前路径完整。普通新节点仅在孤儿索引提示可能闭环时回溯祖先，避免顺序增长时逐条扫描长链。数值为本次真实测量，没有易受环境影响的强制耗时阈值。\n`;
await writeFile('evidence/performance.md', md + growth); console.log('Saved evidence/performance.json and evidence/performance.md');
