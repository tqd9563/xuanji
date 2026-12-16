import { describe, expect, it } from 'vitest';
import type { HourlyUsageBucket, WeeklyUsageSample } from '@/api/types';
import {
  HOUR,
  WEEK,
  fmtHm,
  fmtMd,
  fmtWd,
  hourOf,
  hourlyBars,
  monotonePath,
  paceTarget,
  sessionShares,
  windowRuns,
  windowStart,
} from './weekly-usage';

/** 2026-12-16 实测 resets_at:12/22 周二 18:59:59.665(UTC+8) */
const ANCHOR = Date.parse('2026-12-22T10:59:59.665571+00:00');
/** UTC+8 本地时刻 → ms */
const cst = (d: number, h: number, mi = 0) => Date.UTC(2026, 11, d, h - 8, mi);
/** 真实样本带的是「自己所在窗口」的下一次重置时刻 */
const smp = (ts: number, all: number, extra: Partial<WeeklyUsageSample> = {}): WeeklyUsageSample => ({
  ts,
  all,
  resetsAt: windowStart(ts, ANCHOR) + WEEK,
  source: 'probe',
  ...extra,
});

describe('时间格式固定 UTC+8', () => {
  it('官方 18:59:59.66 显示为 19:00,周二', () => {
    expect(fmtHm(ANCHOR)).toBe('19:00');
    expect(fmtMd(ANCHOR)).toBe('12/22');
    expect(fmtWd(ANCHOR)).toBe('周二');
  });
});

describe('周窗口与匀速目标', () => {
  it('窗口起点 = 上一次重置', () => {
    expect(windowStart(cst(16, 16, 34), ANCHOR)).toBe(ANCHOR - WEEK);
    expect(windowStart(cst(15, 18, 0), ANCHOR)).toBe(ANCHOR - 2 * WEEK);
  });
  it('匀速:重置后 84 小时正好 50%', () => {
    expect(paceTarget(ANCHOR - WEEK + 84 * HOUR, ANCHOR)).toBeCloseTo(50);
    expect(paceTarget(ANCHOR - WEEK + 1, ANCHOR)).toBeCloseTo(0, 3);
  });
});

describe('windowRuns', () => {
  it('跨重置切两段,观测到重置时新窗口补 0 点', () => {
    const runs = windowRuns([smp(cst(15, 18), 71.8), smp(cst(15, 20), 0.9)], ANCHOR);
    expect(runs).toHaveLength(2);
    expect(runs[1]![0]).toMatchObject({ all: 0, virtual: true });
    expect(fmtHm(runs[1]![0]!.t)).toBe('19:00');
  });
  it('按样本自带 resets_at 分窗:整点附近 resets_at 抖动不会判错窗口', () => {
    const jitter = ANCHOR - WEEK + 700; // 本窗口的重置读成了 19:00:00.4
    const runs = windowRuns(
      [smp(cst(15, 18), 71.8, { resetsAt: ANCHOR - WEEK - 300 }), smp(ANCHOR - WEEK + 500, 0.1, { resetsAt: jitter + WEEK }), smp(cst(15, 20), 0.9)],
      ANCHOR,
    );
    expect(runs).toHaveLength(2);
    expect(runs[1]!.filter((p) => !p.virtual).map((p) => p.all)).toEqual([0.1, 0.9]);
  });
  it('刚开始采样、离重置很远 → 不补 0 点(不编造一周的直线)', () => {
    const runs = windowRuns([smp(cst(16, 13), 15.2), smp(cst(16, 14), 15.9)], ANCHOR);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.some((p) => p.virtual)).toBe(false);
  });
});

describe('hourlyBars', () => {
  const view = cst(9, 0);
  it('整点样本逐小时求差', () => {
    const bars = hourlyBars([smp(cst(16, 10), 10), smp(cst(16, 11), 11.2), smp(cst(16, 12), 11.5)], ANCHOR, view);
    expect(bars.map((b) => [fmtHm(b.hour), +b.delta.toFixed(1), b.est])).toEqual([
      ['10:00', 1.2, false],
      ['11:00', 0.3, false],
    ]);
  });
  it('中间无采样 → 按小时均摊,标估算', () => {
    const bars = hourlyBars([smp(cst(16, 1), 10), smp(cst(16, 5), 12)], ANCHOR, view);
    expect(bars).toHaveLength(4);
    for (const b of bars) {
      expect(b.delta).toBeCloseTo(0.5);
      expect(b.est).toBe(true);
    }
  });
  it('跨重置不出现负增量,新窗口从 0 起算', () => {
    const bars = hourlyBars([smp(cst(15, 18), 71.8), smp(cst(15, 20), 0.9)], ANCHOR, view);
    expect(bars.every((b) => b.delta >= 0)).toBe(true);
    expect(bars.reduce((a, b) => a + b.delta, 0)).toBeCloseTo(0.9);
  });
  it('当前不满一小时 → partial,折算成小时速率;整点后 5 分钟内不出柱', () => {
    const bars = hourlyBars([smp(cst(16, 16), 10), smp(cst(16, 16, 30), 10.5)], ANCHOR, view);
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({ partial: true });
    expect(bars[0]!.rate).toBeCloseTo(1);
    expect(hourlyBars([smp(cst(16, 16), 10), smp(cst(16, 16, 10), 10.1)], ANCHOR, view)).toHaveLength(0);
  });
  it('密集的会话样本不会产生多根柱', () => {
    const s = [0, 10, 20, 30, 40, 50, 60].map((m, i) => smp(cst(16, 10, 0) + m * 60_000, 10 + i * 0.1));
    expect(hourlyBars(s, ANCHOR, view)).toHaveLength(1);
  });
});

describe('hourOf', () => {
  it('整点后 5 分钟内的样本归上一小时', () => {
    expect(hourOf(cst(16, 9, 1))).toBe(cst(16, 8));
    expect(hourOf(cst(16, 9, 30))).toBe(cst(16, 9));
  });
});

describe('sessionShares', () => {
  const b = (hour: number, total: number, count: number, top: [string, number][]): HourlyUsageBucket => ({
    hour,
    totalCostUsd: total,
    sessionCount: count,
    top: top.map(([id, c]) => ({ sessionId: id, title: id, project: 'p', source: 'web', costUsd: c })),
  });
  it('单小时:占比按总成本,超出 top 的计入其余', () => {
    const r = sessionShares([b(cst(16, 10), 10, 8, [['a', 5], ['b', 3], ['c', 1], ['d', 0.5], ['e', 0.3], ['f', 0.1]])], cst(16, 10), cst(16, 11));
    expect(r.list.map((x) => [x.title, Math.round(x.pct)])).toEqual([
      ['a', 50],
      ['b', 30],
      ['c', 10],
      ['d', 5],
    ]);
    expect(r.restCount).toBe(4); // e、f + 后端未给出的 2 个
    expect(r.restPct).toBeCloseTo(5);
  });
  it('跨小时合并同一会话', () => {
    const r = sessionShares([b(cst(16, 1), 2, 1, [['a', 2]]), b(cst(16, 2), 2, 2, [['a', 1], ['b', 1]])], cst(16, 1), cst(16, 3));
    expect(r.list.map((x) => [x.title, Math.round(x.pct)])).toEqual([
      ['a', 75],
      ['b', 25],
    ]);
  });
  it('区间无消耗 → 空', () => {
    expect(sessionShares([], 0, 1).list).toEqual([]);
  });
});

describe('monotonePath', () => {
  it('单调数据的控制点不越过相邻端点(不会画出假下降)', () => {
    const pts: [number, number][] = [
      [0, 100],
      [10, 90],
      [20, 89.9],
      [30, 40],
      [40, 39],
    ];
    const nums = monotonePath(pts)
      .replace(/^M[^C]*/, '')
      .split('C')
      .filter(Boolean)
      .map((seg) => seg.split(',').map(Number));
    nums.forEach((c, k) => {
      const lo = Math.min(pts[k]![1], pts[k + 1]![1]) - 1e-6;
      const hi = Math.max(pts[k]![1], pts[k + 1]![1]) + 1e-6;
      expect(c[1]).toBeGreaterThanOrEqual(lo);
      expect(c[1]).toBeLessThanOrEqual(hi);
      expect(c[3]).toBeGreaterThanOrEqual(lo);
      expect(c[3]).toBeLessThanOrEqual(hi);
    });
  });
});
