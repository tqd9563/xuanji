/**
 * 定时页统一列表的纯逻辑:璇玑任务 + launchd 任务 → 同一种行模型。
 *
 * 状态口径(2026-12-16 原型获批,见 DESIGN.md「定时任务列表」):
 * 开关管「开 / 关」,胶囊只报例外——健康任务整行没有胶囊。
 * 13 个旧状态收敛为:运行中 / 需审批 / 失败 三个例外,外加已结束一次性任务的结果(已完成 / 失败 / 已错过 / 已取消)。
 */
import type { LaunchdJob, ScheduledJob } from '@/api/types';

export type Src = 'xj' | 'ld';
export type Kind = 'once' | 'cron' | 'daemon';
export interface PillSpec {
  cls: string;
  txt: string;
}

export interface CronRow {
  key: string;
  src: Src;
  kind: Kind;
  name: string;
  /** 设了显示名时的原短名(faint mono 跟在名称后) */
  orig: string | null;
  /** 已结束的一次性任务:不出开关,收进底部折叠组 */
  ended: boolean;
  on: boolean;
  pill: PillSpec | null;
  clock: string;
  rel: string;
  /** 排序用:下次触发时间,没有则 null */
  nextAt: number | null;
  xj?: ScheduledJob;
  ld?: LaunchdJob;
}

/** 一次性任务的补跑宽限期,与后端 scheduler 的 GRACE_MS 一致 */
const GRACE_MS = 30 * 60_000;

export const KIND_LABEL: Record<Kind, string> = { once: '一次性', cron: '周期', daemon: '常驻' };
export const SRC_LABEL: Record<Src, string> = { xj: 'Xuanji', ld: 'launchd' };

const RUN: PillSpec = { cls: 'pill-run', txt: '运行中' };
const BLOCKED: PillSpec = { cls: 'pill-blk', txt: '需审批' };
const FAIL: PillSpec = { cls: 'pill-err', txt: '失败' };
const OUTCOME: Record<string, PillSpec> = {
  done: { cls: 'pill-done', txt: '已完成' },
  error: FAIL,
  missed: { cls: 'pill-blk', txt: '已错过' },
  canceled: { cls: 'pill-idle', txt: '已取消' },
};

const pad = (n: number) => String(n).padStart(2, '0');
const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 「今天 17:00」「明天 10:00」「12/20 周六 09:00」 */
export function fmtNext(ts: number | null, now = Date.now()): string {
  if (ts == null) return '—';
  const t = new Date(ts);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dd = Math.round((day(t) - day(new Date(now))) / 864e5);
  const hm = `${pad(t.getHours())}:${pad(t.getMinutes())}`;
  if (dd === 0) return `今天 ${hm}`;
  if (dd === 1) return `明天 ${hm}`;
  return `${t.getMonth() + 1}/${t.getDate()} ${WD[t.getDay()]} ${hm}`;
}

/** 「9/10 20:11」 */
export function fmtStamp(ts: number): string {
  const t = new Date(ts);
  return `${t.getMonth() + 1}/${t.getDate()} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
}

/** 一次性任务是否已结束:终态,或关着且执行时间已过了宽限期(再打开也只会被判错过) */
export function xjEnded(j: ScheduledJob, now = Date.now()): boolean {
  if (j.kind !== 'once') return false;
  if (j.status === 'done' || j.status === 'error' || j.status === 'missed' || j.status === 'canceled') return true;
  return j.status === 'paused' && j.runAt != null && now - j.runAt > GRACE_MS;
}

export function xjRow(j: ScheduledJob, now = Date.now()): CronRow {
  const base = { key: `xj:${j.id}`, src: 'xj' as const, kind: j.kind, name: j.name, orig: null, xj: j };
  if (xjEnded(j, now)) {
    return {
      ...base,
      ended: true,
      on: false,
      pill: OUTCOME[j.status] ?? OUTCOME.canceled!,
      clock: j.runAt ? fmtStamp(j.runAt) : '—',
      rel: '',
      nextAt: null,
    };
  }
  const on = j.status === 'pending' || j.status === 'running' || j.status === 'blocked';
  const pill =
    j.status === 'running'
      ? RUN
      : j.status === 'blocked'
        ? BLOCKED
        : j.status === 'fused' || (j.kind === 'cron' && j.status === 'pending' && j.consecutiveFailures > 0)
          ? FAIL
          : null;
  if (j.kind === 'once') {
    return {
      ...base,
      ended: false,
      on,
      pill,
      clock: j.runAt ? fmtStamp(j.runAt) : '—',
      rel: on ? (j.runAt ? `将于 ${fmtNext(j.runAt, now)}` : '') : '不会执行',
      nextAt: on ? j.runAt : null,
    };
  }
  return {
    ...base,
    ended: false,
    on,
    pill,
    clock: j.cronExpr ?? '—',
    rel:
      j.status === 'fused'
        ? `连续 ${j.consecutiveFailures} 次失败,已自动关闭`
        : on
          ? j.nextRunAt
            ? `下次 ${fmtNext(j.nextRunAt, now)}`
            : ''
          : '不会触发',
    nextAt: on ? j.nextRunAt : null,
  };
}

export function ldRow(j: LaunchdJob, now = Date.now()): CronRow {
  const base = {
    key: `ld:${j.label}`,
    src: 'ld' as const,
    kind: j.kind,
    name: j.alias || j.name,
    orig: j.alias ? j.name : null,
    ended: false,
    on: j.on,
    ld: j,
  };
  if (j.kind === 'daemon') {
    if (!j.on) return { ...base, pill: null, clock: '—', rel: '已停止', nextAt: null };
    if (!j.running) return { ...base, pill: FAIL, clock: `退出码 ${j.lastExit ?? '?'}`, rel: '节流重启中', nextAt: null };
    return { ...base, pill: null, clock: `PID ${j.pid}`, rel: '常驻', nextAt: null };
  }
  const failed = j.on && !j.running && j.lastExit != null && j.lastExit !== 0;
  return {
    ...base,
    pill: j.running ? RUN : failed ? FAIL : null,
    clock: j.cron ?? j.scheduleText ?? '—',
    rel: j.on ? (j.nextRunAt ? `下次 ${fmtNext(j.nextRunAt, now)}` : '') : '不会触发',
    nextAt: j.on ? j.nextRunAt : null,
  };
}

/** 需审批 / 失败 / 运行中置顶 → 开着的按下次触发升序(常驻排在定时之后)→ 关着的垫底 */
export function sortRows(rows: CronRow[]): CronRow[] {
  const urgent = (r: CronRow) => (r.pill && (r.pill === RUN || r.pill === BLOCKED || r.pill === FAIL) ? 0 : 1);
  const next = (r: CronRow) => r.nextAt ?? (r.kind === 'daemon' && r.on ? 8e15 : 9e15);
  return [...rows].sort(
    (a, b) => urgent(a) - urgent(b) || Number(b.on) - Number(a.on) || next(a) - next(b) || a.name.localeCompare(b.name),
  );
}

/** 已结束的一次性任务:最近执行的在前 */
export function sortEnded(rows: CronRow[]): CronRow[] {
  return [...rows].sort((a, b) => (b.xj?.runAt ?? 0) - (a.xj?.runAt ?? 0));
}

// ---------- 表单常量(新建模态与详情抽屉共用) ----------

export const PERM_LABEL: Record<string, string> = {
  acceptEdits: '自动接受编辑',
  default: '保守',
  plan: '计划模式',
  bypassPermissions: '完全放行',
};
export const PERMS = ['acceptEdits', 'default', 'plan', 'bypassPermissions'];
export const MODELS = ['sonnet', 'opus', 'haiku', 'fable'];
export const BUDGETS: [string, number | undefined][] = [
  ['$10 / 次', 10],
  ['$20 / 次', 20],
  ['$50 / 次', 50],
  ['$100 / 次', 100],
  ['不限', undefined],
];
/** 详情抽屉里执行时间的快捷选项(璇玑与 launchd 共用) */
export const DRAWER_CRON_CHIPS: [string, string][] = [
  ['0 9 * * *', '每天 09:00'],
  ['0 9 * * 1-5', '工作日 09:00'],
  ['0 18 * * 5', '每周五 18:00'],
  ['30 9-21 * * *', '9:30–21:30 每小时'],
];
