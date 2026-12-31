import type {
  AccountPrefs,
  ClosedSession,
  CronsResult,
  Dashboard,
  Memory,
  TrashedMemory,
  ProjectsResult,
  Replay,
  ResolvedWorkdir,
  ScheduledJob,
  ScheduledRun,
  LaunchdJob,
  LaunchdLogTail,
  CronPreview,
  SessionsBoard,
  Skill,
  Todo,
  Prompt,
  UsageRange,
  UsageReport,
  LoginStatusReport,
  LyricsReport,
  NcmLoginState,
  NowPlayingReport,
  SongLikeReport,
  WeeklyUsageReport,
  WeeklyDraft,
  WeeklyReview,
  WorklogCard,
  SideQuestion,
  TermInfo,
  TermSessionInfo,
  LarkStatus,
  NotifyBot,
  NotifyBotsList,
  NotifyVerifyResult,
  DelegationView,
  DelegateOverview,
  DelegateTestStep,
} from './types';
import type { SlashCmdInfo } from '@/lib/slash';
import type { ModelBadges, ModelOption } from '@/lib/models';
import type { UpdateJob } from './types';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return res.json() as Promise<T>;
}

async function mutate<T>(path: string, method: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `${path} → ${res.status}`);
  return json;
}

export const api = {
  dashboard: () => get<Dashboard>('/api/dashboard'),
  /** 斜杠命令兜底目录:会话建立前先拿这份,本会话的权威列表随后由 ws commands 事件整份替换 */
  slashCommands: () => get<{ cmds: SlashCmdInfo[]; fresh: boolean; uses?: Record<string, number> }>('/api/slash-commands'),
  /** 账户级偏好(跨设备):派发默认值与通知范围。外观/快捷键在前端 localStorage,不走这里 */
  /** 模型目录(CLI /model 面板那份,后端缓存);models 为空 = 还没拉到,前端走兜底 */
  models: () => get<{ models: ModelOption[]; cliVersion: string | null; at: number; badges?: ModelBadges }>('/api/models'),
  /** 选用了某模型(真实 id):new → latest */
  modelUsed: (model: string) => mutate<{ badges: ModelBadges }>('/api/models/used', 'POST', { model }),
  /** /update:发起升级(已有任务在跑则返回那一个),之后按 id 轮询 */
  startUpdate: () => mutate<UpdateJob>('/api/update', 'POST', {}),
  updateJob: (id: number) => get<UpdateJob>(`/api/update/${id}`),
  prefs: () => get<{ prefs: AccountPrefs }>('/api/prefs'),
  putPrefs: (patch: Partial<AccountPrefs>) =>
    mutate<{ prefs: AccountPrefs }>('/api/prefs', 'PUT', patch),
  /* 飞书中控(设置 › 飞书) */
  larkStatus: () => get<LarkStatus>('/api/lark/status'),
  /** 某个 Claude 会话的全部委派(历史回看;实时更新走派发通道的 delegate 事件) */
  delegations: (sessionId: string) =>
    get<{ delegations: DelegationView[] }>(`/api/delegations?sessionId=${encodeURIComponent(sessionId)}`),
  delegationDraft: (id: string) => get<{ path: string; content: string }>(`/api/delegations/${encodeURIComponent(id)}/draft`),
  delegateOverview: () => get<DelegateOverview>('/api/delegate/overview'),
  /** 连通与只读测试的一步;要真的起一次外部 agent,单步十几秒 */
  delegateTest: (id: string, step: 'access' | 'probe') =>
    mutate<DelegateTestStep>(`/api/delegate/agents/${encodeURIComponent(id)}/test`, 'POST', { step }),
  larkReconnect: () => mutate<LarkStatus>('/api/lark/reconnect', 'POST', {}),
  larkBindCode: () => mutate<{ code: string; expiresAt: number }>('/api/lark/bind-code', 'POST', {}),
  larkUnbind: () => mutate<{ ok: boolean }>('/api/lark/owner', 'DELETE', {}),
  larkTest: () => mutate<{ ok: boolean; error?: string }>('/api/lark/test', 'POST', {}),
  /* 通知机器人(设置 › 飞书 › 通知机器人;定时任务的飞书通知通道) */
  notifyBots: () => get<NotifyBotsList>('/api/lark/notify-bots'),
  notifyBotVerify: (appId: string, appSecret?: string) =>
    mutate<NotifyVerifyResult>('/api/lark/notify-bots/verify', 'POST', { appId, appSecret }),
  notifyBotDiscard: (appId: string) => mutate<{ ok: boolean }>('/api/lark/notify-bots/discard', 'POST', { appId }),
  notifyBotAdd: (appId: string) => mutate<{ bot: NotifyBot }>('/api/lark/notify-bots', 'POST', { appId }),
  notifyBotRemove: (id: string) => mutate<NotifyBotsList>(`/api/lark/notify-bots/${id}`, 'DELETE', {}),
  notifyBotDefault: (id: string) => mutate<NotifyBotsList>(`/api/lark/notify-bots/${id}/default`, 'POST', {}),
  notifyBotTest: (id: string) => mutate<{ ok: boolean; error?: string }>(`/api/lark/notify-bots/${id}/test`, 'POST', {}),
  notifyBotBind: (id: string) => mutate<{ code: string; expiresAt: number }>(`/api/lark/notify-bots/${id}/bind`, 'POST', {}),
  termInfo: () => get<TermInfo>('/api/terminal/info'),
  termCreate: (body: { cwd?: string; cols?: number; rows?: number }) =>
    mutate<{ session: TermSessionInfo }>('/api/terminal/sessions', 'POST', body),
  termKill: (id: string) => mutate<{ ok: boolean }>(`/api/terminal/sessions/${encodeURIComponent(id)}`, 'DELETE', {}),
  projects: () => get<ProjectsResult>('/api/projects'),
  sessions: () => get<SessionsBoard>('/api/sessions'),
  /** /wd 手输路径:后端展开 `~` 并校验是否为真实目录 */
  resolvePath: (p: string) =>
    get<ResolvedWorkdir>(`/api/resolve-path?path=${encodeURIComponent(p)}`),
  replay: (sessionId: string) => get<Replay>(`/api/sessions/${sessionId}/replay`),
  skills: () =>
    get<{ skills: Skill[]; usageCaliber: string; usageComputedAt: number }>('/api/skills'),
  /** 单技能近 30 天逐日触发次数(抽屉展开时才拉) */
  skillUsageDaily: (name: string) =>
    get<{ days: number[]; span: number }>(`/api/skills/${encodeURIComponent(name)}/usage-daily`),
  memories: () => get<{ memories: Memory[] }>('/api/memories'),
  /** 完整详情(正文不截断 + 最新 rev):进入编辑前取 */
  memoryDetail: (file: string) => get<{ memory: Memory }>(`/api/memories/detail?file=${encodeURIComponent(file)}`),
  /** 保存经验。文件在打开后被别处改过时不抛错,返回 conflict 带最新内容,由界面让用户选 */
  updateMemory: async (body: {
    file: string; description: string; type: string; body: string; indexHook: string; rev: string; force?: boolean;
  }): Promise<{ memory: Memory } | { conflict: Memory }> => {
    const res = await fetch('/api/memories', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { memory?: Memory; latest?: Memory; error?: string };
    if (res.status === 409 && json.latest) return { conflict: json.latest };
    if (!res.ok || !json.memory) throw new Error(json.error ?? `/api/memories → ${res.status}`);
    return { memory: json.memory };
  },
  /** 删除 = 移入回收目录(可恢复);共享经验 mode 默认 unmount(只卸载本项目) */
  deleteMemory: (file: string, mode: 'file' | 'unmount' | 'all') =>
    mutate<{ trashed: TrashedMemory }>('/api/memories/delete', 'POST', { file, mode, confirm: true }),
  memoryTrash: () => get<{ trash: TrashedMemory[] }>('/api/memories/trash'),
  restoreMemory: (id: string) => mutate<{ ok: boolean; file: string }>(`/api/memories/trash/${id}/restore`, 'POST', {}),
  searchMemories: (q: string) =>
    get<{ memories: Memory[] }>(`/api/memories/search?q=${encodeURIComponent(q)}`),
  /** 任务总结:窗口/项目/状态/关键词过滤全在后端做,前端只管展示 */
  worklog: (f?: { start?: number; end?: number; project?: string; status?: string; q?: string }) => {
    const p = new URLSearchParams();
    if (f?.start) p.set('start', String(f.start));
    if (f?.end) p.set('end', String(f.end));
    if (f?.project) p.set('project', f.project);
    if (f?.status && f.status !== 'all') p.set('status', f.status);
    if (f?.q) p.set('q', f.q);
    const qs = p.toString();
    return get<{ cards: WorklogCard[] }>(`/api/worklog${qs ? `?${qs}` : ''}`);
  },
  usage: (range: UsageRange = 'today') => get<UsageReport>(`/api/usage?range=${range}`),
  loginStatus: () => get<LoginStatusReport>('/api/login-status'),
  nowPlaying: () => get<NowPlayingReport>('/api/now-playing'),
  lyrics: () => get<LyricsReport>('/api/now-playing/lyrics'),
  songLike: () => get<SongLikeReport>('/api/now-playing/like'),
  setSongLike: (title: string, artist: string | null, liked: boolean) => mutate<{ liked: boolean }>('/api/now-playing/like', 'PUT', { title, artist, liked }),
  ncmLogin: () => get<{ state: NcmLoginState }>('/api/now-playing/login'),
  weeklyUsage: () => get<WeeklyUsageReport>('/api/weekly-usage'),
  // ---------- 待办 ----------
  todos: () => get<{ todos: Todo[] }>('/api/todos'),
  /** cwd 传绝对路径(界面已选好)或短名(外部脚本手打),后端统一宽松匹配 */
  createTodo: (title: string, cwd?: string | null) =>
    mutate<{ todo: Todo }>('/api/todos', 'POST', { title, cwd: cwd ?? null }),
  updateTodo: (id: number, patch: Partial<{ title: string; status: Todo['status']; cwd: string | null; sessionId: string | null }>) =>
    mutate<{ todo: Todo }>(`/api/todos/${id}`, 'PATCH', patch),
  deleteTodo: (id: number) => mutate<{ ok: boolean }>(`/api/todos/${id}`, 'DELETE', {}),
  // ---------- 提示词库 ----------
  prompts: () => get<{ prompts: Prompt[]; pinMax: number }>('/api/prompts'),
  createPrompt: (input: Pick<Prompt, 'trig' | 'name' | 'body' | 'cwd' | 'pinned'>) =>
    mutate<{ prompt: Prompt }>('/api/prompts', 'POST', input),
  updatePrompt: (id: number, patch: Partial<Pick<Prompt, 'trig' | 'name' | 'body' | 'cwd' | 'pinned'>>) =>
    mutate<{ prompt: Prompt }>(`/api/prompts/${id}`, 'PATCH', patch),
  deletePrompt: (id: number) => mutate<{ ok: boolean }>(`/api/prompts/${id}`, 'DELETE', {}),
  /** 插入一次(计数用,失败不影响插入本身) */
  usePrompt: (id: number) => mutate<{ prompt: Prompt }>(`/api/prompts/${id}/use`, 'POST', {}),
  palette: () => get<{ idx: Record<string, number> }>('/api/palette'),
  crons: () => get<CronsResult>('/api/crons'),
  // ---------- M2 ----------
  canResume: (sessionId: string) => get<{ ok: boolean; reason?: string }>(`/api/sessions/${sessionId}/can-resume`),
  /** 插件启停:后端执行 claude plugin enable/disable(铁律例外②) */
  togglePlugin: (id: string, enable: boolean) =>
    mutate<{ ok: boolean }>(`/api/plugins/${encodeURIComponent(id)}/toggle`, 'POST', { enable, confirm: true }),
  toggleSkill: (name: string, enable: boolean) =>
    mutate<{ ok: boolean }>(`/api/skills/${encodeURIComponent(name)}/toggle`, 'POST', { enable, confirm: true }),
  // ---------- 旁路提问 ----------
  sideQuestions: (sessionId: string) => get<{ records: SideQuestion[] }>(`/api/sessions/${sessionId}/side-questions`),
  saveSideQuestionMemory: (id: number, cwd: string) =>
    mutate<{ ok: boolean; file: string; existed?: boolean }>(`/api/side-questions/${id}/memory`, 'POST', { cwd, confirm: true }),
  renameSession: (sessionId: string, name: string) =>
    mutate<{ ok: boolean }>(`/api/sessions/${sessionId}/name`, 'PUT', { name }),
  handoff: (sessionId: string) =>
    mutate<{ summary: string; from: string }>('/api/dispatch/handoff', 'POST', { sessionId }),
  openUrl: (url: string) => mutate<{ ok: boolean }>('/api/open-url', 'POST', { url }),
  openLocalHtml: (path: string) => mutate<{ ok: boolean }>('/api/open-local-html', 'POST', { path }),
  closeSession: (sessionId: string) =>
    mutate<{ ok: boolean; ended: boolean }>(`/api/sessions/${sessionId}/close`, 'POST', { confirm: true }),
  closedSessions: (cwd?: string) =>
    get<{ sessions: ClosedSession[] }>(`/api/sessions/closed${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ''}`),
  unhideSession: (sessionId: string) =>
    mutate<{ ok: boolean }>(`/api/sessions/${sessionId}/unhide`, 'POST', {}),
  archiveSession: (sessionId: string) =>
    mutate<{ ok: boolean }>(`/api/sessions/${sessionId}/archive`, 'PUT', {}),
  unarchiveSession: (sessionId: string) =>
    mutate<{ ok: boolean }>(`/api/sessions/${sessionId}/archive`, 'DELETE', {}),
  suspendSession: (sessionId: string) =>
    mutate<{ ok: boolean }>(`/api/sessions/${sessionId}/suspend`, 'PUT', {}),
  unsuspendSession: (sessionId: string) =>
    mutate<{ ok: boolean }>(`/api/sessions/${sessionId}/suspend`, 'DELETE', {}),
  // ---------- 周回顾 ----------
  weeklyReview: (start: number, end: number) =>
    get<WeeklyReview>(`/api/weekly-review?start=${start}&end=${end}`),
  weeklyDrafts: () => get<{ drafts: WeeklyDraft[] }>('/api/weekly-review/drafts'),
  startWeeklyDraft: (start: number, end: number) =>
    mutate<{ id: number; dispatchId: string }>('/api/weekly-review/draft', 'POST', { start, end }),
  // ---------- 定时任务(M3) ----------
  schedules: () => get<{ jobs: ScheduledJob[] }>('/api/schedules'),
  createSchedule: (input: {
    kind: 'once' | 'cron';
    name: string;
    prompt: string;
    cwd: string;
    model?: string;
    permissionMode: string;
    maxBudgetUsd?: number;
    runAt?: number;
    cronExpr?: string;
    notifyBot?: string;
  }) => mutate<{ job: ScheduledJob }>('/api/schedules', 'POST', input),
  updateSchedule: (
    id: string,
    patch: Partial<{
      name: string;
      prompt: string;
      cwd: string;
      model: string | null;
      permissionMode: string;
      maxBudgetUsd: number | null;
      runAt: number | null;
      cronExpr: string | null;
      notifyBot: string;
    }>,
  ) => mutate<{ job: ScheduledJob }>(`/api/schedules/${id}`, 'PATCH', patch),
  deleteSchedule: (id: string) => mutate<{ ok: boolean }>(`/api/schedules/${id}`, 'DELETE', {}),
  scheduleRuns: (id: string, limit?: number) =>
    get<{ runs: ScheduledRun[]; total: number }>(`/api/schedules/${id}/runs${limit ? `?limit=${limit}` : ''}`),
  runScheduleNow: (id: string) => mutate<{ ok: boolean }>(`/api/schedules/${id}/run-now`, 'POST', {}),
  pauseSchedule: (id: string) => mutate<{ ok: boolean }>(`/api/schedules/${id}/pause`, 'POST', {}),
  resumeSchedule: (id: string) => mutate<{ ok: boolean }>(`/api/schedules/${id}/resume`, 'POST', {}),
  cancelSchedule: (id: string) => mutate<{ ok: boolean }>(`/api/schedules/${id}/cancel`, 'POST', {}),
  /** launchd 任务(铁律 2 例外⑤);error 非空 = launchctl 读取失败,璇玑任务不受影响 */
  launchdJobs: () => get<{ jobs: LaunchdJob[]; match: string; error?: string }>('/api/launchd/jobs'),
  launchdLogs: (label: string) =>
    get<{ out: LaunchdLogTail | null; err: LaunchdLogTail | null }>(`/api/launchd/jobs/${encodeURIComponent(label)}/logs`),
  launchdOp: (label: string, op: 'enable' | 'disable' | 'kickstart' | 'restart') =>
    mutate<{ ok: boolean }>(`/api/launchd/jobs/${encodeURIComponent(label)}/${op}`, 'POST', {}),
  updateLaunchd: (label: string, patch: { cron?: string; alias?: string | null }) =>
    mutate<{ ok: boolean; backup?: string }>(`/api/launchd/jobs/${encodeURIComponent(label)}`, 'PATCH', patch),
  cronPreview: (expr: string, target: 'launchd' | 'xuanji') =>
    get<CronPreview>(`/api/cron/preview?expr=${encodeURIComponent(expr)}&target=${target}`),
};

/** ws 变更订阅:scope 变化时回调,前端据此重取对应资源 */
export function subscribeChanges(onChange: (scope: string) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  const connect = () => {
    if (closed) return;
    const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${wsProto}://${location.host}/ws`);
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'changed') onChange(msg.scope);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
      if (!closed) setTimeout(connect, 3000);
    };
  };
  connect();
  return () => {
    closed = true;
    ws?.close();
  };
}
