/**
 * Weekly 用量曲线的纯计算(获批原型 wiki/design/prototype-weekly-usage.html)。
 * 时间一律按 UTC+8 显示,与浏览器时区无关;周窗口边界取官方 resets_at。
 */
import type { HourlySessionCost, HourlyUsageBucket, WeeklyUsageSample } from '@/api/types';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;
const TZ = 8 * HOUR;
/** 匀速:一周正好用满 100% → 每小时 100/168 ≈ 0.595% */
export const PACE_PER_HOUR = 100 / (7 * 24);
/** 相邻样本间隔超过它即视为「中间无采样」:曲线照连,增量按小时均摊并标为估算 */
export const GAP = 1.5 * HOUR;
/** 整点探针在整点后 1 分钟内跑完;落在整点后 5 分钟内的样本算上一小时的收尾 */
const HOUR_TAIL = 5 * 60_000;
/** 进行中的小时至少过了这么久才出柱:几分钟的增量折成小时速率会被放大成一根尖刺 */
const PARTIAL_MIN = 15 * 60_000;
/** 没有任何 resets_at 时的兜底锚点:每周二 19:00(UTC+8) */
const FALLBACK_ANCHOR = Date.UTC(2026, 11, 15, 11, 0);

const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const pad = (n: number) => String(n).padStart(2, '0');
const cst = (t: number) => new Date(t + TZ);
/** 显示用:四舍五入到分钟(官方 resets_at 是 18:59:59.66,应显示 19:00) */
const minuteRound = (t: number) => Math.round(t / 60_000) * 60_000;
export const fmtMd = (t: number) => {
  const d = cst(minuteRound(t));
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};
export const fmtHm = (t: number) => {
  const d = cst(minuteRound(t));
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
export const fmtWd = (t: number) => WD[cst(minuteRound(t)).getUTCDay()]!;
/** UTC+8 零点(t 之后的第一个,含 t) */
export const nextMidnight = (t: number) => Math.ceil((t + TZ) / DAY) * DAY - TZ;

/** 周窗口锚点:最近一条带 resets_at 的样本,没有则用每周二 19:00 兜底 */
export function windowAnchor(samples: WeeklyUsageSample[]): number {
  for (let i = samples.length - 1; i >= 0; i--) if (samples[i]!.resetsAt) return samples[i]!.resetsAt!;
  return FALLBACK_ANCHOR;
}
/** t 所在周窗口的起点(上一次重置时刻) */
export const windowStart = (t: number, anchor: number) => anchor + Math.floor((t - anchor) / WEEK) * WEEK;
/**
 * 样本所属窗口的起点:优先用样本自带的 resets_at(官方值每次读有几百毫秒抖动,按分钟取整),
 * 没有才按锚点推算——否则整点附近的样本会被判进错误的窗口。
 */
export const sampleWindow = (s: WeeklyUsageSample, anchor: number) =>
  s.resetsAt ? minuteRound(s.resetsAt) - WEEK : minuteRound(windowStart(s.ts, anchor));
/** 匀速目标:窗口起点 0% → 一周后 100% */
export const paceTarget = (t: number, anchor: number) => ((t - windowStart(t, anchor)) / WEEK) * 100;

export interface Pt {
  t: number;
  all: number;
  model?: number;
  /** 窗口起点处补的 0 点(重置是确定事实),不是真实样本 */
  virtual?: boolean;
  sample?: WeeklyUsageSample;
}

/**
 * 按周窗口切段。窗口起点补一个 0 点的条件:观测到了上一个窗口(真的看见了重置),
 * 或本窗口首个样本离重置不到 GAP——否则从一周前的 0 连一条直线过来就是编造。
 */
export function windowRuns(samples: WeeklyUsageSample[], anchor: number): Pt[][] {
  const runs: Pt[][] = [];
  let cur: Pt[] = [];
  let curWs: number | null = null;
  for (const s of samples) {
    const ws = sampleWindow(s, anchor);
    if (ws !== curWs) {
      if (cur.length) runs.push(cur);
      cur = [];
      const sawPrev = curWs !== null;
      if (sawPrev || s.ts - ws <= GAP) cur.push({ t: ws, all: 0, model: s.modelPct !== undefined ? 0 : undefined, virtual: true });
      curWs = ws;
    }
    cur.push({ t: s.ts, all: s.all, model: s.modelPct, sample: s });
  }
  if (cur.length) runs.push(cur);
  return runs;
}

/** 把各窗口首尾相接成单调累计序列 U(t):重置不再是断崖,整点之间直接插值求增量 */
function unwrap(runs: Pt[][]): { t: number; u: number }[] {
  const out: { t: number; u: number }[] = [];
  let offset = 0;
  for (const run of runs) {
    for (const p of run) out.push({ t: p.t, u: offset + p.all });
    offset += run[run.length - 1]!.all;
  }
  return out;
}

function uAt(series: { t: number; u: number }[], t: number): { u: number; span: number } | null {
  if (!series.length || t < series[0]!.t || t > series[series.length - 1]!.t) return null;
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1]!, b = series[i]!;
    if (t <= b.t) {
      const span = b.t - a.t;
      return { u: span > 0 ? a.u + ((b.u - a.u) * (t - a.t)) / span : b.u, span };
    }
  }
  return null;
}

export interface HourBar {
  /** 小时起点 */
  hour: number;
  /** 增量(%/h);partial 时为折算后的小时速率 */
  rate: number;
  /** 实际增量(%) */
  delta: number;
  /** 所在区间无采样,按小时均摊 */
  est: boolean;
  /** 当前进行中、不满一小时 */
  partial: boolean;
  /** partial 时覆盖的时长(ms) */
  span: number;
}

/** 每小时增量(All models)。只算 [viewStart, 最后样本] 之内能插值的整点 */
export function hourlyBars(samples: WeeklyUsageSample[], anchor: number, viewStart: number): HourBar[] {
  const series = unwrap(windowRuns(samples, anchor));
  if (series.length < 2) return [];
  const last = series[series.length - 1]!.t;
  const bars: HourBar[] = [];
  for (let h = Math.floor(Math.max(viewStart, series[0]!.t) / HOUR) * HOUR; h < last; h += HOUR) {
    const a = uAt(series, h);
    if (!a) continue;
    const end = Math.min(h + HOUR, last);
    const b = uAt(series, end)!;
    const delta = Math.max(0, b.u - a.u);
    const partial = end < h + HOUR;
    if (partial && end - h < PARTIAL_MIN) continue; // 新一小时刚开头,折算速率没有意义
    bars.push({
      hour: h,
      delta,
      rate: partial ? delta / ((end - h) / HOUR) : delta,
      est: a.span > GAP || b.span > GAP,
      partial,
      span: end - h,
    });
  }
  return bars;
}

/** 样本代表的小时(整点后 5 分钟内的样本算上一小时的收尾) */
export const hourOf = (t: number) => Math.floor((t - HOUR_TAIL) / HOUR) * HOUR;

export interface SessionShare {
  title: string;
  project: string;
  source: HourlySessionCost['source'];
  pct: number;
}

/** 合并若干小时的会话成本,换算占比;返回前 n 个 + 其余合计 */
export function sessionShares(
  buckets: HourlyUsageBucket[],
  from: number,
  to: number,
  n = 4,
): { list: SessionShare[]; restCount: number; restPct: number; total: number } {
  const map = new Map<string, HourlySessionCost>();
  let total = 0;
  let tail = 0; // 后端每小时只给前 6 个会话,其余只有个数
  for (const b of buckets) {
    if (b.hour < from || b.hour >= to) continue;
    total += b.totalCostUsd;
    tail += Math.max(0, b.sessionCount - b.top.length);
    for (const s of b.top) {
      const prev = map.get(s.sessionId);
      if (prev) prev.costUsd += s.costUsd;
      else map.set(s.sessionId, { ...s });
    }
  }
  if (total <= 0) return { list: [], restCount: 0, restPct: 0, total: 0 };
  const sorted = [...map.values()].sort((a, b) => b.costUsd - a.costUsd);
  const list = sorted.slice(0, n).map((s) => ({ title: s.title, project: s.project, source: s.source, pct: (s.costUsd / total) * 100 }));
  const shown = list.reduce((a, s) => a + s.pct, 0);
  return { list, restCount: map.size - list.length + tail, restPct: Math.max(0, 100 - shown), total };
}

/** 单调三次插值(Fritsch–Carlson,同 d3.curveMonotoneX):单调数据平滑后不会过冲出假下降 */
export function monotonePath(pts: [number, number][]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${pts[0]![0]},${pts[0]![1]}`;
  const d: number[] = [];
  const m: number[] = new Array(n);
  for (let k = 0; k < n - 1; k++) {
    const dx = pts[k + 1]![0] - pts[k]![0];
    d.push(dx === 0 ? 0 : (pts[k + 1]![1] - pts[k]![1]) / dx);
  }
  m[0] = d[0]!;
  m[n - 1] = d[n - 2]!;
  for (let k = 1; k < n - 1; k++) m[k] = d[k - 1]! * d[k]! <= 0 ? 0 : (d[k - 1]! + d[k]!) / 2;
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) {
      m[k] = 0;
      m[k + 1] = 0;
      continue;
    }
    const a = m[k]! / d[k]!, b = m[k + 1]! / d[k]!, s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[k] = t * a * d[k]!;
      m[k + 1] = t * b * d[k]!;
    }
  }
  const r = (v: number) => Math.round(v * 100) / 100;
  let p = `M${r(pts[0]![0])},${r(pts[0]![1])}`;
  for (let k = 0; k < n - 1; k++) {
    const [x0, y0] = pts[k]!, [x1, y1] = pts[k + 1]!;
    const h = (x1 - x0) / 3;
    p += `C${r(x0 + h)},${r(y0 + m[k]! * h)},${r(x1 - h)},${r(y1 - m[k + 1]! * h)},${r(x1)},${r(y1)}`;
  }
  return p;
}
