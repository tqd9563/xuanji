/**
 * cron 子集 ⇄ launchd StartCalendarInterval 互转(纯函数,无 IO)。
 *
 * launchd 的日历触发是「若干个字典」,每个字典的键(Minute/Hour/Day/Month/Weekday)缺省即通配;
 * 一个 cron 表达式按各字段取值集合做笛卡尔积,就展开成这样一组字典。反过来,只有当一组字典
 * 恰好等于某组集合的笛卡尔积时,才能无损地还原成一条 cron——否则返回 null,由界面只读展示。
 *
 * 编辑约束(与 DESIGN.md「定时任务列表」一致):
 * - 分钟不许 `*` / `*\/N`:那是分钟级高频任务,应改 plist 的 StartInterval,不该展开成几百条字典;
 * - 展开上限 200 条,超出要求收窄;
 * - 不许同时限定「日」和「周」:cron 对二者取并、launchd 的语义各版本说法不一,干脆不接这种写法。
 */

export interface CalendarEntry {
  Minute?: number;
  Hour?: number;
  Day?: number;
  Month?: number;
  Weekday?: number;
}

type Key = keyof CalendarEntry;
/** 按 cron 字段顺序:分 时 日 月 周 */
const FIELDS: { key: Key; lo: number; hi: number }[] = [
  { key: 'Minute', lo: 0, hi: 59 },
  { key: 'Hour', lo: 0, hi: 23 },
  { key: 'Day', lo: 1, hi: 31 },
  { key: 'Month', lo: 1, hi: 12 },
  { key: 'Weekday', lo: 0, hi: 7 },
];

export const MAX_ENTRIES = 200;

export class CronSubsetError extends Error {}

/** 解析一个字段;返回 null 表示通配 `*` */
function parseField(src: string, lo: number, hi: number): number[] | null {
  if (src === '*') return null;
  const out = new Set<number>();
  for (const part of src.split(',')) {
    const m = part.match(/^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/);
    if (!m) throw new CronSubsetError(`无法解析「${part}」`);
    const a = m[1] === '*' ? lo : Number(m[1]);
    const b = m[2] != null ? Number(m[2]) : m[1] === '*' || m[3] ? hi : a;
    const step = m[3] ? Number(m[3]) : 1;
    if (step < 1) throw new CronSubsetError(`「${part}」步长必须 ≥ 1`);
    if (a < lo || b > hi || a > b) throw new CronSubsetError(`「${part}」超出范围 ${lo}-${hi}`);
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return [...out].sort((x, y) => x - y);
}

/** cron 表达式 → 各字段取值集合(周日统一为 0) */
export function parseCron(expr: string): (number[] | null)[] {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new CronSubsetError('需要 5 段:分 时 日 月 周');
  const sets = parts.map((p, i) => parseField(p, FIELDS[i]!.lo, FIELDS[i]!.hi));
  const wd = sets[4];
  if (wd) sets[4] = [...new Set(wd.map((v) => v % 7))].sort((x, y) => x - y);
  return sets;
}

/** 编辑用:把 cron 展开成 StartCalendarInterval 字典数组,不合约束即抛 CronSubsetError */
export function cronToCalendar(expr: string): CalendarEntry[] {
  const parts = expr.trim().split(/\s+/);
  if (parts.length === 5 && (parts[0] === '*' || parts[0]!.startsWith('*/'))) {
    throw new CronSubsetError('分钟不能是 * 或 */N——分钟级高频任务请直接改 plist 的 StartInterval');
  }
  const sets = parseCron(expr);
  if (sets[2] && sets[4]) throw new CronSubsetError('不支持同时限定「日」和「周」');
  let n = 1;
  for (const s of sets) if (s) n *= s.length;
  if (n > MAX_ENTRIES) throw new CronSubsetError(`会展开成 ${n} 条 launchd 时间,超过 ${MAX_ENTRIES} 的上限;请收窄`);
  let acc: CalendarEntry[] = [{}];
  // 外层按 周→月→日→时→分 展开,数组顺序就是自然时间顺序,plist 读起来顺眼
  for (const i of [4, 3, 2, 1, 0]) {
    const s = sets[i];
    if (!s) continue;
    const key = FIELDS[i]!.key;
    acc = acc.flatMap((e) => s.map((v) => ({ ...e, [key]: v })));
  }
  // 键按 cron 字段顺序排,与人写的 plist 一致
  return acc.map((e) => {
    const o: CalendarEntry = {};
    for (const f of [...FIELDS].reverse()) if (e[f.key] !== undefined) o[f.key] = e[f.key];
    return o;
  });
}

function fmtField(vals: number[] | null): string {
  if (!vals) return '*';
  const out: string[] = [];
  let i = 0;
  while (i < vals.length) {
    let j = i;
    while (j + 1 < vals.length && vals[j + 1] === vals[j]! + 1) j++;
    if (j - i >= 2) out.push(`${vals[i]}-${vals[j]}`);
    else for (let k = i; k <= j; k++) out.push(String(vals[k]));
    i = j + 1;
  }
  return out.join(',');
}

/** 展示用:StartCalendarInterval → cron;不能无损还原时返回 null */
export function calendarToCron(raw: unknown): string | null {
  const list = (Array.isArray(raw) ? raw : [raw]).filter((e): e is Record<string, unknown> => !!e && typeof e === 'object');
  if (!list.length) return null;
  const norm = list.map((e) => {
    const o: CalendarEntry = {};
    for (const f of FIELDS) {
      const v = e[f.key];
      if (v === undefined) continue;
      if (typeof v !== 'number' || !Number.isInteger(v)) return null;
      o[f.key] = f.key === 'Weekday' ? v % 7 : v;
    }
    return o;
  });
  if (norm.some((e) => e === null)) return null;
  const entries = norm as CalendarEntry[];
  const keySig = (e: CalendarEntry) => FIELDS.filter((f) => e[f.key] !== undefined).map((f) => f.key).join();
  const sig = keySig(entries[0]!);
  if (entries.some((e) => keySig(e) !== sig)) return null;
  const sets = FIELDS.map((f) =>
    entries[0]![f.key] === undefined ? null : [...new Set(entries.map((e) => e[f.key]!))].sort((x, y) => x - y),
  );
  const unique = new Set(entries.map((e) => FIELDS.map((f) => e[f.key] ?? '*').join(' ')));
  let product = 1;
  for (const s of sets) if (s) product *= s.length;
  if (product !== unique.size) return null;
  return sets.map(fmtField).join(' ');
}

const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const pad = (v: number) => String(v).padStart(2, '0');

/** 给界面的展开摘要:每天几个时刻、写入 plist 共几条、时刻清单 */
export function describeCron(expr: string): { summary: string; ticks: string[]; entries: number } {
  const [mi, h, d, , w] = parseCron(expr);
  const minutes = mi ?? Array.from({ length: 60 }, (_, i) => i);
  const ticks: string[] = [];
  for (const hh of h ?? [null]) for (const m of minutes) ticks.push(hh == null ? `每时:${pad(m)}` : `${pad(hh)}:${pad(m)}`);
  let entries = 1;
  for (const s of parseCron(expr)) if (s) entries *= s.length;
  if (!mi) entries *= 60;
  const days = w ? (w.join() === '1,2,3,4,5' ? '工作日' : w.map((x) => WD[x]).join('、')) : d ? `每月 ${d.join('、')} 日` : '每天';
  const summary = ticks.length === entries ? `${days} · ${ticks.length} 个时刻` : `${days} · 每天 ${ticks.length} 个时刻(写入 plist 共 ${entries} 条)`;
  return { summary, ticks, entries };
}
