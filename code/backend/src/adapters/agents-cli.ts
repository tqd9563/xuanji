/**
 * AgentsCliAdapter —— 包装 `claude agents --json` 官方 CLI 出口。
 * 失败降级为空列表 + 健康标记,不 crash(T6 风险缓解)。
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { AgentSession, SessionState } from '../types.js';

const execFileP = promisify(execFile);

export interface RawAgent {
  id: string;
  cwd: string;
  kind: string;
  startedAt: number;
  sessionId: string;
  name?: string;
  pid?: number;
  state?: string;
  status?: string;
}

/** agents JSON 的 state/status → 内部四态。未知值按运行痕迹保守归为 idle。 */
export function normalizeState(raw: RawAgent): SessionState {
  const s = (raw.state ?? raw.status ?? '').toLowerCase();
  if (s === 'blocked' || s === 'waiting') return 'blocked';
  if (s === 'done' || s === 'exited' || s === 'completed') return 'done';
  if (s === 'running' || s === 'working' || s === 'busy') return 'running';
  if (s === 'idle') return 'idle';
  // 未知状态:有存活 pid 视为 running,否则 idle
  return raw.pid ? 'running' : 'idle';
}

export function toAgentSession(raw: RawAgent): AgentSession {
  const state = normalizeState(raw);
  const kind = raw.kind === 'interactive' ? 'interactive' : 'background';
  const pidAlive = raw.pid ? isPidAlive(raw.pid) : false;
  return {
    id: raw.id,
    sessionId: raw.sessionId,
    name: raw.name?.trim() || raw.id,
    cwd: raw.cwd,
    project: raw.cwd.split('/').filter(Boolean).pop() ?? raw.cwd,
    kind,
    state,
    startedAt: raw.startedAt,
    readonly: kind === 'interactive' && pidAlive,
  };
}

export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export interface AgentsResult {
  ok: boolean;
  sessions: AgentSession[];
  error?: string;
}

/** agents CLI 是子进程调用(数百 ms),看板 5s 轮询 + 仪表盘 + 用量端点都依赖它:短 TTL 合并重复拉起 */
let agentsCache: { at: number; result: AgentsResult } | null = null;
const AGENTS_TTL_MS = 2_500;

/**
 * 每次返回卡片副本,绝不把缓存里的对象直接交出去。
 *
 * sessionsBoard 会原地改写这些对象(name/detail 覆盖、归档改 state=done、验收中改 state=review)。
 * 若把缓存对象本体交出去,TTL 内的第二次轮询拿到的就是「已经被上一轮改过状态」的卡:
 * 主循环 columns[s.state].push(s) 会把它直接塞进 review/done 列,跳过 applyArchives/promoteReview,
 * 挂起与归档记录形同虚设(2026-08-05 实测:挂起后卡片始终不动)。
 */
function cloneResult(r: AgentsResult): AgentsResult {
  return { ...r, sessions: r.sessions.map((s) => ({ ...s })) };
}

/** 正在飞的那次拉取:TTL 只挡「已完成」的重复,挡不住并发——看板与 App 的两个 5s 轮询
 *  同刻到达时双双未命中,各起一个 claude 子进程(2026-09-23 实测 10s 内 4 个 PID,
 *  即每轮两个);用户页面里看到 /api/sessions 成对、每次 180~750ms 就是它。 */
let agentsInflight: Promise<AgentsResult> | null = null;

export async function listAgents(): Promise<AgentsResult> {
  if (agentsCache && Date.now() - agentsCache.at < AGENTS_TTL_MS) return cloneResult(agentsCache.result);
  if (!agentsInflight) {
    agentsInflight = listAgentsUncached()
      .then((result) => {
        if (result.ok) agentsCache = { at: Date.now(), result };
        return result;
      })
      .finally(() => {
        agentsInflight = null;
      });
  }
  return cloneResult(await agentsInflight);
}

async function listAgentsUncached(): Promise<AgentsResult> {
  try {
    const { stdout } = await execFileP('claude', ['agents', '--json', '--all'], {
      timeout: 15_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const arr = JSON.parse(stdout);
    if (!Array.isArray(arr)) return { ok: false, sessions: [], error: 'unexpected output shape' };
    lastRaw = arr;
    const sessions = arr
      .filter((a: any) => a && typeof a.id === 'string' && typeof a.sessionId === 'string')
      .map((a: RawAgent) => toAgentSession(a));
    return { ok: true, sessions };
  } catch (e) {
    return { ok: false, sessions: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** 最近一次 agents 原始输出(系统监控要用 interactive 条目的 pid,而这些条目没有 id 字段、不进看板卡片) */
let lastRaw: unknown[] = [];

export interface AgentProcess {
  pid: number;
  sessionId: string;
  name: string;
}

/**
 * 存活的 claude 会话进程(系统监控按 pid 认进程树)。
 *
 * 与 listAgents 分开:终端 interactive 条目在 CLI 输出里没有 `id`,listAgents 按卡片口径把它们滤掉了
 * (看板的终端会话另有来源);这里只要 pid ↔ sessionId,不改看板口径。共用同一份 TTL 缓存,不多拉 CLI。
 */
export async function agentProcesses(): Promise<AgentProcess[]> {
  await listAgents();
  return agentProcessesFrom(lastRaw, isPidAlive);
}

/** 纯函数部分(可测):带存活 pid 的条目 → 会话进程 */
export function agentProcessesFrom(raw: unknown[], alive: (pid: number) => boolean): AgentProcess[] {
  const out: AgentProcess[] = [];
  for (const a of raw as Partial<RawAgent>[]) {
    if (!a || typeof a.pid !== 'number' || typeof a.sessionId !== 'string') continue;
    if (!alive(a.pid)) continue;
    out.push({ pid: a.pid, sessionId: a.sessionId, name: a.name?.trim() || a.sessionId.slice(0, 8) });
  }
  return out;
}

/** 系统 PATH 上的 `claude`(用户终端那份);派发会话用的是 SDK 自带的另一份,见 sdkCliVersion */
export async function cliVersion(): Promise<string | null> {
  try {
    const { stdout } = await execFileP('claude', ['--version'], { timeout: 10_000 });
    return stdout.trim().split('\n')[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Agent SDK 自带 CLI 的版本(派发会话、模型目录探测实际跑的那份),格式对齐 `claude --version`。
 * 它与系统 `claude` 各自升级、版本常不一致(2026-11 系统 2.1.312 vs SDK 自带 2.1.280),
 * 模型目录的缓存键必须用这份,否则升级 SDK 后启动预热会误判命中。读不到返回 null。
 */
export function sdkCliVersion(): string | null {
  try {
    const entry = createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk');
    const manifest = JSON.parse(readFileSync(join(dirname(entry), 'manifest.json'), 'utf8')) as { version?: unknown };
    return typeof manifest.version === 'string' ? `${manifest.version} (Claude Code)` : null;
  } catch {
    return null;
  }
}

/** 转后台派发:claude --bg,daemon 托管,立即返回(在 cwd 下执行)。name = 用户在发送前用 /rename 起的名字 */
export async function bgDispatch(cwd: string, prompt: string, name?: string): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await execFileP('claude', ['--bg', ...(name ? [`--name=${name}`] : []), prompt], {
      cwd,
      timeout: 30_000,
      maxBuffer: 1024 * 1024,
    });
    return { ok: true, output: (stdout + stderr).trim().slice(0, 500) };
  } catch (e) {
    return { ok: false, output: e instanceof Error ? e.message : String(e) };
  }
}

/** 交接摘要:headless 一发,低成本模型,无工具 */
export async function summarizeForHandoff(transcript: string): Promise<string> {
  const prompt = `以下是一段 AI 会话的记录节选。请生成一份简洁的交接摘要(中文,≤300字),分三部分:结论、未完成事项、关键口径/约束。只输出摘要本身。\n\n---\n${transcript.slice(0, 24000)}`;
  const { stdout } = await execFileP(
    'claude',
    ['-p', prompt, '--model', 'claude-haiku-4-5-20251001', '--output-format', 'text'],
    { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
  );
  return stdout.trim();
}

/** 系统 crontab 只读列出(M1:展示不接管) */
export async function readCrontab(): Promise<string[]> {
  try {
    const { stdout } = await execFileP('crontab', ['-l'], { timeout: 5_000 });
    return stdout
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
  } catch {
    return [];
  }
}
