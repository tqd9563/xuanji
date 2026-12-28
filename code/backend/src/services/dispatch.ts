/**
 * 派发服务:Agent SDK query() 流式会话的持有者。
 * - streaming-input 模式:多轮输入经 AsyncQueue 推入
 * - canUseTool → 前端审批卡(允许一次 / 本次会话总是允许 / 拒绝)
 * - resume 前执行所有权检查(终端存活的 interactive 会话拒绝接管)
 * - blocked / 回合结束 → macOS 横幅(仅璇玑派发的会话)
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import {
  createSdkMcpServer,
  query,
  tool,
  type EffortLevel,
  type McpServerConfig,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { listAgents, sdkCliVersion } from '../adapters/agents-cli.js';
import type { AgentSession, InlineImage } from '../types.js';
import { notifyMac } from '../adapters/notify.js';
import type { SideQuestion, Storage } from '../storage/db.js';
import { buildSlashCatalog, rememberSlashCatalog, withUsage, type SlashCmdInfo } from './slash-commands.js';
import { normalizeModelCatalog, rememberModelCatalog } from './models.js';
import { SessionDelegation, delegateToolDescription, type DelegateDeps, type DelegationView } from './delegate/delegate.js';
import { SCENE_IDS } from './delegate/scenes.js';
import { reportUsageSnapshot } from './weekly-usage.js';
import { observeAssistantAuth } from './login-status.js';

// ---------- 委派(外部 agent) ----------

/** SDK 给进程内 MCP 工具起的全名:mcp__<server>__<tool> */
export const DELEGATE_TOOL = 'mcp__xuanji__delegate';

/**
 * 委派依赖(适配器、产物目录、超时),由 index.ts 启动时注入。
 * null = 功能关闭:不注入工具、不识别点名——测试与 XUANJI_DELEGATE=off 走这条路。
 */
let delegateDeps: DelegateDeps | null = null;
export function configureDelegation(deps: DelegateDeps | null) {
  delegateDeps = deps;
}
export function delegationDeps(): DelegateDeps | null {
  return delegateDeps;
}

/** 所有派发会话里进行中的委派一并中断(后端退出时调用,免得外部 agent 进程变孤儿) */
export function abortAllDelegations() {
  for (const s of sessions.values()) s.abortDelegation();
}

// ---------- 输入队列(streaming input) ----------

class AsyncQueue<T> implements AsyncIterable<T> {
  private items: T[] = [];
  private resolvers: ((r: IteratorResult<T>) => void)[] = [];
  private closed = false;

  push(item: T) {
    const r = this.resolvers.shift();
    if (r) r({ value: item, done: false });
    else this.items.push(item);
  }

  close() {
    this.closed = true;
    for (const r of this.resolvers.splice(0)) r({ value: undefined as never, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item !== undefined) return Promise.resolve({ value: item, done: false });
        if (this.closed) return Promise.resolve({ value: undefined as never, done: true });
        return new Promise((res) => this.resolvers.push(res));
      },
    };
  }
}

// ---------- 对外事件(→ 前端 ws) ----------

export type DispatchEvent =
  | { ev: 'init'; sessionId: string; model: string }
  /**
   * 本会话可用的斜杠命令目录(派发输入框的联想面板)。init 之后异步发一次,
   * 之后 CLI 每次 commands_changed 再整份重发 —— 语义是 REPLACE,不是增量。
   */
  | { ev: 'commands'; cmds: SlashCmdInfo[]; uses?: Record<string, number> }
  | { ev: 'status'; state: 'working' | 'awaiting-permission' | 'idle' | 'ended'; detail?: string }
  | { ev: 'delta'; text: string }
  /**
   * 思考流:仅在 thinking.display='summarized' 下才有明文(模型自写的英文摘要,非逐字原文)。
   * 明文为空时后端不发本事件,所以前端「收到 thinking-delta」即等价于「确有可展示的思考」。
   */
  | { ev: 'thinking-delta'; text: string }
  /** 当前思考块结束(含耗时),前端据此把 live 思考卡收起为一行 */
  | { ev: 'thinking-end'; durationMs: number }
  | { ev: 'assistant'; text: string }
  | { ev: 'tool'; id: string; name: string; input: string }
  | { ev: 'tool-result'; id: string; output: string; isError: boolean }
  | {
      ev: 'permission-request';
      requestId: string;
      toolName: string;
      title: string;
      input: string;
      hasSuggestions: boolean;
    }
  | { ev: 'permission-resolved'; requestId: string; decision: string }
  | { ev: 'question'; requestId: string; questions: QuestionSpec[] }
  | { ev: 'question-answered'; requestId: string; answers: Record<string, string> }
  | { ev: 'result'; costUsd: number; contextTokens: number; contextPct: number; durationMs: number }
  | { ev: 'rate-limit'; kind: string; utilization: number; resetsAt?: number; model?: string }
  | { ev: 'context'; pct: number }
  | { ev: 'user-echo'; text: string; images?: InlineImage[] }
  | { ev: 'forked'; from: string; to: string }
  | { ev: 'model-changed'; model: string }
  /**
   * 本会话实际生效的思考深度(REPLACE 语义);null = 当前模型不支持。
   * 只推给在线页面、不进回放缓冲:接回时由 ws 层补发当前值,回放旧值没有意义。
   */
  | { ev: 'effort'; effort: string | null }
  /** 用户中途切换了思考深度:带提示语义,进回放缓冲 */
  | { ev: 'effort-changed'; effort: string | null }
  | { ev: 'compact'; trigger: 'manual' | 'auto'; preTokens: number; postTokens?: number }
  /** 旁路提问(/btw):三段式,答案落面板与自有库,永不进主对话 items */
  /**
   * 委派视图(REPLACE 语义,按 d.id):开始、过程中(节流)、结束、被拒各发一次整份快照。
   * 前端用它渲染委派卡,取代那次 `mcp__xuanji__delegate` 工具调用的通用工具卡(按 d.toolUseId 对位)。
   */
  | { ev: 'delegate'; d: DelegationView }
  | { ev: 'btw-start'; requestId: string; question: string }
  | { ev: 'btw-result'; requestId: string; record: SideQuestion }
  | { ev: 'btw-error'; requestId: string; question: string; message: string }
  | { ev: 'error'; message: string };

/** 上下文窗口兜底值(200K)。真实值随模型而变(如 claude-opus-5[1m] 为 1M),
 *  由 result 消息的 modelUsage[model].contextWindow 覆盖,见 consume() 的 case 'result'。 */
const DEFAULT_CONTEXT_WINDOW = 200_000;

/** AskUserQuestion 的问题结构(agent 提问 ≠ 权限审批,渲染为提问卡) */
export interface QuestionSpec {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: { label: string; description?: string }[];
}

/** 派发会话创建参数(WS start / 定时任务 / 周报草稿共用) */
export interface DispatchOpts {
  cwd: string;
  permissionMode?: string;
  model?: string;
  /** 思考深度(SDK effort)。省略 = 用模型自身默认(通常 high) */
  effort?: EffortLevel;
  resume?: string;
  fork?: boolean;
  name?: string;
  /**
   * 进程内 MCP 服务(SDK MCP)的工厂。给工厂而不是实例:空闲退出后冷启动会重起子进程,
   * 每次 query() 都要一份新的服务实例(同一实例不能接两次传输)。目前只有定时任务的 notify_user 用。
   */
  mcpServers?: () => Record<string, McpServerConfig>;
  /** 免审批的工具名(追加给 SDK allowedTools) */
  allowedTools?: string[];
  /** 追加在 claude_code 预设系统提示之后的一段说明 */
  appendSystemPrompt?: string;
}

/** sdk.mjs 0.3.258 实装但 sdk.d.ts 未声明的方法:只描述我们用到的形状 */
interface SideQuestionCapable {
  askSideQuestion?: (
    question: string,
    opts?: { signal?: AbortSignal },
  ) => Promise<{ response: string; synthetic: boolean } | null>;
}

/** 同上,sdk.mjs 0.3.354 实装、sdk.d.ts 未声明:读会话当前真正生效的设置 */
interface SettingsReadable {
  getSettings?: () => Promise<{ applied?: { effort?: string | null } } | undefined>;
}

interface Pending {
  resolve: (r: PermissionResult) => void;
  toolName: string;
  /** 原始工具入参:allow 必须原样回传 updatedInput(SDK Zod 校验要求) */
  input: Record<string, unknown>;
  suggestions?: PermissionUpdate[];
}

export class DispatchSession {
  readonly id = randomUUID();
  sessionId: string | null = null;
  /**
   * 接回(attach)用的回放缓冲。三条规则让它不再把早期用户回显裁掉(2026-09-10 实测:一个 4 轮会话
   * 塞了 1849 条 delta,撞上 2000 上限后只剩最后一轮的 user-echo,⌘⇧O 目录只列 1 轮):
   * 1. 连续的 delta / thinking-delta 合并成一条(回放只要终态形状,不要逐 token 的流);
   * 2. 超限时裁到下一条 user-echo 为止,缓冲永远从一轮的开头起算;
   * 3. 记下缓冲起点时间 replayBefore,被裁掉的部分由前端从会话 jsonl 补齐。
   */
  readonly events: DispatchEvent[] = [];
  /** 与 events 平行:每条事件入缓冲的时刻 */
  private eventAt: number[] = [];
  /** 回放缓冲的起点:缓冲之前的对话要从 jsonl 补。未裁剪前 = 进程启动时间 */
  replayBefore: number;
  static REPLAY_CAP = 2000;
  private listeners = new Set<(e: DispatchEvent) => void>();
  private input = new AsyncQueue<SDKUserMessage>();
  private q: Query | null = null;
  private pending = new Map<string, Pending>();
  private storage: Storage;
  readonly cwd: string;
  private name: string;
  /** 续接来源会话:sessionId 尚未 init 时,attach 垫历史用它定位 jsonl */
  readonly resumeFrom: string | null;
  private fork: boolean;
  /** 本会话实际生效的思考深度(以 CLI 回读为准);null = 未知或当前模型不支持 */
  effort: string | null = null;
  /** 重起子进程要沿用的会话级参数(model / effort 随中途切换更新) */
  private queryOpts: Pick<DispatchOpts, 'model' | 'effort' | 'permissionMode' | 'mcpServers' | 'allowedTools' | 'appendSystemPrompt'>;
  /**
   * 空闲自动退出:子进程已结束,但会话对象、卡片、回放缓冲都保留。
   * 下一条 send 以 --resume 冷启动接上;期间看板照旧按「空闲/验收中」展示,不进「已完成」。
   */
  hibernated = false;
  /** 子进程代次:冷启动接回后,旧进程迟到的收尾事件不得覆盖新进程的状态 */
  private gen = 0;
  /** 最后一次输入或输出(任何事件)的时刻:空闲计时的起点 */
  lastEventAt = Date.now();
  readonly startedAt = Date.now();
  /** 最近一次 status 事件,供会话看板注入实时状态 */
  state: 'working' | 'awaiting-permission' | 'idle' | 'ended' = 'working';
  stateDetail: string | undefined;
  /** 最近一次产出时间(回合结束/错误):看板「待验收」标记的比较基准 */
  lastOutputAt: number | null = null;
  /** 最近活动摘要:运行中 = 正在执行的工具,空闲 = 最后一条回复的开头 */
  activity: string | undefined;
  /** SDK 子进程 stderr 尾部环形缓冲:进程异常退出时是唯一的真实报错来源 */
  private stderrTail: string[] = [];
  /** 本会话的斜杠命令目录;attach 时随回放一起交给前端,免得接回会话后面板空一轮 */
  commands: SlashCmdInfo[] = [];
  /** 命令使用频率(含璇玑内置命令),前端给自己那份写死的内置表贴次数用 */
  commandUses: Record<string, number> = {};
  /** init 报告的「UX 绑死在终端」命令名,commands_changed 重算时要沿用同一份 */
  private terminalOnlyCommands: string[] = [];
  /** 顶层轮次是否已收到 result:决定 background_tasks_changed 到达时要不要压制/恢复 idle */
  private turnEnded = false;
  /**
   * SDK 权威信号(system/background_tasks_changed,replace 语义)里存活的**用户级**后台任务
   * (Agent run_in_background 探索子代理、Ctrl+B 转后台的 Bash 等)。顶层轮次结束时若这里非空,
   * 说明还有后台工作在跑,不能把看板打成「空闲」掩盖掉——不靠猜测工具名/完成时机,直接读 SDK 的权威集合。
   *
   * 注意这里存的是过滤掉 `ambient` 之后的集合:CLI 自己起的杂务任务(skip_transcript 的内务任务、
   * Artifact 发布后自动挂上的 live-update watcher)也走同一条信号,但它们不是用户工作,
   * SDK 明确要求 host 不要把它们计进活动指示器(见 SDKBackgroundTasksChangedMessage.ambient)。
   * 不过滤的话,一个发布过 Artifact 的会话会因为那条常驻 watcher 永远停在「运行中」。
   */
  private backgroundTasks: { task_id: string; task_type: string; description: string }[] = [];
  /** 本会话实际的上下文窗口大小(token)。首个 result 到达前用兜底值,之后以 SDK 上报的为准 */
  private contextWindow = DEFAULT_CONTEXT_WINDOW;
  /** 当前未闭合思考块的 content_block 下标(null = 不在思考中) */
  private thinkingIndex: number | null = null;
  /** 当前思考块的起始时刻,用于给 thinking-end 计算耗时 */
  private thinkingStartAt: number | null = null;
  /** 委派给外部 agent 的授权与执行;null = 功能关闭 */
  private delegation: SessionDelegation | null = null;
  /** 已在 assistant 消息里出现、尚未被工具处理函数认领的委派工具调用 id(先进先出) */
  private delegateToolIds: string[] = [];

  constructor(storage: Storage, opts: DispatchOpts) {
    this.storage = storage;
    this.cwd = opts.cwd;
    this.replayBefore = this.startedAt;
    this.name = opts.name ?? '新会话';
    this.resumeFrom = opts.resume ?? null;
    this.fork = opts.fork ?? false;
    this.queryOpts = {
      model: opts.model,
      effort: opts.effort,
      permissionMode: opts.permissionMode,
      mcpServers: opts.mcpServers,
      allowedTools: opts.allowedTools,
      appendSystemPrompt: opts.appendSystemPrompt,
    };
    this.effort = opts.effort ?? null;
    if (delegateDeps) {
      this.delegation = new SessionDelegation(delegateDeps, {
        cwd: this.cwd,
        // 续接(非分叉)时 init 之前会话 id 就是 resumeFrom;分叉出的新会话不继承旧委派
        sessionId: () => this.sessionId ?? (this.fork ? null : this.resumeFrom),
        // 只改活动摘要、不发事件:一次委派上百次工具调用,逐条发事件会把回放缓冲挤爆
        onProgress: (line) => {
          this.activity = line;
          this.lastEventAt = Date.now();
        },
        onView: (d) => this.emit({ ev: 'delegate', d }),
      });
    }
    this.startQuery(opts.resume, this.fork);
  }

  /**
   * 起(或重起)SDK 子进程。构造时起一次;空闲自动退出后下一条消息再以 `--resume <sessionId>`
   * 冷启动一次——同一个 DispatchSession 对象、同一个 dispatchId,已连接的页面与回放缓冲都不受影响。
   */
  private startQuery(resume: string | undefined, fork: boolean) {
    const opts = { cwd: this.cwd, resume, fork, ...this.queryOpts };
    this.q = query({
      prompt: this.input,
      options: {
        cwd: opts.cwd,
        model: opts.model,
        // 思考深度:会话级设定,中途切换走 changeEffort()
        effort: opts.effort,
        permissionMode: (opts.permissionMode as never) ?? 'default',
        resume: opts.resume,
        // bg 后台代理会话归 daemon 所有,CLI 拒绝直接 --resume,只能分叉副本续接
        forkSession: opts.fork || undefined,
        includePartialMessages: true,
        /**
         * 思考过程展示开关。不传时 SDK 默认等价于 display:'omitted' —— thinking_delta 事件照发,
         * 但明文被服务端剥成空串只剩 signature 密文(实测:40 个最新会话 2158 个思考块,2119 个明文为空)。
         * 必须显式 summarized 才拿得到明文。adaptive = 由模型自行决定是否思考及思考多少,
         * 简单任务零思考、复杂任务可在一轮内产生多段思考(实测桥问题 4 段,与工具调用交替)。
         */
        thinking: { type: 'adaptive', display: 'summarized' },
        /**
         * 必须显式选 claude_code 预设。不传时 SDK 只发一句兜底提示(实测拦截控制协议报文:
         * `{"subtype":"initialize","systemPrompt":[""]}`,模型自报首句为
         * "You are a Claude agent, built on Anthropic's Claude Agent SDK."),Claude Code 那套行为规范
         * (工具使用纪律、代码风格、commit 约束、拒绝边界)全部缺席,派发会话行为与终端不一致。
         * 预设约 6.5K token(实测总输入 25.1K → 31.7K),走提示缓存,多轮下成本可忽略。
         */
        systemPrompt: { type: 'preset', preset: 'claude_code', ...(opts.appendSystemPrompt ? { append: opts.appendSystemPrompt } : {}) },
        // 免审批的注入工具(定时任务的 notify_user);不传时缺省,其它派发路径不受影响
        ...(opts.allowedTools?.length ? { allowedTools: opts.allowedTools } : {}),
        // 与终端一致的 user 级 skills / MCP / CLAUDE.md(含项目级)
        settingSources: ['user', 'project', 'local'],
        /**
         * XUANJI_DISPATCH:标记「璇玑派发」身份,配合项目 CLAUDE.md 的防自斩规则(派发会话禁止重启宿主后端)。
         *
         * CLAUDE_CODE_ARTIFACT:开启 Artifact 工具(把本地 html 发布成 claude.ai 托管页)。
         * CLI 对入口做了门控 —— 入口为 sdk-ts/sdk-py/sdk-cli(含 `claude -p`)或 mcp 时默认不注册该工具,
         * 只有交互式终端才有(/config 的 Artifacts 行);判定同时留了本变量作为逃生口。
         * 璇玑走 SDK query() 正属被门控的入口,不设此变量则派发会话拿不到 Artifact,与用户终端行为不一致。
         * 注意另外两个同名近似开关对此无效:`enableArtifact` 设置项管的是「功能可用之后」的开关,
         * CLAUDE_CODE_ARTIFACT_TOOLSET 管的是 comments/resolve 子工具集。
         */
        env: { ...process.env, XUANJI_DISPATCH: '1', CLAUDE_CODE_ARTIFACT: '1' },
        stderr: (data: string) => {
          for (const line of data.split('\n')) {
            const t = line.trim();
            if (!t) continue;
            this.stderrTail.push(t);
            if (this.stderrTail.length > 40) this.stderrTail.shift();
          }
        },
        /**
         * 委派工具(进程内 MCP):每次起子进程都新建一份,处理函数闭包住本会话。
         * 草稿与答复原文落在项目目录之外,加进可访问目录,Claude 读它们时不必逐次审批。
         */
        mcpServers:
          this.delegation || opts.mcpServers
            ? {
                // 调用方注入的进程内工具(定时任务的 notify_user,服务名 xuanji-notify)与委派工具并存,服务名不得相同
                ...(opts.mcpServers ? opts.mcpServers() : {}),
                ...(this.delegation ? { xuanji: this.delegateServer(this.delegation) } : {}),
              }
            : undefined,
        additionalDirectories: delegateDeps ? [delegateDeps.rootDir] : undefined,
        canUseTool: (toolName, input, { suggestions, title, toolUseID }) =>
          this.autoPermission(toolName, input, toolUseID) ?? this.onPermission(toolName, input, suggestions, title),
      },
    });
    void this.consume(this.q, ++this.gen);
  }

  private delegateServer(delegation: SessionDelegation) {
    const deps = delegateDeps!;
    const settings = deps.settings();
    const agents = [...deps.adapters.values()]
      .filter((a) => settings.agents[a.id]?.enabled !== false)
      .map((a) => ({ id: a.id, label: a.label }));
    return createSdkMcpServer({
      name: 'xuanji',
      version: '1.0.0',
      // 工具调用的硬上限取「设置里能选的最长超时(30 分钟)再多一分钟」:让委派自己先超时、带着已产出的部分体面返回。
      // 这个值在子进程起来时就定死,所以不能跟着设置现读。
      timeout: 31 * 60_000,
      /**
       * 必须常驻加载,不能躲在 tool search 后面(2026-12-17 生产事故):开了 tool search 时 MCP 工具默认延迟加载,
       * 模型只看得到一个名字,看不到说明里「@名字 = 用这个工具」的约定。用户点名 @gemini 后,模型把它当成
       * 终端会话名去 ListAgents、又当成命令去 Bash 跑 `which gemini`,最后回复「本机没装 gemini」,工具一次都没调。
       * 代价是说明常驻上下文(约 1K token,走提示缓存)。
       */
      alwaysLoad: true,
      tools: [
        tool(
          'delegate',
          delegateToolDescription(agents, settings.maxCalls),
          {
            agent: z.string().describe(`委派给谁:${agents.map((a) => a.id).join(' / ')}`),
            scene: z.enum(SCENE_IDS as [string, ...string[]]).describe('场景:check 审方案 / plan 独立出方案 / write 写文档 / ask 随便问'),
            brief: z.string().describe('任务简报:目标和为什么、不要动的、已排除的做法、怎样算做完;对方读不到的内容写在这里'),
            continue_from: z.string().optional().describe('跨轮续接:上一次委派的编号'),
            fresh: z.boolean().optional().describe('true = 不续接同一轮里刚才那次,开全新会话'),
          },
          async (args, extra) => {
            const x = extra as { signal?: AbortSignal; _meta?: Record<string, unknown> } | undefined;
            // 这次工具调用的 id:优先取 CLI 随请求带来的;没有就从「已出现、未认领」的队列里取。
            // assistant 消息与工具请求走同一条管道、先后到达,但两边的处理是异步的,等一拍再取。
            const meta = x?._meta?.['claudecode/toolUseId'];
            if (typeof meta !== 'string' && this.delegateToolIds.length === 0) await new Promise((r) => setImmediate(r));
            const toolUseId = typeof meta === 'string' ? meta : this.delegateToolIds.shift() ?? null;
            if (typeof meta === 'string') this.delegateToolIds = this.delegateToolIds.filter((i) => i !== meta);
            const out = await delegation.call(args, { signal: x?.signal, toolUseId });
            return { content: [{ type: 'text' as const, text: out.text }], isError: out.isError };
          },
        ),
      ],
    });
  }

  /**
   * 不需要用户点审批卡就能定夺的两种情况;其余返回 null 交给 onPermission。
   * 1. 委派工具:用户点了名就是授权,不再弹卡;没点名直接拒绝。(bypassPermissions 下本回调不触发,
   *    工具处理函数里还有同样的判定,两处行为一致。)
   * 2. 读委派产物目录里的文件:那是后端自己落的草稿和答复原文。
   */
  private autoPermission(toolName: string, input: Record<string, unknown>, toolUseId?: string): Promise<PermissionResult> | null {
    if (!this.delegation || !delegateDeps) return null;
    if (toolName === DELEGATE_TOOL) {
      if (this.delegation.authorized(input.agent)) return Promise.resolve({ behavior: 'allow', updatedInput: input });
      // 这条路上工具处理函数不会被调用:在这里记下「没发出去」,界面与回放才有卡片可对
      if (toolUseId) this.delegateToolIds = this.delegateToolIds.filter((i) => i !== toolUseId);
      const message = '未获授权:用户这一轮的消息里没有点名这个 agent。委派只能由用户发起,不要重试;如有必要,建议用户发一条带 @名字 的消息。';
      this.delegation.refuse(input, message, toolUseId);
      return Promise.resolve({ behavior: 'deny', message, interrupt: false });
    }
    if (toolName === 'Read' && typeof input.file_path === 'string') {
      const rel = path.relative(delegateDeps.rootDir, path.resolve(input.file_path));
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return Promise.resolve({ behavior: 'allow', updatedInput: input });
    }
    return null;
  }

  /** 中断进行中的委派(连带杀掉外部 agent 的进程组) */
  abortDelegation() {
    this.delegation?.abort();
  }

  // ---------- 事件流 ----------

  get displayName(): string {
    return this.name;
  }

  private emit(e: DispatchEvent) {
    this.lastEventAt = Date.now();
    if (e.ev === 'status') {
      this.state = e.state;
      this.stateDetail = e.detail;
    }
    if (e.ev === 'result' || e.ev === 'error') this.lastOutputAt = Date.now();
    if (e.ev === 'tool') this.activity = `${e.name}: ${e.input.replace(/\s+/g, ' ').slice(0, 90)}`;
    if (e.ev === 'assistant') this.activity = e.text.replace(/\s+/g, ' ').slice(0, 110);
    // 状态快照落库:后端重启后看板据此还原(空闲可续接/待验收/活动摘要都不丢)
    if (this.sessionId && (e.ev === 'status' || e.ev === 'result' || e.ev === 'error')) {
      this.storage.updateDispatchState(this.sessionId, this.state, this.lastOutputAt ?? undefined, this.activity);
    }
    this.buffer(e);
    for (const l of this.listeners) l(e);
  }

  private buffer(e: DispatchEvent) {
    const last = this.events[this.events.length - 1];
    if ((e.ev === 'delta' || e.ev === 'thinking-delta') && last?.ev === e.ev) {
      this.events[this.events.length - 1] = { ev: e.ev, text: last.text + e.text };
      return;
    }
    if (e.ev === 'delegate') {
      // 同一次委派只在缓冲里占一格:后来的快照原地替换先前那条,位置保持在它开始的地方。
      // 不这样做的话,一次上百次工具调用的委派会用进度快照把回放缓冲挤爆。
      for (let i = this.events.length - 1; i >= 0 && i >= this.events.length - 400; i--) {
        const x = this.events[i]!;
        if (x.ev === 'delegate' && x.d.id === e.d.id) {
          this.events[i] = e;
          return;
        }
      }
    }
    this.events.push(e);
    this.eventAt.push(Date.now());
    const cap = DispatchSession.REPLAY_CAP;
    if (this.events.length <= cap) return;
    // 裁到下一轮开头:从 (超出量) 位置起找第一条 user-echo;找不到(单轮就超限)退化为按量裁
    let cut = this.events.length - cap;
    const nextTurn = this.events.findIndex((x, i) => i >= cut && x.ev === 'user-echo');
    if (nextTurn !== -1) cut = nextTurn;
    this.events.splice(0, cut);
    this.eventAt.splice(0, cut);
    this.replayBefore = this.eventAt[0] ?? Date.now();
  }

  /**
   * 回放缓冲的快照:每条事件附上它**当初发生**的时刻(at)。
   * attach 回放走这里而不是裸 events —— 前端收到回放时用接收时刻当消息时间的话,
   * 接回/刷新后整个会话的时间戳会被抹成同一个「刚刚」(2026-09-17 实测:40 轮全是 17:44)。
   */
  replaySnapshot(): { e: DispatchEvent; at: number }[] {
    return this.events.map((e, i) => ({ e, at: this.eventAt[i] ?? this.startedAt }));
  }

  /** 回放缓冲里最后一条完整的 assistant 回复(飞书「续接」卡带回上一轮摘要用) */
  get lastAssistantText(): string | undefined {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i]!;
      if (e.ev === 'assistant' && e.text.trim()) return e.text;
    }
    return undefined;
  }

  subscribe(l: (e: DispatchEvent) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private async consume(q: Query, gen: number) {
    const stale = () => gen !== this.gen;
    try {
      for await (const msg of q) {
        if (stale()) return;
        switch (msg.type) {
          case 'system':
            if (msg.subtype === 'init') {
              this.sessionId = msg.session_id;
              this.storage.recordDispatch(msg.session_id, this.cwd, this.name);
              this.emit({ ev: 'init', sessionId: msg.session_id, model: (msg as { model?: string }).model ?? '' });
              if (this.fork && this.resumeFrom && msg.session_id !== this.resumeFrom) {
                this.emit({ ev: 'forked', from: this.resumeFrom, to: msg.session_id });
              }
              this.emit({ ev: 'status', state: 'working' });
              this.refreshChips();
              void this.refreshEffort();
              this.refreshCommands((msg as { terminal_slash_commands?: string[] }).terminal_slash_commands ?? []);
              this.refreshModels();
            } else if (msg.subtype === 'commands_changed') {
              // 会话中途技能变化(如 agent 走进带 .claude/skills 的子目录)。整份替换,不做合并。
              const base = buildSlashCatalog(
                (msg as { commands?: { name?: unknown }[] }).commands ?? [],
                this.terminalOnlyCommands,
              );
              this.publishCatalog(base);
            } else if (msg.subtype === 'background_tasks_changed') {
              // 存活后台任务的全量快照(REPLACE 语义):顶层轮次已结束时据此决定是否压制 idle。
              // ambient(CLI 内务任务 / Artifact live-update watcher)按 SDK 要求剔除,它们不是用户工作。
              this.backgroundTasks = (
                (msg as {
                  tasks?: { task_id: string; task_type: string; description: string; ambient?: boolean }[];
                }).tasks ?? []
              ).filter((t) => !t.ambient);
              this.applyBackgroundState();
            } else if (msg.subtype === 'status' && msg.status === 'compacting') {
              // /compact(用户手动输入,或 SDK 到阈值自动触发):压缩期间无 delta/assistant 事件,
              // 靠 status detail 让看板"working"态不显得像卡死
              this.emit({ ev: 'status', state: 'working', detail: '正在压缩上下文…' });
            } else if (msg.subtype === 'compact_boundary') {
              // 压缩成功才会有这条(见 compact_metadata.trigger);失败(如"消息数不足")走的是
              // 合成 assistant 文本回复(下面 case 'assistant' 已覆盖),这里不重复提示避免报两遍
              const meta = msg.compact_metadata;
              this.emit({
                ev: 'compact',
                trigger: meta.trigger,
                preTokens: meta.pre_tokens,
                postTokens: meta.post_tokens,
              });
            }
            break;
          case 'stream_event': {
            const ev = msg.event as {
              type?: string;
              index?: number;
              content_block?: { type?: string };
              delta?: { type?: string; text?: string; thinking?: string };
            };
            if (ev.type === 'content_block_start') {
              // index 在每条 assistant 消息内从 0 重新计数(实测 thinking@0 → tool_use@1 → thinking@0),
              // 故只记「当前未闭合的思考块」下标,不做跨消息的全局映射。
              // 非 thinking 块开始时清账:思考块若因中断没等到 stop,残留下标会让后续同号
              // 块的 stop 误判成思考结束。
              if (ev.content_block?.type === 'thinking') {
                this.thinkingIndex = ev.index ?? null;
                this.thinkingStartAt = Date.now();
              } else {
                this.thinkingIndex = null;
                this.thinkingStartAt = null;
              }
            } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text) {
              this.emit({ ev: 'delta', text: ev.delta.text });
            } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'thinking_delta' && ev.delta.thinking) {
              this.emit({ ev: 'thinking-delta', text: ev.delta.thinking });
            } else if (ev.type === 'content_block_stop' && this.thinkingIndex !== null && ev.index === this.thinkingIndex) {
              this.emit({ ev: 'thinking-end', durationMs: Date.now() - (this.thinkingStartAt ?? Date.now()) });
              this.thinkingIndex = null;
              this.thinkingStartAt = null;
            }
            break;
          }
          case 'assistant': {
            observeAssistantAuth(msg);
            const blocks = (msg.message?.content ?? []) as unknown as Array<Record<string, unknown>>;
            for (const b of blocks) {
              if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
                this.emit({ ev: 'assistant', text: b.text });
              } else if (b.type === 'tool_use' && b.name !== 'AskUserQuestion') {
                if (b.name === DELEGATE_TOOL) this.delegateToolIds.push(String(b.id));
                // AskUserQuestion 单独走 onPermission → 'question' 事件渲染成提问卡(见下),
                // 这里若照常 emit 通用 'tool' 事件,会在提问卡上方多出一张重复的原始 JSON 工具卡
                // (compact() 500 字符截断还会把 JSON 切成语法不完整的半截),观感像"坏了/context 丢了"。
                this.emit({
                  ev: 'tool',
                  id: String(b.id),
                  name: String(b.name),
                  input: compact(b.input),
                });
              }
            }
            break;
          }
          case 'user': {
            const content = (msg.message as { content?: unknown }).content;
            if (Array.isArray(content)) {
              for (const b of content as Array<Record<string, unknown>>) {
                if (b.type === 'tool_result') {
                  this.emit({
                    ev: 'tool-result',
                    id: String(b.tool_use_id),
                    output: stringifyResult(b.content),
                    isError: b.is_error === true,
                  });
                }
              }
            }
            break;
          }
          case 'result': {
            const usage = (msg as unknown as { usage?: Record<string, number> }).usage ?? {};
            // 窗口大小随模型而变(opus-5 = 200K,opus-5[1m] = 1M),不能写死:
            // 取本轮 modelUsage 里最大的 contextWindow(一轮内可能跨模型,如主模型 + 子代理小模型)
            const windows = Object.values(
              (msg as unknown as { modelUsage?: Record<string, { contextWindow?: number }> }).modelUsage ?? {},
            )
              .map((u) => u.contextWindow ?? 0)
              .filter((n) => n > 0);
            if (windows.length > 0) this.contextWindow = Math.max(...windows);
            const contextTokens =
              (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
            this.emit({
              ev: 'result',
              costUsd: (msg as { total_cost_usd?: number }).total_cost_usd ?? 0,
              contextTokens,
              contextPct: Math.min(100, Math.round((contextTokens / this.contextWindow) * 100)),
              durationMs: (msg as { duration_ms?: number }).duration_ms ?? 0,
            });
            this.turnEnded = true;
            this.delegation?.onTurnResult();
            this.applyBackgroundState();
            this.refreshChips();
            notifyMac(
              this.name,
              this.backgroundTasks.length > 0
                ? `回合完成,${this.backgroundTasks.length} 个后台任务仍在执行`
                : '回合完成,等待你的下一步指示',
              'dispatched',
              'turnEnd',
            );
            break;
          }
          case 'rate_limit_event': {
            const info = (msg as { rate_limit_info?: { rateLimitType?: string; utilization?: number; resetsAt?: number } })
              .rate_limit_info;
            if (info?.rateLimitType && typeof info.utilization === 'number') {
              this.emit({
                ev: 'rate-limit',
                kind: info.rateLimitType,
                utilization: Math.max(0, Math.min(100, info.utilization)),
                resetsAt: info.resetsAt,
              });
            }
            break;
          }
          default:
            break; // 其余 SDK 消息类型 M2 不消费
        }
      }
      if (stale()) return;
      // 空闲自动退出:进程是我们主动收的,会话仍可续接——落「空闲」而不是「已结束」,卡片留在原列
      this.emit({ ev: 'status', state: this.hibernated ? 'idle' : 'ended' });
    } catch (e) {
      if (stale()) return;
      if (this.hibernated) {
        this.emit({ ev: 'status', state: 'idle' });
        return;
      }
      let message = e instanceof Error ? e.message : String(e);
      // 子进程异常退出时 SDK 只给 exit code,把 stderr 尾部一并透出才可诊断
      const tail = this.stderrTail.slice(-6);
      if (tail.length && /exited with code/.test(message)) {
        message += `\n${tail.join('\n')}`;
      }
      this.emit({ ev: 'error', message });
      this.emit({ ev: 'status', state: 'ended' });
    }
  }

  /**
   * result 之后的真实状态:仍有存活后台任务(如 run_in_background 探索子代理)时不打纯 idle,
   * 保持看板「运行中」并把 activity 换成后台任务摘要;全部结束后(下一次 background_tasks_changed
   * 携带空集合)才真正转 idle。只在顶层轮次已结束时生效,避免打断本轮内正常的 working/审批流转。
   */
  private applyBackgroundState() {
    if (!this.turnEnded) return;
    if (this.backgroundTasks.length > 0) {
      const label = this.backgroundTasks
        .map((t) => t.description)
        .filter(Boolean)
        .slice(0, 2)
        .join('、');
      this.activity = label ? `后台任务:${label}` : `后台任务执行中(${this.backgroundTasks.length})`;
      this.emit({ ev: 'status', state: 'working' });
    } else {
      this.emit({ ev: 'status', state: 'idle' });
    }
  }

  /**
   * 两段式下发目录:先把目录本身发出去(面板立刻能用),使用频率算完再整份重发一次。
   * 频率统计要扫全机会话 jsonl,实测首次约 6s(443 次 /model 那台机器) —— 让面板等这 6s
   * 是不可接受的,而 commands 事件本就是 REPLACE 语义,重发一次天然成立。
   * 缓存命中时第二次几乎立刻到达,用户察觉不到两段。
   */
  private publishCatalog(base: SlashCmdInfo[]) {
    if (!base.length) return;
    rememberSlashCatalog(base);
    this.commands = base;
    this.emit({ ev: 'commands', cmds: base });
    void withUsage(this.storage, base)
      .then(({ cmds, uses }) => {
        // 期间可能已被更新的目录取代(commands_changed),别用旧的盖掉新的
        if (this.commands !== base) return;
        rememberSlashCatalog(cmds);
        this.commands = cmds;
        this.commandUses = uses;
        this.emit({ ev: 'commands', cmds, uses });
      })
      .catch(() => {});
  }

  /**
   * 拉取本会话可用的斜杠命令目录。init 只带名字数组,描述与参数提示要向 query 要,
   * 故走 supportedCommands()。异步进行,拿不到就只是面板少一组候选,不影响会话本身。
   */
  private refreshCommands(terminalOnly: string[]) {
    this.terminalOnlyCommands = terminalOnly;
    const q = this.q;
    // 方法不存在(旧 SDK)时直接跳过:这里是在消息泵的 for-await 里同步调用的,
    // 让 TypeError 抛出去会打断整条流、把会话打成 ended —— 面板少一组候选,
    // 绝不能换来会话本身挂掉。
    if (typeof q?.supportedCommands !== 'function') return;
    void q
      .supportedCommands()
      .then((raw) => this.publishCatalog(buildSlashCatalog(raw, this.terminalOnlyCommands)))
      .catch(() => {});
  }

  /**
   * 顺手刷新模型目录(services/models.ts):会话已经起了,supportedModels() 零成本,
   * 拿到就落库 —— CLI 在后端运行期间升级时,下一个会话就把新模型带进面板。
   * 同 refreshCommands:方法不存在(旧 SDK)直接跳过,绝不能让它打断消息泵。
   */
  private refreshModels() {
    const q = this.q;
    if (typeof q?.supportedModels !== 'function') return;
    void q
      .supportedModels()
      .then((raw) => rememberModelCatalog(this.storage, normalizeModelCatalog(raw), sdkCliVersion()))
      .catch(() => {});
  }

  /**
   * 主动拉取权威用量指示(回合开始/结束时):
   * - getContextUsage → 上下文占用(与终端 /context 同源)
   * - usage 控制请求 → claude.ai 官方 seven_day 利用率(0-100);five_hour 会话窗口已被 Claude 取消,不再下发
   * 被动 rate_limit_event 很少出现,不能作为唯一来源。
   */
  private refreshChips() {
    const q = this.q;
    if (!q) return;
    void q
      .getContextUsage()
      .then((cu) => {
        if (typeof cu.percentage === 'number') {
          this.emit({ ev: 'context', pct: Math.max(0, Math.min(100, Math.round(cu.percentage))) });
        }
      })
      .catch(() => {});
    void q
      .usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()
      .then((u) => {
        reportUsageSnapshot(u); // Weekly 用量曲线顺带采样(节流落库)
        const rl = u.rate_limits;
        if (!u.rate_limits_available || !rl) return;
        const w = rl.seven_day;
        if (w?.utilization != null) {
          this.emit({
            ev: 'rate-limit',
            kind: 'seven_day',
            utilization: Math.max(0, Math.min(100, w.utilization)),
            resetsAt: w.resets_at ? Date.parse(w.resets_at) : undefined,
          });
        }
        // 模型级周窗口:优先服务端 model_scoped[](自带 display_name,如 Fable),
        // 缺失时兜底老字段 seven_day_opus。kind 固定 model_weekly,不能以 seven_day 开头——
        // 前端按 startsWith('seven_day') 归并 all-models 条,撞上会互相覆盖。
        const scoped = rl.model_scoped?.find((m) => m.utilization != null);
        const mw = scoped ?? (rl.seven_day_opus?.utilization != null ? rl.seven_day_opus : null);
        if (mw?.utilization != null) {
          this.emit({
            ev: 'rate-limit',
            kind: 'model_weekly',
            utilization: Math.max(0, Math.min(100, mw.utilization)),
            resetsAt: mw.resets_at ? Date.parse(mw.resets_at) : undefined,
            model: scoped ? scoped.display_name : 'Opus',
          });
        }
      })
      .catch(() => {});
  }

  // ---------- 审批 ----------

  private onPermission(
    toolName: string,
    input: Record<string, unknown>,
    suggestions: PermissionUpdate[] | undefined,
    title: string | undefined,
  ): Promise<PermissionResult> {
    const requestId = randomUUID();
    // AskUserQuestion 也走 canUseTool,但它是提问不是权限——bypassPermissions 也不会(不应)吞掉它
    if (toolName === 'AskUserQuestion' && Array.isArray((input as { questions?: unknown }).questions)) {
      const questions = (input.questions as Array<Record<string, unknown>>).map((q) => ({
        question: String(q.question ?? ''),
        header: typeof q.header === 'string' ? q.header : undefined,
        multiSelect: q.multiSelect === true,
        options: Array.isArray(q.options)
          ? (q.options as Array<Record<string, unknown>>).map((o) => ({
              label: String(o.label ?? ''),
              description: typeof o.description === 'string' ? o.description : undefined,
            }))
          : [],
      }));
      this.emit({ ev: 'status', state: 'awaiting-permission', detail: '回答 Claude 的提问' });
      this.emit({ ev: 'question', requestId, questions });
      notifyMac(
        this.name,
        `Claude 有问题问你:${questions[0]?.question.slice(0, 40) ?? ''}`,
        'dispatched',
        'blocked',
      );
      return new Promise<PermissionResult>((resolve) => {
        this.pending.set(requestId, { resolve, toolName, input });
      });
    }
    this.emit({ ev: 'status', state: 'awaiting-permission', detail: toolName });
    this.emit({
      ev: 'permission-request',
      requestId,
      toolName,
      title: title ?? `${toolName}(${compact(input)})`,
      input: compact(input),
      hasSuggestions: !!suggestions?.length,
    });
    notifyMac(this.name, `等待审批:${toolName}`, 'dispatched', 'blocked');
    return new Promise<PermissionResult>((resolve) => {
      this.pending.set(requestId, { resolve, toolName, input, suggestions });
    });
  }

  /** 回答 agent 的提问:答案填进 updatedInput.answers(问题 → 答案文本) */
  resolveQuestion(requestId: string, answers: Record<string, string>) {
    const p = this.pending.get(requestId);
    if (!p) return;
    this.pending.delete(requestId);
    this.emit({ ev: 'question-answered', requestId, answers });
    this.emit({ ev: 'status', state: 'working' });
    p.resolve({ behavior: 'allow', updatedInput: { ...p.input, answers } });
  }

  resolvePermission(requestId: string, decision: 'allow' | 'always' | 'deny') {
    const p = this.pending.get(requestId);
    if (!p) return;
    this.pending.delete(requestId);
    this.emit({ ev: 'permission-resolved', requestId, decision });
    this.emit({ ev: 'status', state: 'working' });
    if (decision === 'deny') {
      p.resolve({ behavior: 'deny', message: '用户在璇玑界面拒绝了此操作', interrupt: false });
    } else if (decision === 'always' && p.suggestions?.length) {
      p.resolve({ behavior: 'allow', updatedInput: p.input, updatedPermissions: p.suggestions });
    } else {
      p.resolve({ behavior: 'allow', updatedInput: p.input });
    }
  }

  // ---------- 输入 / 控制 ----------

  /**
   * @param opts.auto 这条消息不是人发的(定时任务到点、周报草稿自动生成)。无人值守时不识别 `@agent` 点名——
   *   判定按「这条消息的来源」而不是「会话的出身」:定时任务跑出的会话被用户接手续聊后,用户发的消息照常能点名。
   */
  send(text: string, images?: InlineImage[], opts?: { auto?: boolean }) {
    if (this.hibernated) this.wake();
    this.delegation?.onUserMessage(text, opts?.auto === true);
    // SDK 会话不写 ~/.claude/history.jsonl:prompt 流水记自有库,仪表盘时间线/统计据此补全
    // 续接(非分叉)时首条消息发在 init 之前,sessionId 尚空,但会话 id 就是 resumeFrom——照实归属,
    // 否则「用户接着聊过这个会话」的判定(定时会话认领回看板)会漏掉只发了一条的续接
    this.storage.recordPrompt(this.cwd, text, this.sessionId ?? (this.fork ? null : this.resumeFrom) ?? undefined);
    this.turnEnded = false; // 新一轮开始:之前 result 后的后台任务压制状态作废,交回正常事件流
    // 图片跟着回显走:user-echo 是所有已连接客户端(含中途 attach 的)唯一的用户消息来源,
    // 发送端若自行本地渲染会与它重复,故图片同走这条链路。
    this.emit({ ev: 'user-echo', text, images });
    this.emit({ ev: 'status', state: 'working' });
    // 无图时保持纯字符串 content(与既有行为一致);有图转 content-block 数组,
    // 图片块排在文字前 —— 模型先看图再读诉求。
    this.input.push({
      type: 'user',
      message: {
        role: 'user',
        content: images?.length
          ? [
              ...images.map((im) => ({
                type: 'image' as const,
                source: { type: 'base64' as const, media_type: im.media_type, data: im.data },
              })),
              ...(text ? [{ type: 'text' as const, text }] : []),
            ]
          : text,
      },
      parent_tool_use_id: null,
    } as SDKUserMessage);
  }

  async interrupt() {
    this.delegation?.abort();
    await this.q?.interrupt().catch(() => {});
  }

  // ---------- 旁路提问(/btw) ----------

  /** 进行中的旁路提问(同一时刻最多一个,与 CLI 面板语义一致);AbortController 供取消 */
  private sideQuestion: { requestId: string; ac: AbortController } | null = null;

  get sideQuestionInFlight(): boolean {
    return this.sideQuestion !== null;
  }

  /**
   * 旁路提问:复用本会话的 SDK 句柄发一次 side_question 控制请求 —— CLI 的 /btw 面板走的就是这条协议
   * (`askSideQuestion` 在 sdk.mjs 0.3.258 里实装、sdk.d.ts 未声明,故本地补一个最小类型)。
   * 模型拿到主对话全部历史 + 问题,单次直答、不许用工具;答案**不写回主对话**、不占它的 context,
   * 主对话正在流式输出时也能并行问(CLI 内部就是这么做的)。答案落自有库,由 btw-result 带给前端。
   */
  async askSideQuestion(question: string): Promise<void> {
    const requestId = randomUUID();
    if (this.sideQuestion) {
      this.emit({ ev: 'btw-error', requestId, question, message: '上一条旁路提问还没答完,等它回来或先取消' });
      return;
    }
    if (!this.q || !this.sessionId) {
      this.emit({ ev: 'btw-error', requestId, question, message: '会话尚未就绪,发出第一条消息后再问' });
      return;
    }
    // 进程已空闲退出:静默冷启动(--resume,不推任何用户消息)再问。实测(SDK 0.3.280)resume 时历史即已载入、
    // 未收到消息的进程可直接应答 side_question,转录只多 mode/cost-state 两行元数据,主对话上下文零增长。
    // 问完不额外处理,照常由空闲巡检再收掉。
    if (this.hibernated) this.wake();
    const ac = new AbortController();
    this.sideQuestion = { requestId, ac };
    this.emit({ ev: 'btw-start', requestId, question });
    try {
      const q = this.q as unknown as SideQuestionCapable;
      if (typeof q.askSideQuestion !== 'function') {
        throw new Error('当前 Agent SDK 不支持旁路提问(需要 ≥ 0.3.258)');
      }
      const r = await q.askSideQuestion(question, { signal: ac.signal });
      if (r === null) {
        this.emit({ ev: 'btw-error', requestId, question, message: '已取消' });
        return;
      }
      const record = this.storage.recordSideQuestion({
        sessionId: this.sessionId,
        question,
        answer: r.response,
        synthetic: r.synthetic,
        route: 'direct',
      });
      this.emit({ ev: 'btw-result', requestId, record });
    } catch (e) {
      const message = ac.signal.aborted ? '已取消' : e instanceof Error ? e.message : String(e);
      this.emit({ ev: 'btw-error', requestId, question, message });
    } finally {
      this.sideQuestion = null;
    }
  }

  cancelSideQuestion() {
    this.sideQuestion?.ac.abort();
  }

  /** 中途切换模型(SDK setModel,下一回合生效) */
  async changeModel(model: string) {
    this.queryOpts.model = model;
    if (this.hibernated) return this.emit({ ev: 'model-changed', model }); // 下次冷启动时生效
    await this.q?.setModel(model);
    this.emit({ ev: 'model-changed', model });
    void this.refreshEffort(); // 新模型可能不支持思考深度,或被组织上限压低
  }

  /**
   * 中途切换思考深度。SDK 没有 setEffort,走 applyFlagSettings 的 effortLevel(0.3.354 实测:
   * 回合进行中切换时本轮剩余请求仍用旧档,下一条消息起生效;不影响提示缓存)。
   * 先让 CLI 接受再记进 queryOpts:被拒绝时冷启动不该带上没生效过的值。
   */
  async changeEffort(effort: EffortLevel) {
    if (this.hibernated) {
      this.queryOpts.effort = effort; // 下次冷启动时生效
      this.effort = effort;
      return this.emit({ ev: 'effort-changed', effort });
    }
    await this.q?.applyFlagSettings({ effortLevel: effort });
    this.queryOpts.effort = effort;
    const applied = await this.readEffort();
    this.effort = applied === undefined ? effort : applied;
    this.emit({ ev: 'effort-changed', effort: this.effort });
  }

  /** 向 CLI 回读实际生效的档位;undefined = 读不到(旧 SDK / 进程已退出) */
  private async readEffort(): Promise<string | null | undefined> {
    const q = this.q as (Query & SettingsReadable) | null;
    if (typeof q?.getSettings !== 'function') return undefined;
    try {
      return (await q.getSettings())?.applied?.effort;
    } catch {
      return undefined;
    }
  }

  /** 没有显式指定档位的会话(定时任务、飞书)也要让页面显示真实值,故每次 init / 换模型后回读一次 */
  private async refreshEffort() {
    const applied = await this.readEffort();
    if (applied === undefined || applied === this.effort) return;
    this.effort = applied;
    for (const l of this.listeners) l({ ev: 'effort', effort: applied });
  }

  async end() {
    this.delegation?.abort();
    this.input.close();
    await this.q?.interrupt().catch(() => {});
  }

  /**
   * 是否可以空闲退出:回合已结束(空闲)、没有审批/提问在等、没有旁路提问与后台任务,
   * 且距最后一次输入/输出超过 idleMs。running / blocked 一律不退。
   */
  canHibernate(now: number, idleMs: number): boolean {
    return (
      !this.hibernated &&
      !!this.sessionId &&
      this.state === 'idle' &&
      this.pending.size === 0 &&
      !this.sideQuestionInFlight &&
      this.backgroundTasks.length === 0 &&
      now - this.lastEventAt >= idleMs
    );
  }

  /** 空闲自动退出:走 end() 同一条优雅路径结束子进程,但保留会话对象(卡片/记录/回放都在) */
  async hibernate() {
    if (this.hibernated) return;
    this.hibernated = true;
    await this.end();
  }

  /**
   * 冷启动接回:新输入队列 + `--resume <sessionId>`(不分叉,沿用同一会话)。
   * 不碰 turnEnded:旁路提问接回时并没有开新一轮,要开的话由 send() 自己置位。
   */
  private wake() {
    this.hibernated = false;
    this.input = new AsyncQueue<SDKUserMessage>();
    this.startQuery(this.sessionId ?? this.resumeFrom ?? undefined, false);
  }
}

// ---------- 管理器 ----------

const sessions = new Map<string, DispatchSession>();

/**
 * 会话创建观察者:飞书中控需要看见**所有**派发会话(网页、定时任务、飞书自己发起的)
 * 才能在锁屏时推送,而事件订阅是逐会话的,故在创建处统一广播。观察者在会话发出第一条事件之前被调用。
 */
const createdObservers = new Set<(s: DispatchSession) => void>();
export function onDispatchCreated(fn: (s: DispatchSession) => void): () => void {
  createdObservers.add(fn);
  return () => createdObservers.delete(fn);
}

export function createDispatch(storage: Storage, opts: DispatchOpts): DispatchSession {
  const s = new DispatchSession(storage, opts);
  sessions.set(s.id, s);
  for (const fn of createdObservers) {
    try {
      fn(s);
    } catch (e) {
      console.error('[xuanji] dispatch observer failed:', e);
    }
  }
  return s;
}

export function getDispatch(id: string): DispatchSession | undefined {
  return sessions.get(id);
}

/** 按 Claude 会话 id 找本进程内存活的派发会话(含空闲退出、仍可冷启动接回的) */
export function findDispatchBySessionId(sessionId: string): DispatchSession | undefined {
  for (const s of sessions.values()) if (s.sessionId === sessionId) return s;
  return undefined;
}

/** 结束并移除进程内存活的派发会话(看板「关闭」);返回是否命中 */
export async function endDispatchBySessionId(sessionId: string): Promise<boolean> {
  for (const [id, s] of sessions) {
    if (s.sessionId === sessionId) {
      await s.end();
      sessions.delete(id);
      return true;
    }
  }
  return false;
}

/**
 * 空闲自动退出的巡检:超过 minutes 分钟无输入/输出的空闲派发会话结束子进程(保留卡片)。
 * minutes <= 0 = 关闭。返回本次退出的 sessionId。
 */
export async function sweepIdleDispatches(minutes: number, now = Date.now()): Promise<string[]> {
  if (!(minutes > 0)) return [];
  const out: string[] = [];
  for (const s of sessions.values()) {
    if (!s.canHibernate(now, minutes * 60_000)) continue;
    out.push(s.sessionId!);
    await s.hibernate();
  }
  return out;
}

export interface LiveDispatch {
  dispatchId: string;
  sessionId: string;
  cwd: string;
  name: string;
  state: DispatchSession['state'];
  detail?: string;
  startedAt: number;
  lastOutputAt?: number;
  /** 空闲自动退出:进程已结束、会话仍在,下条消息冷启动接上 */
  idleExited?: boolean;
}

/** 后端进程内存活的派发会话(已拿到 sessionId 的),供看板注入实时状态与 attach 入口 */
export function liveDispatches(): LiveDispatch[] {
  const out: LiveDispatch[] = [];
  for (const s of sessions.values()) {
    if (!s.sessionId) continue;
    out.push({
      dispatchId: s.id,
      sessionId: s.sessionId,
      cwd: s.cwd,
      name: s.displayName,
      state: s.state,
      // awaiting-permission 时 detail 是审批/提问文案(进 needs);其余状态给最近活动摘要(进卡片 detail)
      detail: s.state === 'awaiting-permission' ? s.stateDetail : s.activity,
      startedAt: s.startedAt,
      lastOutputAt: s.lastOutputAt ?? undefined,
      ...(s.hibernated ? { idleExited: true } : {}),
    });
  }
  return out;
}

/** 派发会话状态 → 看板四态 */
export function dispatchBoardState(state: DispatchSession['state']): 'running' | 'blocked' | 'idle' | 'done' {
  if (state === 'working') return 'running';
  if (state === 'awaiting-permission') return 'blocked';
  if (state === 'ended') return 'done';
  return 'idle';
}

/**
 * 所有权规则:
 * - 终端存活的 interactive 会话只读,拒绝接管
 * - bg 后台代理会话归 daemon 所有,CLI 拒绝直接 --resume → 以 fork 副本续接(原会话不受影响)
 * - 其余(web 派发/已退出终端)直接 resume
 */
export function resumePolicy(
  agents: AgentSession[],
  sessionId: string,
): { ok: true; fork: boolean } | { ok: false; reason: string } {
  const live = agents.find((s) => s.sessionId === sessionId);
  if (live?.readonly) {
    return { ok: false, reason: '终端存活的交互会话只读,不可接管(会话所有权规则)' };
  }
  return { ok: true, fork: live?.kind === 'background' };
}

export async function canResume(sessionId: string): Promise<{ ok: boolean; reason?: string; fork?: boolean }> {
  // 本进程存活的派发会话是我们自己的:agents CLI 会把它列为 interactive+活 pid,须在只读判定前放行
  for (const s of sessions.values()) {
    if (s.sessionId === sessionId) return { ok: true, fork: false };
  }
  const agents = await listAgents();
  return resumePolicy(agents.sessions, sessionId);
}

// ---------- 工具 ----------

function compact(input: unknown): string {
  if (input == null) return '';
  if (typeof input === 'string') return input.slice(0, 500);
  const j = input as Record<string, unknown>;
  for (const key of ['command', 'file_path', 'pattern', 'query', 'prompt', 'url', 'skill', 'description']) {
    if (typeof j[key] === 'string') return (j[key] as string).slice(0, 500);
  }
  try {
    return JSON.stringify(input).slice(0, 500);
  } catch {
    return String(input).slice(0, 500);
  }
}

function stringifyResult(content: unknown): string {
  if (typeof content === 'string') return content.slice(0, 4000);
  if (Array.isArray(content)) {
    return content
      .map((b) => ((b as { type?: string; text?: string }).type === 'text' ? (b as { text?: string }).text ?? '' : ''))
      .join('\n')
      .slice(0, 4000);
  }
  try {
    return JSON.stringify(content).slice(0, 4000);
  } catch {
    return '';
  }
}
