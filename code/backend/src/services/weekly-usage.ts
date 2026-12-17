/**
 * Weekly 用量曲线:claude.ai 官方周额度利用率的小时级时间序列。
 *
 * 数据来自 Agent SDK 的 usage 控制请求(与 claude.ai 设置页同源,utilization_precise 精度 0.1%)。
 * 两条来源写进同一张表:
 * - session:派发会话回合边界本来就会拉一次(状态条 Weekly 芯片),顺带落库,不额外花一分钱;
 * - probe:整点巡检,当前小时还没有样本时起一个不发消息的空会话只拉 usage(实测 ~3.6s、0 token)。
 * 接口名自带 EXPERIMENTAL:解析一律容错,拿不到就跳过并记失败,绝不影响派发主流程。
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { Storage } from '../storage/db.js';
import type { WeeklyUsageReport, WeeklyUsageSample } from '../types.js';
import { hourlySessionCosts } from './usage.js';
import { usageNameResolver, sessionsBoard } from './sessions.js';

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
/** 会话来源的样本节流:回合边界很密,10 分钟内只记一条就足够画小时曲线 */
const SESSION_MIN_GAP = 10 * 60_000;
/** 探针失败后的退避:避免每分钟巡检都去撞一个坏掉的接口 */
const PROBE_BACKOFF = 15 * 60_000;
/** 样本保留 30 天(曲线只看 7 天,多留一些方便以后看跨周对比) */
const RETENTION = 30 * 24 * HOUR;

export type WeeklyReading = Omit<WeeklyUsageSample, 'ts' | 'source'>;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const time = (v: unknown): number | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : undefined;
};
const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;

/**
 * 从 usage 控制请求的返回里取周额度读数。优先 *_precise(0.1 精度),退回整数 utilization。
 * 模型级窗口:limits[] 里的 weekly_scoped → model_scoped[] → 老字段 seven_day_opus。
 */
export function parseUsageSnapshot(u: unknown): WeeklyReading | null {
  const root = u as { rate_limits_available?: boolean; rate_limits?: Record<string, unknown> } | null;
  const rl = root?.rate_limits;
  if (!root || root.rate_limits_available === false || !rl) return null;
  const sd = rl.seven_day as Record<string, unknown> | null | undefined;
  const limits = Array.isArray(rl.limits) ? (rl.limits as Record<string, unknown>[]) : [];
  const weeklyAll = limits.find((l) => l.kind === 'weekly_all');
  const all = num(sd?.utilization_precise) ?? num(weeklyAll?.percent_precise) ?? num(sd?.utilization) ?? num(weeklyAll?.percent);
  if (all === undefined) return null;
  const reading: WeeklyReading = { all: clamp(all), resetsAt: time(sd?.resets_at) ?? time(weeklyAll?.resets_at) };

  const scopedLimit = limits.find((l) => l.kind === 'weekly_scoped');
  const scopedName = (scopedLimit?.scope as { model?: { display_name?: unknown } } | null | undefined)?.model?.display_name;
  const scopedPct = num(scopedLimit?.percent_precise) ?? num(scopedLimit?.percent);
  if (typeof scopedName === 'string' && scopedPct !== undefined) {
    reading.modelName = scopedName;
    reading.modelPct = clamp(scopedPct);
    return reading;
  }
  const ms = Array.isArray(rl.model_scoped) ? (rl.model_scoped as Record<string, unknown>[]).find((m) => num(m.utilization) !== undefined) : undefined;
  if (ms && typeof ms.display_name === 'string') {
    reading.modelName = ms.display_name;
    reading.modelPct = clamp(num(ms.utilization)!);
    return reading;
  }
  const opus = rl.seven_day_opus as Record<string, unknown> | null | undefined;
  if (num(opus?.utilization) !== undefined) {
    reading.modelName = 'Opus';
    reading.modelPct = clamp(num(opus!.utilization)!);
  }
  return reading;
}

/** 起一个不发消息的空会话,只拉 usage 后立刻关掉(0 token) */
export async function probeUsage(): Promise<unknown> {
  async function* never(): AsyncGenerator<never> {
    await new Promise<never>(() => {});
  }
  const q = query({
    prompt: never() as never,
    options: { cwd: process.cwd(), permissionMode: 'plan', env: { ...process.env, XUANJI_DISPATCH: '1' } },
  });
  try {
    return await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET();
  } finally {
    (q as { close?: () => void }).close?.();
  }
}

export class WeeklyUsageSampler {
  private probing = false;
  private failures = 0;
  private lastError?: string;
  private lastFailureAt?: number;
  private lastPruneAt = 0;
  private timer?: NodeJS.Timeout;

  constructor(
    private storage: Storage,
    private probe: () => Promise<unknown> = probeUsage,
  ) {}

  /** 会话回合边界拿到的 usage:节流后落库 */
  recordFromSession(u: unknown, now = Date.now()) {
    const r = parseUsageSnapshot(u);
    if (!r) return;
    const last = this.storage.lastWeeklySampleAt();
    if (last !== null && now - last < SESSION_MIN_GAP) return;
    this.storage.insertWeeklySample({ ...r, ts: now, source: 'session' });
  }

  /** 当前小时(整点起)还没有样本 → 需要探针 */
  needsProbe(now = Date.now()): boolean {
    if (this.probing) return false;
    if (this.lastFailureAt !== undefined && now - this.lastFailureAt < PROBE_BACKOFF) return false;
    const last = this.storage.lastWeeklySampleAt();
    return last === null || last < Math.floor(now / HOUR) * HOUR;
  }

  async tick(now = Date.now()): Promise<'probed' | 'skipped' | 'failed'> {
    if (now - this.lastPruneAt > 24 * HOUR) {
      this.storage.pruneWeeklySamples(now - RETENTION);
      this.lastPruneAt = now;
    }
    if (!this.needsProbe(now)) return 'skipped';
    this.probing = true;
    try {
      const r = parseUsageSnapshot(await this.probe());
      if (!r) throw new Error('用量接口无可用读数(rate_limits 缺失)');
      this.storage.insertWeeklySample({ ...r, ts: Date.now(), source: 'probe' });
      this.failures = 0;
      this.lastError = undefined;
      this.lastFailureAt = undefined;
      return 'probed';
    } catch (e) {
      this.failures++;
      this.lastError = e instanceof Error ? e.message : String(e);
      this.lastFailureAt = now;
      return 'failed';
    } finally {
      this.probing = false;
    }
  }

  status(): WeeklyUsageReport['probe'] {
    return { failures: this.failures, lastError: this.lastError, lastFailureAt: this.lastFailureAt };
  }

  /** 每分钟巡检一次;整点后第一次巡检发现本小时没样本就探针 */
  start() {
    if (this.timer) return;
    const run = () => void this.tick().catch(() => {});
    setTimeout(run, 30_000).unref();
    this.timer = setInterval(run, 60_000);
    this.timer.unref();
  }
}

// 派发会话 → 采样器的单向通道(dispatch.ts 不持有采样器实例;未安装时静默)
let active: WeeklyUsageSampler | null = null;
export function installWeeklySampler(sampler: WeeklyUsageSampler | null) {
  active = sampler;
}
export const activeWeeklySampler = () => active;
export function reportUsageSnapshot(u: unknown) {
  try {
    active?.recordFromSession(u);
  } catch {
    /* 落库失败不能影响派发 */
  }
}

/** 近 7 天曲线 + 小时级会话构成。多取 2 小时样本,让视图最左端的第一个点也有前值算增量 */
export async function weeklyUsageReport(storage: Storage, sampler: WeeklyUsageSampler | null, now = Date.now()): Promise<WeeklyUsageReport> {
  const since = now - WEEK;
  const samples = storage.listWeeklySamples(since - 2 * HOUR);
  const board = await sessionsBoard(storage);
  const titleOf = usageNameResolver(board, storage);
  const web = new Set(storage.allDispatches().map((d) => d.sessionId));
  const cron = storage.scheduledSessionIds();
  const hourly = await hourlySessionCosts(Math.floor(since / HOUR) * HOUR, titleOf, (id) =>
    cron.has(id) ? 'cron' : web.has(id) ? 'web' : 'terminal',
  );
  return {
    now,
    samples,
    hourly,
    probe: sampler?.status() ?? { failures: 0 },
    caliber:
      '读数:claude.ai 官方周额度 utilization(Agent SDK usage 控制请求,精度 0.1%),每小时至少一个样本(整点探针 / 派发会话回合边界);' +
      '会话构成:本机 session jsonl 的 assistant usage 按牌价折算成本后按小时分桶,只含本机 Claude Code,multica 等自动化按类合并',
  };
}
