/**
 * 外部 agent 适配器的公共契约。
 *
 * 璇玑以 Claude 为主力,可把部分工作委派给别家的 agent CLI(首个是 Gemini)。每家 CLI 的命令行参数、
 * 只读机制、事件流格式、续聊方式都不一样,这些差异只允许存在于各自的 adapter 里(铁律 1),
 * 上层(services/delegate)只看到这里定义的稳定形状。
 */

/** 运行过程中的进度事件(归一化后):上层用它展示「对方正在做什么」 */
export type AgentEvent =
  | { kind: 'init'; sessionId: string; model: string }
  | { kind: 'tool'; name: string; detail: string }
  | { kind: 'tool-result'; ok: boolean }
  | { kind: 'text'; text: string };

/** 失败原因分类(与用户约定的四类) */
export type AgentFailure = 'auth' | 'timeout' | 'api' | 'empty';

export interface AgentRunOpts {
  cwd: string;
  prompt: string;
  /** 续接对方的既有会话(对方 CLI 自己的会话 id) */
  resume?: string;
  /** 省略 = 跟随对方 CLI 自身配置的默认模型 */
  model?: string;
  timeoutMs: number;
  signal?: AbortSignal;
  onEvent?: (e: AgentEvent) => void;
}

export interface AgentRunResult {
  status: 'ok' | 'failed' | 'aborted';
  failure?: AgentFailure;
  /** 失败时给人看的原因(含对方的原始报错) */
  message?: string;
  /** 对方的最终答复(最后一次工具调用之后的文字) */
  answer: string;
  /** 对方全程说过的全部文字(含中途的过程性文字),失败/超时时用来保住已产出的部分 */
  transcript: string;
  /** 对方 CLI 的会话 id,续接用 */
  sessionId: string | null;
  model: string | null;
  durationMs: number;
  toolCalls: number;
}

export interface ExternalAgentAdapter {
  /** 点名用的名字,小写(`@gemini`) */
  readonly id: string;
  readonly label: string;
  /** 可执行文件的绝对路径;null = 本机没装或找不到 */
  locate(): string | null;
  run(opts: AgentRunOpts): Promise<AgentRunResult>;
}

/** 杀整个进程组;失败时退回杀单进程。外部 agent CLI 会再起子进程,只杀父进程会留孤儿 */
export function killGroup(pid: number | undefined, signal: NodeJS.Signals = 'SIGTERM') {
  if (!pid || pid <= 0) return;
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      /* 已经没了 */
    }
  }
}
