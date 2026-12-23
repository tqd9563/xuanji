import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addAutoCompactWindows, canonicalModelName } from '../src/adapters/claude-settings.js';
import { probeContextLimits } from '../src/services/models.js';

let dir: string;
let bak: string;
const file = () => path.join(dir, 'settings.json');
const write = (v: unknown) => fs.writeFileSync(file(), JSON.stringify(v, null, 2) + '\n');
const read = () => JSON.parse(fs.readFileSync(file(), 'utf8'));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-set-'));
  bak = path.join(dir, 'bak');
});

describe('addAutoCompactWindows', () => {
  it('不覆盖已有值(含 auto),同条目其它键保留,写前备份原文', async () => {
    write({ a: 1, modelSettings: { m1: { autoCompactWindow: 'auto' }, m2: { effort: 'high' } } });
    const orig = fs.readFileSync(file(), 'utf8');
    const r = await addAutoCompactWindows(dir, { m1: 1_000_000, m2: 200_000, 'm3-20261001': 1_000_000 }, bak);
    expect(r.kept).toEqual(['m1']);
    expect(r.written).toEqual({ m2: 200_000, m3: 1_000_000 });
    expect(read()).toEqual({
      a: 1,
      modelSettings: { m1: { autoCompactWindow: 'auto' }, m2: { effort: 'high', autoCompactWindow: 200_000 }, m3: { autoCompactWindow: 1_000_000 } },
    });
    expect(fs.readFileSync(r.backup!, 'utf8')).toBe(orig);
    expect(fs.readFileSync(file(), 'utf8').endsWith('}\n')).toBe(true);
  });

  it('没有可写的(低于 CLI 下限):不动文件、不备份', async () => {
    write({});
    const m = fs.statSync(file()).mtimeMs;
    expect((await addAutoCompactWindows(dir, { m1: 50_000 }, bak)).written).toEqual({});
    expect(fs.statSync(file()).mtimeMs).toBe(m);
    expect(fs.existsSync(bak)).toBe(false);
  });

  it('settings.json 是软链:改真实文件,软链与文件权限保留', async () => {
    const real = path.join(dir, 'real.json');
    fs.writeFileSync(real, '{}');
    fs.chmodSync(real, 0o600);
    fs.symlinkSync(real, file());
    await addAutoCompactWindows(dir, { m1: 1_000_000 }, bak);
    expect(fs.lstatSync(file()).isSymbolicLink()).toBe(true);
    expect(fs.statSync(real).mode & 0o777).toBe(0o600);
    expect(read().modelSettings.m1.autoCompactWindow).toBe(1_000_000);
  });

  it('规范名去掉 [1m] 与日期', () => {
    expect(canonicalModelName('claude-haiku-4-5-20251001')).toBe('claude-haiku-4-5');
    expect(canonicalModelName('claude-opus-5-6[1m]')).toBe('claude-opus-5-6');
  });
});

describe('probeContextLimits', () => {
  it('取 rawMaxTokens;未知模型的兜底值、报错、超时都不算;不读用户配置;会话都关掉', async () => {
    let closed = 0;
    const replies: Record<string, () => Promise<unknown>> = {
      ok: async () => ({ rawMaxTokens: 1_000_000, autocompactSource: 'model-default' }),
      unknown: async () => ({ rawMaxTokens: 1_000_000, autocompactSource: 'unknown-model' }),
      boom: async () => Promise.reject(new Error('x')),
      hang: () => new Promise(() => {}),
    };
    const fake = ((a: { options: { model: string; settingSources: string[] } }) => {
      expect(a.options.settingSources).toEqual([]);
      return { getContextUsage: replies[a.options.model]!, close: () => closed++ };
    }) as never;
    expect(await probeContextLimits(['ok', 'unknown', 'boom', 'hang'], fake, 30)).toEqual({ ok: 1_000_000 });
    expect(closed).toBe(4);
  });
});
