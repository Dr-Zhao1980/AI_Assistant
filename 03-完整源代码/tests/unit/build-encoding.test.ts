import {describe, expect, it} from 'vitest';
import {transform} from 'esbuild';
import {runInNewContext} from 'node:vm';
import {assertChromiumUtf8} from '../../scripts/extension-encoding.mjs';

describe('Chromium extension source encoding', () => {
  it('accepts Chinese, emoji, BOM and valid controls without pretending ASCII is required', () => {
    const bytes = Buffer.from('\ufeff// 中文说明 🧭\nconst text="中文";\t\u0000', 'utf8');
    expect(assertChromiumUtf8(bytes)).toMatchObject({utf8: 'valid', unicodeNoncharacters: 0, ascii: false});
  });

  it('rejects malformed bytes, overlong UTF-8, surrogate encodings and out-of-range values', () => {
    for (const bytes of [[0x80], [0xc0, 0xaf], [0xe4, 0xb8], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80]]) {
      expect(() => assertChromiumUtf8(Uint8Array.from(bytes))).toThrow(/malformed UTF-8/);
    }
  });

  it('rejects all 66 Unicode noncharacters, including ones accepted by standard decoding', () => {
    const points = Array.from({length: 32}, (_, i) => 0xfdd0 + i);
    for (let plane = 0; plane <= 16; plane++) points.push((plane << 16) | 0xfffe, (plane << 16) | 0xffff);
    expect(points).toHaveLength(66);
    for (const point of points) {
      const bytes = Buffer.from(String.fromCodePoint(point));
      expect(new TextDecoder('utf-8', {fatal: true}).decode(bytes)).toBe(String.fromCodePoint(point));
      expect(() => assertChromiumUtf8(bytes, 'content.js')).toThrow(/content\.js: Chromium rejects Unicode noncharacter/);
    }
  });

  it('reports the correct byte offset after a BOM and multibyte text', () => {
    expect(() => assertChromiumUtf8(Buffer.from('\ufeff中文\uffff'), 'content.js')).toThrow('U+FFFF at byte 9');
  });

  it('reproduces the old build failure and preserves sentinel, math range and Chinese with ASCII escapes', async () => {
    const input = String.raw`globalThis.result = {sentinel:"\uFFFF", range:new RegExp("[\uF900-\uFFFF]"), label:"中文导航 🧭"};`;
    const old = await transform(input, {minify: true, charset: 'utf8', target: 'chrome116'});
    expect(() => assertChromiumUtf8(Buffer.from(old.code), 'old-content.js')).toThrow(/U\+FFFF/);
    const fixed = await transform(input, {minify: true, charset: 'ascii', target: 'chrome116'});
    expect(assertChromiumUtf8(Buffer.from(fixed.code))).toMatchObject({utf8: 'valid', ascii: true});
    const evaluate = (code: string) => {
      const context: {result?: {sentinel: string; range: RegExp; label: string}} = {};
      runInNewContext(code, context);
      return context.result!;
    };
    const before = evaluate(old.code), after = evaluate(fixed.code);
    expect(after.sentinel).toBe(before.sentinel);
    expect(after.sentinel.codePointAt(0)).toBe(0xffff);
    expect(after.label).toBe('中文导航 🧭');
    for (const point of [0x20, 0x4e2d, 0xf8ff, 0xf900, 0xfffe, 0xffff]) {
      expect(after.range.test(String.fromCodePoint(point))).toBe(before.range.test(String.fromCodePoint(point)));
    }
  });

  it('also checks retained comments and regular expressions that charset does not fully escape', async () => {
    const output = await transform('/*! preserved ' + String.fromCodePoint(0xffff) + ' */\nglobalThis.pattern = /' + String.fromCodePoint(0xffff) + '/;', {charset: 'ascii', legalComments: 'eof'});
    expect(() => assertChromiumUtf8(Buffer.from(output.code))).toThrow(/U\+FFFF/);
  });
});
