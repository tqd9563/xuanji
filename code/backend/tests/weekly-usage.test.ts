import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Storage } from '../src/storage/db.js';
import { WeeklyUsageSampler, parseUsageSnapshot } from '../src/services/weekly-usage.js';
import { bucketByHour } from '../src/services/usage.js';

const H = 3_600_000;

/** 2026-12-16 实测探针返回的相关片段(其余字段省略) */
const REAL = {
  rate_limits_available: true,
  rate_limits: {
    five_hour: null,
    seven_day: { utilization: 17, resets_at: '2026-12-22T10:59:59.665571+00:00', utilization_precise: 16.9 },
    seven_day_opus: null,
    limits: [
      { kind: 'weekly_all', percent: 17, resets_at: '2026-12-22T10:59:59.665571+00:00', percent_precise: 16.9 },
      {
        kind: 'weekly_scoped',
        percent: 13,
        resets_at: '2026-12-22T10:59:59.665773+00:00',
        scope: { model: { display_name: 'Fable', id: null }, surface: null },
        percent_precise: 12.7,
      },
    ],
    model_scoped: [{ display_name: 'Fable', utilization: 13, resets_at: '2026-12-22T10:59:59.665773+00:00' }],
  },
};

describe('parseUsageSnapshot', () => {
  it('取 0.1 精度读数与模型级窗口', () => {
    expect(parseUsageSnapshot(REAL)).toEqual({
      all: 16.9,
      resetsAt: Date.parse('2026-12-22T10:59:59.665571+00:00'),
      modelName: 'Fable',
      modelPct: 12.7,
    });
  });

  it('缺 precise 时退回整数,缺 limits 时退回 model_scoped', () => {
    const r = parseUsageSnapshot({
      rate_limits_available: true,
      rate_limits: { seven_day: { utilization: 40 }, model_scoped: [{ display_name: 'Fable', utilization: 30 }] },
    });
    expect(r).toMatchObject({ all: 40, modelName: 'Fable', modelPct: 30 });
  });

  it('老字段 seven_day_opus 兜底', () => {
    const r = parseUsageSnapshot({ rate_limits_available: true, rate_limits: { seven_day: { utilization: 5 }, seven_day_opus: { utilization: 2 } } });
    expect(r).toMatchObject({ modelName: 'Opus', modelPct: 2 });
  });

  it('不可用/结构变了 → null,不抛', () => {
    expect(parseUsageSnapshot(null)).toBeNull();
    expect(parseUsageSnapshot({ rate_limits_available: false, rate_limits: REAL.rate_limits })).toBeNull();
    expect(parseUsageSnapshot({ rate_limits_available: true, rate_limits: { seven_day: {} } })).toBeNull();
    expect(parseUsageSnapshot('garbage')).toBeNull();
  });
});

describe('WeeklyUsageSampler', () => {
  let dir: string;
  let s: Storage;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-weekly-'));
    s = new Storage(dir);
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('本小时无样本才探针;探到后同一小时不再探', async () => {
    let calls = 0;
    const sampler = new WeeklyUsageSampler(s, async () => (calls++, REAL));
    const t0 = Date.UTC(2026, 11, 16, 8, 0, 30);
    expect(await sampler.tick(t0)).toBe('probed');
    expect(await sampler.tick(t0 + 20 * 60_000)).toBe('skipped');
    expect(calls).toBe(1);
    expect(s.listWeeklySamples(0)).toHaveLength(1);
    expect(s.listWeeklySamples(0)[0]).toMatchObject({ all: 16.9, modelName: 'Fable', source: 'probe' });
  });

  it('会话样本已覆盖本小时 → 不探针', async () => {
    let calls = 0;
    const sampler = new WeeklyUsageSampler(s, async () => (calls++, REAL));
    const now = Date.UTC(2026, 11, 16, 8, 10);
    sampler.recordFromSession(REAL, now);
    expect(sampler.needsProbe(now + 1000)).toBe(false);
    expect(calls).toBe(0);
  });

  it('会话样本 10 分钟节流', () => {
    const sampler = new WeeklyUsageSampler(s, async () => REAL);
    const t = Date.now();
    sampler.recordFromSession(REAL, t);
    sampler.recordFromSession(REAL, t + 5 * 60_000);
    sampler.recordFromSession(REAL, t + 11 * 60_000);
    expect(s.listWeeklySamples(0).map((x) => x.source)).toEqual(['session', 'session']);
  });

  it('探针失败记状态并退避 15 分钟,成功后清零', async () => {
    let fail = true;
    const sampler = new WeeklyUsageSampler(s, async () => {
      if (fail) throw new Error('boom');
      return REAL;
    });
    const t0 = Date.UTC(2026, 11, 16, 8, 1);
    expect(await sampler.tick(t0)).toBe('failed');
    expect(sampler.status()).toMatchObject({ failures: 1, lastError: 'boom' });
    expect(await sampler.tick(t0 + 5 * 60_000)).toBe('skipped');
    fail = false;
    expect(await sampler.tick(t0 + 16 * 60_000)).toBe('probed');
    expect(sampler.status().failures).toBe(0);
  });

  it('读数为空也算失败(接口结构变了)', async () => {
    const sampler = new WeeklyUsageSampler(s, async () => ({ rate_limits_available: true, rate_limits: {} }));
    expect(await sampler.tick(Date.UTC(2026, 11, 16, 8, 1))).toBe('failed');
    expect(s.listWeeklySamples(0)).toHaveLength(0);
  });
});

describe('bucketByHour', () => {
  const sess = (id: string) => ({ sessionId: id, title: id, project: 'p', source: 'terminal' as const });
  it('按整点小时 × 会话累加,降序取前 N,零成本不计', () => {
    const base = Date.UTC(2026, 11, 16, 8);
    const out = bucketByHour(
      [
        { ts: base + 60_000, costUsd: 1, session: sess('a') },
        { ts: base + 30 * 60_000, costUsd: 2, session: sess('a') },
        { ts: base + 59 * 60_000, costUsd: 0.5, session: sess('b') },
        { ts: base + 40 * 60_000, costUsd: 0.2, session: sess('c') },
        { ts: base + H, costUsd: 4, session: sess('b') },
        { ts: base + H + 1, costUsd: 0, session: sess('z') },
      ],
      2,
    );
    expect(out.map((b) => b.hour)).toEqual([base, base + H]);
    expect(out[0]!.sessionCount).toBe(3);
    expect(out[0]!.totalCostUsd).toBeCloseTo(3.7);
    expect(out[0]!.top.map((x) => [x.sessionId, x.costUsd])).toEqual([
      ['a', 3],
      ['b', 0.5],
    ]);
    expect(out[1]).toMatchObject({ sessionCount: 1, totalCostUsd: 4 });
  });
});
