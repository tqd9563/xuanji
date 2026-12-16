import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveLocalHtml } from '../src/services/local-html.js';

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-lh-'));
  fs.mkdirSync(path.join(dir, '原型 目录'));
  fs.writeFileSync(path.join(dir, '原型 目录', 'p.html'), '<p>x</p>');
  fs.writeFileSync(path.join(dir, 'run.command'), 'echo hi');
  fs.mkdirSync(path.join(dir, 'fake.html'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('resolveLocalHtml', () => {
  const file = () => path.join(dir, '原型 目录', 'p.html');

  it('裸绝对路径', () => {
    expect(resolveLocalHtml(file())).toEqual({ ok: true, path: file() });
  });
  it('file:// 前缀 + URL 编码', () => {
    expect(resolveLocalHtml('file://' + encodeURI(file()))).toEqual({ ok: true, path: file() });
  });
  it('~/ 展开', () => {
    expect(resolveLocalHtml('~/原型 目录/p.html', dir)).toEqual({ ok: true, path: file() });
  });
  it('拒绝相对路径、非 html、目录、不存在', () => {
    expect(resolveLocalHtml('wiki/a.html')).toMatchObject({ ok: false, status: 400 });
    expect(resolveLocalHtml(path.join(dir, 'run.command'))).toMatchObject({ ok: false, status: 400 });
    expect(resolveLocalHtml(path.join(dir, 'fake.html'))).toMatchObject({ ok: false, status: 400 });
    expect(resolveLocalHtml(path.join(dir, 'nope.html'))).toMatchObject({ ok: false, status: 404 });
    expect(resolveLocalHtml(undefined)).toMatchObject({ ok: false });
  });
  it('.. 规整后仍需 html 后缀', () => {
    expect(resolveLocalHtml(path.join(dir, '原型 目录', '..', 'run.command'))).toMatchObject({ ok: false });
  });
});
