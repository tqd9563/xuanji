/**
 * 委派外部 agent 的前端共用逻辑:点名识别、委派卡与工具调用的对位、卡片上的摘要文案、草稿改动比对。
 * 规则见 .planning/xuanji/product-plan.md §4.7;组件规范见 DESIGN.md「委派」。
 */
import type { DelegationView } from '@/api/types';

/** SDK 给进程内 MCP 工具起的全名,与后端 services/dispatch.ts 的 DELEGATE_TOOL 一致 */
export const DELEGATE_TOOL = 'mcp__xuanji__delegate';

/* ---------- 点名识别(与后端 services/delegate/mentions.ts 同一套规则,改一处要改两处) ---------- */

/** 抹掉围栏代码块与行内代码(换成等长空白,不挪动其余字符的位置) */
export function stripCode(text: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  let out = text.replace(/(^|\n)([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n[ \t]*\3[^\n]*(?=\n|$)|$)/g, (m) => blank(m));
  out = out.replace(/`[^`\n]*`/g, (m) => blank(m));
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `@名字` 独立成词:前后不能是会把它连成别的词的 ASCII 字符;汉字与中文标点紧挨着算独立 */
const mentionRe = (ids: readonly string[], flags: string) =>
  new RegExp(`(?<![A-Za-z0-9_.\\-/@])@(${ids.map(esc).join('|')})(?![A-Za-z0-9_\\-/]|\\.[A-Za-z0-9])`, flags);

/** 消息里点了名的 agent(小写、去重)。代码块与行内代码里的不算 */
export function findMentions(text: string, ids: readonly string[]): string[] {
  if (!text || ids.length === 0) return [];
  const hit = new Set<string>();
  for (const m of stripCode(text).matchAll(mentionRe(ids, 'gi'))) hit.add(m[1]!.toLowerCase());
  return [...hit];
}

/** 把一段纯文本切成「普通文字 / 点名」片段,气泡里据此高亮。调用方保证传进来的不是代码 */
export function splitMentions(text: string, ids: readonly string[]): { text: string; mention: boolean }[] {
  if (!text || ids.length === 0) return [{ text, mention: false }];
  const out: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(mentionRe(ids, 'gi'))) {
    const at = m.index!;
    if (at > last) out.push({ text: text.slice(last, at), mention: false });
    out.push({ text: m[0], mention: true });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), mention: false });
  return out;
}

/**
 * 输入框光标前是否正在打一个 `@xxx`:返回已打的部分(可为空串),不是则 null。
 * 光标在代码块或行内代码里时不算。
 */
export function atQuery(value: string, caret: number): string | null {
  const upto = value.slice(0, caret);
  const m = upto.match(/(?:^|[^A-Za-z0-9_.\-/@])@([A-Za-z]*)$/);
  if (!m) return null;
  // 代码里的 @ 不弹面板。围栏(含还没闭合的):把光标之前的代码抹掉后,@ 还在才算
  if (stripCode(upto)[upto.length - m[1]!.length - 1] !== '@') return null;
  // 行内代码还没打完(这一行里反引号是奇数个)时同样不算
  const line = upto.slice(upto.lastIndexOf('\n') + 1);
  if ((line.match(/`/g)?.length ?? 0) % 2 === 1) return null;
  return m[1]!.toLowerCase();
}

/* ---------- 委派卡与工具调用的对位 ---------- */

/**
 * 把委派视图对到对话流里那几次 `mcp__xuanji__delegate` 工具调用上。
 * 首选工具调用 id(后端记了 toolUseId);对不上的(老记录、id 没拿到)按先后顺序一一配对——
 * 每次委派工具调用都恰好留一条记录(含没发出去的),所以顺序配对在同一个会话里成立。
 */
export function matchDelegations(toolIds: readonly (string | undefined)[], views: readonly DelegationView[]): Map<number, DelegationView> {
  const out = new Map<number, DelegationView>();
  const byTool = new Map<string, DelegationView>();
  for (const v of views) if (v.toolUseId) byTool.set(v.toolUseId, v);
  const used = new Set<string>();
  toolIds.forEach((id, i) => {
    const v = id ? byTool.get(id) : undefined;
    if (v) {
      out.set(i, v);
      used.add(v.id);
    }
  });
  const rest = views.filter((v) => !used.has(v.id) && !v.toolUseId).sort((a, b) => a.startedAt - b.startedAt);
  let k = 0;
  toolIds.forEach((_, i) => {
    if (!out.has(i) && k < rest.length) out.set(i, rest[k++]!);
  });
  return out;
}

/** 合并两批视图:同一个委派编号以后者为准(实时事件盖过历史快照),按开始时间排序 */
export function mergeViews(base: readonly DelegationView[], incoming: readonly DelegationView[]): DelegationView[] {
  const m = new Map<string, DelegationView>();
  for (const v of base) m.set(v.id, v);
  for (const v of incoming) m.set(v.id, v);
  return [...m.values()].sort((a, b) => a.startedAt - b.startedAt);
}

/* ---------- 卡片文案 ---------- */

export function fmtDur(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** 过程记录里的时间列:m:ss */
export const fmtOffset = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export const STATE_PILL: Record<DelegationView['state'], { cls: string; label: string }> = {
  running: { cls: 'pill-run', label: 'running' },
  ok: { cls: 'pill-done', label: 'done' },
  failed: { cls: 'pill-err', label: 'failed' },
  aborted: { cls: 'pill-idle', label: 'aborted' },
  refused: { cls: 'pill-idle', label: 'refused' },
};

export const FAILURE_LABEL: Record<string, string> = { auth: '认证问题', timeout: '超时', api: '接口报错', empty: '无有效输出' };

export const baseName = (p: string) => p.split('/').pop() || p;

/** 路径里的家目录缩成 ~(只做展示) */
export const tildePath = (p: string) => p.replace(/^\/Users\/[^/]+/, '~');

/* ---------- 草稿改动 ---------- */

/** 第二稿里相对第一稿新出现的行(非空行) */
export function changedLines(before: string, after: string): Set<string> {
  const old = new Set(before.split('\n'));
  return new Set(after.split('\n').filter((l) => l.trim() && !old.has(l)));
}
