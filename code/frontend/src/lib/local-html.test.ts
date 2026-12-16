import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Md } from '@/components/shared';
import { localHtmlHref, pathFromFileHref, splitLocalHtml, wholeLocalHtml } from './local-html';

const P = '/Users/lilithgames/xuanji-launchd/wiki/design/prototype-launchd.html';
const html = (md: string) => renderToStaticMarkup(createElement(Md, null, md));
const hrefs = (s: string) => [...s.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

describe('wholeLocalHtml', () => {
  it('认裸路径、file:// 前缀、~/', () => {
    expect(wholeLocalHtml(P)).toBe(P);
    expect(wholeLocalHtml('file://' + P)).toBe(P);
    expect(wholeLocalHtml(' ~/a/b.htm ')).toBe('~/a/b.htm');
  });
  it('不认相对路径、非 html、多行', () => {
    expect(wholeLocalHtml('wiki/a.html')).toBeNull();
    expect(wholeLocalHtml('/a/b.html.bak')).toBeNull();
    expect(wholeLocalHtml('/a/b.ts')).toBeNull();
    expect(wholeLocalHtml('/a\n/b.html')).toBeNull();
  });
});

describe('splitLocalHtml', () => {
  it('中文标点包围的裸路径', () => {
    const parts = splitLocalHtml(`原型在：${P}，请看`);
    expect(parts.filter((p) => p.path).map((p) => p.path)).toEqual([P]);
  });
  it('不吞 http URL 里的路径、相对路径', () => {
    expect(splitLocalHtml('见 https://x.com/a/b.html 与 wiki/c.html').some((p) => p.path)).toBe(false);
  });
  it('file:// 前缀连同前缀一起成链', () => {
    const parts = splitLocalHtml(`打开 file://${P} 即可`);
    expect(parts[1]).toEqual({ text: 'file://' + P, path: P });
  });
});

describe('href 往返', () => {
  it('中文与空格', () => {
    const p = '/Users/x/原型 目录/a.html';
    expect(pathFromFileHref(localHtmlHref(p))).toBe(p);
    expect(pathFromFileHref('https://x.com')).toBeNull();
  });
});

describe('Md 渲染', () => {
  it('行内代码路径包成链接,代码外观保留', () => {
    const out = html(`原型做好了：\`${P}\` 。`);
    expect(out).toContain(`<a href="file://${P}"`);
    expect(out).toMatch(/<a [^>]*class="xj-local-html"[^>]*><code>/);
  });
  it('正文裸路径与显式 file:// 链接都可点', () => {
    expect(hrefs(html(`在 ${P} 里`))).toEqual([`file://${P}`]);
    expect(hrefs(html(`[原型](file://${P})`))).toEqual([`file://${P}`]);
  });
  it('代码块里的路径不动;非 html 的 file 链接仍被清空', () => {
    expect(hrefs(html('```\n' + P + '\n```'))).toEqual([]);
    expect(hrefs(html('[x](file:///etc/passwd)'))).toEqual(['']);
  });
  it('普通外链不受影响', () => {
    expect(hrefs(html('https://example.com/a.html'))).toEqual(['https://example.com/a.html']);
  });
});
