/** 与 code/backend/src/types.ts 保持镜像的前端契约类型 */

export interface GitStatus {
  branch: string;
  modified: number;
  untracked: number;
  ahead: number | null;
}

export interface Project {
  name: string;
  path: string;
  encodedDir: string;
  sessionCount: number;
  memoryCount: number;
  lastActiveAt: number | null;
  heat: number[];
  git: GitStatus | null;
}

/** 'review'(验收中)由后端推导:已产出、非进行态、未处置的会话都在这列 */
export type SessionState = 'running' | 'blocked' | 'review' | 'idle' | 'done';

export interface AgentSession {
  id: string;
  sessionId: string;
  name: string;
  cwd: string;
  project: string;
  kind: 'interactive' | 'background';
  state: SessionState;
  startedAt: number;
  readonly: boolean;
  detail?: string;
  needs?: string;
  tokens?: number;
  source?: 'web';
  /** 后端进程内存活的派发会话:点击直接 attach 回原事件流 */
  dispatchId?: string;
  /** 最近一次产出时间:与本地已读表比较,标「待验收」 */
  lastOutputAt?: number;
  /** 手动拖到「已完成」的归档卡:提供撤销入口 */
  archived?: boolean;
  /** 在验收中显式「挂起」的卡:落在空闲列,提供回验收入口 */
  suspended?: boolean;
  /** 空闲自动退出的派发会话:进程已结束、卡片与记录保留,下条消息冷启动接上 */
  idleExited?: boolean;
  /** 定时任务跑出来、用户尚未接着聊过的会话(仅「需审批」时才会出现在看板上) */
  scheduled?: boolean;
}

export type ReplayEvent =
  | { kind: 'user'; text: string; ts?: string }
  | { kind: 'assistant'; text: string; model?: string; ts?: string }
  | { kind: 'tool'; id?: string; name: string; input: string; output?: string; isError?: boolean }
  | { kind: 'raw'; type: string; json: string }
  | {
      /** PR/MR 链接:同一 URL 的多条 pr-link 事件已在 adapter 合并成一条 */
      kind: 'pr';
      url: string;
      platform: 'gitlab' | 'github' | 'other';
      number?: number;
      repo?: string;
      updates: number;
      lastTs?: string;
      ts?: string;
    }
  | { kind: 'compact'; trigger?: string; preTokens?: number; durationMs?: number; summary?: string; ts?: string };

export interface Replay {
  sessionId: string;
  events: ReplayEvent[];
  skippedLines: number;
  title?: string;
  /** 主对话最近一条回复实际使用的思考深度 */
  effort?: string;
  /** 主对话最近一条回复所用的模型 id */
  model?: string;
}

/** 技能触发次数(各窗口计数 + 最近触发) */
export interface SkillUsage {
  d7: number;
  d30: number;
  d90: number;
  /** 最近一次触发时刻(ms);从未触发时缺省 */
  lastUsedAt?: number;
}

export interface Skill {
  name: string;
  description: string;
  version?: string;
  userInvocable: boolean;
  allowedTools?: string;
  source: 'user' | 'plugin';
  enabled: boolean;
  /** 插件技能所属插件;此时 name 为 `插件名:技能名` */
  plugin?: { id: string; name: string; version?: string; description?: string; enabled: boolean };
  body?: string;
  /** 索引尚未建好时缺省 */
  usage?: SkillUsage;
}

export interface Memory {
  name: string;
  description: string;
  type: 'user' | 'feedback' | 'project' | 'reference' | 'cross-project' | 'unknown';
  project: string;
  projectPath: string;
  file: string;
  body: string;
  links: string[];
  /** 原文指纹:编辑保存时带回,后端据此发现「打开之后被别处改过」 */
  rev: string;
  /** 列表里的 body 只取前 8000 字;编辑前取详情拿完整正文 */
  truncated: boolean;
  /** 共享经验(软链到 memory-shared)挂载到的其它项目;非共享为 null */
  sharedWith: string[] | null;
  /** MEMORY.md 里这条经验的摘要:会话启动时注入的是它,不是 description */
  indexHook: string | null;
}

export interface TrashedMemory {
  id: string;
  deletedAt: number;
  mode: 'file' | 'unmount' | 'all';
  memory: Memory;
}

/** 任务总结(wrapup skill 落在 ~/.claude/worklog/ 的一张卡) */
export interface WorklogCard {
  name: string;
  date: string;
  project: string;
  task: string;
  branch?: string;
  commits: string[];
  mr?: string;
  refs: string[];
  status: 'merged' | 'pending-merge' | 'unresolved' | 'unknown';
  session?: string;
  coversUntil?: string;
  file: string;
  sections: WorklogSections;
  degraded: boolean;
}

export interface WorklogSections {
  problem?: string;
  conclusion?: string;
  excluded: string[];
  residue: string[];
  decisions: string[];
  files: string[];
  raw?: string;
}

export interface ModelUsage {
  model: string;
  inputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** token 量:inOut = in + out + cacheWrite(与统计条同口径),cacheRead 单列 */
export interface TokenTotals {
  inOut: number;
  cacheRead: number;
}

export interface SessionUsage {
  sessionId: string;
  title: string;
  byModel: ModelUsage[];
  totalCostUsd: number;
  totalTokens: TokenTotals;
}

export interface ProjectUsage {
  /** 编码目录名,天然唯一,作稳定 key 用(展示名可能因末段撞名而不唯一) */
  dir: string;
  project: string;
  byModel: ModelUsage[];
  totalCostUsd: number;
  totalTokens: TokenTotals;
  sessions: SessionUsage[];
}

/** 用量窗口:today = 当日零点起;7d = 含今日的近 7 个自然日(与热力图同窗口) */
export type UsageRange = 'today' | '7d';

export interface UsageReport {
  range: UsageRange;
  since: number;
  projects: ProjectUsage[];
  totalCostUsd: number;
  totalTokens: TokenTotals;
  /**
   * 自动化侧汇总:只给类别总量,用于「开发 vs 自动化」对比。
   * scan = multica workspaces + narrate 叙述会话;biz-events = 业务事件抽取;
   * xiezhi = 黑产挖掘;lark-bot = 飞书机器人;strategy-doc = 策略文档(etl pre-push 钩子)
   */
  noise: {
    costUsd: number;
    tokens: TokenTotals;
    categories: { key: string; label: string; costUsd: number; tokens: TokenTotals }[];
  };
  caliber: string;
  computedAt: number;
}

export interface SessionsBoard {
  ok: boolean;
  error?: string;
  columns: Record<SessionState, AgentSession[]>;
  refreshedAt: number;
}

/** 已关闭(隐藏)会话:/resume 弹窗列表项 */
export interface ClosedSession {
  sessionId: string;
  name: string;
  cwd: string;
  project: string;
  hiddenAt: number;
}

/** 待办(自有数据,与后端 types.ts 镜像):随手记的想法,可带着项目与内容一键进派发页 */
export interface Todo {
  id: number;
  title: string;
  cwd: string | null;
  project: string | null;
  status: 'open' | 'doing' | 'done';
  sessionId: string | null;
  createdAt: number;
  startedAt: number | null;
  doneAt: number | null;
  source: 'web' | 'external';
}

/** 提示词(自有数据,与后端 types.ts 镜像):反复粘贴的开场白,`/p <trig>` 或钉选 chip 填进输入框 */
export interface Prompt {
  id: number;
  trig: string;
  name: string;
  body: string;
  /** null = 全局;否则只在该工作目录的派发页出现 */
  cwd: string | null;
  pinned: boolean;
  uses: number;
  lastUsedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectsResult {
  projects: Project[];
  filteredNoise: number;
  filteredMissing: number;
}

/** GET /api/resolve-path 回包,口径见 backend/services/paths.ts */
export interface ResolvedWorkdir {
  input: string;
  path: string;
  isDir: boolean;
}

export interface Dashboard {
  needsAttention: AgentSession[];
  running: AgentSession[];
  /** 「待验收」候选(空闲/已完成且有产出时间):是否未读由前端本地已读表判定 */
  reviewCandidates?: AgentSession[];
  strip: {
    todayPrompts: number;
    todayTokensInOut: number;
    todayCacheRead: number;
    todayCostUsd: number;
    activeProjects: number;
    systemCrons: number;
    scheduledJobs: { normal: number; fused: number; missed: number };
  };
  timeline: { time: number; project: string; message: string }[];
  heat: { project: string; days: number[] }[];
  usage: UsageReport;
  caliber: Record<string, string>;
  health: { cli: string | null; agentsOk: boolean };
}

// ---------- 定时任务(M3) ----------

export type ScheduledJobKind = 'once' | 'cron';

export type ScheduledJobStatus =
  | 'pending'
  | 'running'
  | 'blocked'
  | 'done'
  | 'error'
  | 'fused'
  | 'missed'
  | 'canceled'
  | 'paused';

export interface ScheduledJob {
  id: string;
  kind: ScheduledJobKind;
  name: string;
  prompt: string;
  cwd: string;
  model: string | null;
  permissionMode: string;
  maxBudgetUsd: number | null;
  runAt: number | null;
  cronExpr: string | null;
  status: ScheduledJobStatus;
  consecutiveFailures: number;
  resultSessionId: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
  /** resultSessionId 对应的派发会话仍在后端进程内时的 dispatchId(可 attach 接回);否则 null */
  liveDispatchId?: string | null;
  nextRunAt: number | null;
  /** 飞书通知机器人 id('xuanji' 或 app_id)或 'none' */
  notifyBot: string;
}

/** 本机 launchd 任务(后端 LaunchdJob 的镜像) */
export interface LaunchdJob {
  label: string;
  name: string;
  alias: string | null;
  kind: 'cron' | 'daemon';
  cron: string | null;
  scheduleText: string | null;
  on: boolean;
  loaded: boolean;
  running: boolean;
  pid: number | null;
  runs: number | null;
  lastExit: number | null;
  lastSignal: string | null;
  nextRunAt: number | null;
  program: string;
  cwd: string | null;
  plistPath: string;
  outPath: string | null;
  errPath: string | null;
}

export interface LaunchdLogTail {
  path: string;
  exists: boolean;
  text: string;
  mtime: number | null;
}

export type CronPreview =
  | { ok: true; summary: string; ticks: string[]; entries: number; nextRunAt: number | null }
  | { ok: false; error: string };

export interface ScheduledRun {
  id: number;
  jobId: string;
  scheduledFor: number;
  startedAt: number | null;
  finishedAt: number | null;
  status: 'running' | 'done' | 'error' | 'blocked' | 'missed';
  sessionId: string | null;
  costUsd: number | null;
  durationMs: number | null;
  error: string | null;
  /** 该期会话仍在后端进程内时的 dispatchId(可 attach 接回);否则 null */
  liveDispatchId?: string | null;
}

export interface CronsResult {
  app: ScheduledJob[];
  system: string[];
  caliber: string;
}

// ---------- 周回顾 ----------

export interface ReviewSession {
  sessionId: string;
  title: string;
  prompts: number;
  firstAt: number;
  lastAt: number;
  days: number[];
  promptTexts: string[];
  source: 'terminal' | 'web';
  costUsd: number;
}

export interface ReviewProject {
  project: string;
  path: string;
  prompts: number;
  days: number[];
  costUsd: number;
  commits: string[];
  sessions: ReviewSession[];
}

export interface WeeklyReview {
  range: { start: number; end: number; dayCount: number };
  totals: { prompts: number; sessions: number; projects: number; activeDays: number; costUsd: number };
  projects: ReviewProject[];
  /** 本周任务总结(worklog 卡):周报草稿的主料,回顾页也直接展示 */
  cards: WorklogCard[];
  caliber: Record<string, string>;
  computedAt: number;
}

export interface WeeklyDraft {
  id: number;
  rangeStart: number;
  rangeEnd: number;
  status: 'running' | 'done' | 'error';
  content: string | null;
  error: string | null;
  model: string;
  sessionId: string | null;
  createdAt: number;
  finishedAt: number | null;
}

/** 账户级偏好:与后端 services/prefs.ts 的 AccountPrefs 对应 */
export interface NotifyPrefs {
  dispatched: boolean;
  scheduled: boolean;
  terminal: boolean;
  blocked: boolean;
  turnEnd: boolean;
  error: boolean;
}

export interface AccountPrefs {
  model: string;
  effort: string;
  /** 思考深度选「自动」时落到哪一档 */
  autoEffort: string;
  perm: string;
  cwd: string;
  /** 「快速提问」目录:新会话未显式选目录时的落点,不绑仓库;空串 = 关闭 */
  quickAskCwd: string;
  bg: boolean;
  wrapupPrompt: string;
  notify: NotifyPrefs;
  monitor: MonitorPrefs;
  terminal: TerminalPrefs;
  lark: LarkPrefs;
  delegate: DelegatePrefs;
}

/** 委派外部 agent(账户):与后端 services/prefs.ts 的 DelegatePrefs 对应 */
export interface DelegatePrefs {
  gemini: { enabled: boolean; model: string };
  maxCalls: 1 | 2 | 3 | 5;
  timeoutMin: 5 | 15 | 30;
}

/** 委派过程记录的一行:与后端 services/delegate/delegate.ts 的 LogEntry 对应 */
export interface DelegationLogEntry {
  t: number;
  id: string;
  name: string;
  detail: string;
  ok: boolean | null;
  why?: string;
}

/** 委派视图:派发通道的 delegate 事件与 GET /api/delegations 共用,对应后端 DelegationView */
export interface DelegationView {
  id: string;
  threadId: string;
  round: number;
  toolUseId: string | null;
  agent: string;
  agentLabel: string;
  scene: string;
  state: 'running' | 'ok' | 'failed' | 'aborted' | 'refused';
  failure: string | null;
  message: string | null;
  userText: string;
  brief: string;
  startedAt: number;
  durationMs: number;
  toolCalls: number;
  model: string | null;
  log: DelegationLogEntry[];
  answer: string | null;
  answerBytes: number | null;
  answerPath: string | null;
  draft: { path: string; lines: number } | null;
}

export interface DelegateAgentStatus {
  id: string;
  label: string;
  installed: boolean;
  path: string | null;
  version: string | null;
  enabled: boolean;
  model: string;
  defaultModel: string | null;
  models: string[];
  lastTest: { at: number; ok: boolean; failed: 'auth' | 'read' | 'probe' | null } | null;
}

/** GET /api/delegate/overview */
export interface DelegateOverview {
  agents: DelegateAgentStatus[];
  pending: { id: string; label: string; version: string | null }[];
  stats: { dir: string | null; count: number; bytes: number } | null;
  /** 后端整体关闭了委派(XUANJI_DELEGATE=off) */
  off?: boolean;
}

export interface DelegateTestCheck {
  ok: boolean;
  detail: string;
}
export interface DelegateTestStep {
  auth?: DelegateTestCheck;
  read?: DelegateTestCheck | null;
  probe?: DelegateTestCheck;
  disabled?: boolean;
}

/** 飞书中控(账户):与后端 services/prefs.ts 的 LarkPrefs 对应。白名单不在偏好里,经绑定码写入 */
export interface LarkPrefs {
  enabled: boolean;
  push: 'locked' | 'off';
}

/** GET /api/lark/status:与后端 services/lark/bridge.ts 的 LarkStatus 对应 */
export interface LarkStatus {
  enabled: boolean;
  state: 'ok' | 'connecting' | 'unset' | 'fail' | 'off';
  error?: string;
  bot?: { name: string };
  owner?: { openId: string; boundAt: number };
  bindCode?: { code: string; expiresAt: number };
  push: 'locked' | 'off';
  locked: boolean;
}

/** 通知机器人(设置 › 飞书 › 通知机器人):与后端 services/lark/notify-bots.ts 的 NotifyBotView 对应 */
export interface NotifyBot {
  id: string;
  appId: string;
  name: string;
  avatar: string | null;
  /** 飞书中控那个「璇玑」,不可移除 */
  center: boolean;
  managedProfile: boolean;
  isDefault: boolean;
  ready: boolean;
  recipient?: { openId: string; source: 'center' | 'cli' | 'bind' };
  binding?: { code: string; expiresAt: number };
  bindError?: string;
  testError?: string;
}

export interface NotifyBotsList {
  bots: NotifyBot[];
  defaultId: string;
  /** 已移除机器人的名字(id → name) */
  gone: Record<string, string>;
}

export type NotifyVerifyResult =
  | { ok: true; appId: string; name: string; avatar: string | null; reused: boolean; profile: string }
  | { ok: false; code: 'secret' | 'nobot' | 'dup' | 'empty' | 'needSecret' | 'other'; error: string };

/** 全局终端行为(账户):与后端 services/prefs.ts 的 TerminalPrefs 对应;外观属本机,见 lib/terminal.ts */
export interface TerminalPrefs {
  cwdMode: 'session' | 'last' | 'home';
  navMode: 'keep' | 'hide';
}

/* ---------- 全局终端:与后端 adapters/ghostty.ts、services/terminal.ts 对应 ---------- */
export interface TermTheme {
  name: string;
  background: string;
  foreground: string;
  cursor: string;
  selection: string;
  palette: string[];
}
export interface GhosttyInfo {
  version: string | null;
  configPath: string;
  theme: TermTheme | null;
  fontConfigured: string | null;
  fontActual: string | null;
  fontSize: number;
  opacity: number;
  blur: number;
  cursorStyle: 'bar' | 'block' | 'underline';
  cursorBlink: boolean;
  globalKeys: string[];
  command: string | null;
}
export interface SysHotkey {
  id: number;
  name: string;
  combo: string;
  enabled: boolean;
}
export interface TermSessionInfo {
  id: string;
  cwd: string;
  createdAt: number;
  proc: string;
  busy: boolean;
  exited: boolean;
}
export interface TermInfo {
  /** 本请求是否来自本机直连;false 时终端整体不可用(手机 / Tailscale) */
  local: boolean;
  ghostty: GhosttyInfo | null;
  systemHotkeys: SysHotkey[];
  sessions: TermSessionInfo[];
}

/** 系统监控设置(账户):与后端 services/prefs.ts 的 MonitorPrefs 对应 */
export interface MonitorPrefs {
  mem: boolean;
  cpu: boolean;
  interval: 5 | 10 | 30 | 60;
  debounce: 1 | 2 | 3;
  pauseIdle: boolean;
  cpuWarn: number;
  cpuCrit: number;
  /** 空闲自动退出(分钟);0 = 关闭 */
  idleExit: 0 | 10 | 30 | 60 | 120;
}

/* ---------- 系统监控快照:与后端 services/sysmon/sampler.ts 对应 ---------- */
export type MonLevel = 'ok' | 'warn' | 'crit';
export type TipPart = string | { code: string } | { b: string };
export interface MonTip {
  rule: string;
  parts: TipPart[];
  jump?: 'mem';
}
export interface MonProc {
  pid: number;
  ppid: number;
  cmd: string;
  mem: number;
  cmprs: number;
  cpu: number;
  sessionId?: string;
}
export interface MonGroup {
  key: string;
  name: string;
  kind: 'app' | 'system' | 'dispatch' | 'terminal';
  mem: number;
  cmprs: number;
  cpu: number;
  procs: MonProc[];
}
export interface MonSessionUsage {
  mem: number;
  cmprs: number;
  cpu: number;
  procs: { pid: number; cmd: string; mem: number; cpu: number }[];
}
export interface SysmonSnapshot {
  ok: boolean;
  at: number;
  interval: number;
  debounce: number;
  error?: string;
  lastOkAt?: number;
  mem: {
    pressure: number;
    level: MonLevel;
    total: number;
    /** (active + wired + 压缩器)/ hw.memsize,整数百分比 */
    usedPct: number;
    app: number;
    compressor: number;
    cache: number;
    free: number;
    swapUsed: number;
    swapTotal: number;
    swapins: number;
    swapouts: number;
    pageSize: number;
    tips: MonTip[];
  } | null;
  cpu: {
    user: number;
    sys: number;
    idle: number;
    used: number;
    level: MonLevel;
    load: [number, number, number];
    ncpu: number;
    pcores: number | null;
    ecores: number | null;
    tips: MonTip[];
  } | null;
  groups: MonGroup[];
  totals: { procs: number; mem: number; cmprs: number; cpu: number };
  sessions: Record<string, MonSessionUsage>;
  sessionNames: Record<string, string>;
}

/** 旁路提问(/btw)记录:后端 side_questions 表的镜像,答案永不进主对话 */
export interface SideQuestion {
  id: number;
  sessionId: string;
  question: string;
  answer: string;
  /** SDK 合成答复(模型试图调工具而非直答时的兜底) */
  synthetic: boolean;
  route: 'direct' | 'fork';
  /** 「存为经验」落下的 memory 文件;null = 未沉淀 */
  memoryFile: string | null;
  createdAt: number;
}

// ---------- Weekly 用量曲线(后端 /api/weekly-usage) ----------

export interface WeeklyUsageSample {
  ts: number;
  all: number;
  resetsAt?: number;
  modelName?: string;
  modelPct?: number;
  source: 'probe' | 'session';
}

export interface HourlySessionCost {
  sessionId: string;
  title: string;
  project: string;
  source: 'web' | 'cron' | 'terminal';
  costUsd: number;
}

export interface HourlyUsageBucket {
  hour: number;
  totalCostUsd: number;
  sessionCount: number;
  top: HourlySessionCost[];
}

export interface WeeklyUsageReport {
  now: number;
  samples: WeeklyUsageSample[];
  hourly: HourlyUsageBucket[];
  probe: { failures: number; lastError?: string; lastFailureAt?: number };
  caliber: string;
}

/** /update 任务(与后端 services/updater.ts 的 UpdateJob 同形) */
export type UpdateStepKey = 'cli' | 'sdk' | 'merge' | 'models';
export type UpdateStepState = 'wait' | 'run' | 'ok' | 'err' | 'skip';
export interface UpdateStep {
  key: UpdateStepKey;
  state: UpdateStepState;
  from?: string;
  to?: string;
  note?: string;
  error?: string;
  url?: string;
  prNumber?: number;
}
export interface UpdateJob {
  id: number;
  state: 'running' | 'done' | 'failed';
  startedAt: number;
  finishedAt?: number;
  steps: UpdateStep[];
  newModels: string[];
  worktree?: string;
  restartNeeded: boolean;
}

// ---------- Claude 登录有效期(后端 /api/login-status) ----------

export interface LoginStatusReport {
  /** 读取时刻(ms) */
  at: number;
  /** null = 读不到 */
  loggedIn: boolean | null;
  expiresAt: number | null;
  method: string | null;
  /** 派发会话报认证失败的时刻;重新登录或有会话恢复正常后清空 */
  failedAt: number | null;
}

// ---------- 正在播放(后端 /api/now-playing*) ----------

export interface NowPlayingSong {
  title: string;
  artist: string | null;
  album: string | null;
  playing: boolean;
  /** 总时长(秒) */
  duration: number | null;
  /** 应答时刻的播放位置(秒)与速率(0 = 停住);页面据此自行推算,不必频繁来问 */
  position: { sec: number; rate: number } | null;
}

export interface NowPlayingReport {
  /** null = 没有可显示的(没在播 / 暂停太久 / 正在播放的不是网易云) */
  song: NowPlayingSong | null;
}

export interface LyricLine {
  /** 开始时间(秒);歌词没有时间轴时恒为 0 */
  t: number;
  text: string;
  trans: string | null;
  roma: string | null;
}

export interface LyricsReport {
  /** 这份歌词属于哪首;页面用它丢弃换歌后才到的旧应答 */
  title: string | null;
  artist: string | null;
  /** missing = 没装 ncm-cli 或没配 Key;auth = 网易云登录失效 */
  status: 'ok' | 'none' | 'missing' | 'auth' | 'error';
  /** 能否按时间滚动 */
  synced: boolean;
  /** 试听片段(不知道从哪里开始,故不滚动) */
  clip: boolean;
  lines: LyricLine[];
}

export type NcmLoginState = 'ok' | 'auth' | 'missing' | 'error';

/** 正在播放歌曲的红心;liked 为 null = 认不准是曲库里哪一条,不显示 */
export interface SongLikeReport {
  title: string | null;
  artist: string | null;
  liked: boolean | null;
}
