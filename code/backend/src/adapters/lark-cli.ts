/**
 * LarkCliAdapter —— 飞书中控与飞书开放平台之间的唯一通道:全部经 `lark-cli` 子进程完成。
 *
 * 为什么不直接用飞书 SDK:凭证(app_secret)由 lark-cli 配置档保管(keychain / 本地配置),
 * 璇玑因此不读、不存任何飞书密钥;配置档默认 `xuanji`(XUANJI_LARK_PROFILE 可改)。
 *
 * 两类调用:
 * - 一次性:发卡片 / 改卡片 / 回复 / 查机器人信息,逐次 spawn(实测单次 1.1–1.6s);
 * - 常驻:`event consume <EventKey>` 长连接,stdout 一行一个事件(NDJSON),stderr 有 ready 标记与错误信封。
 *   一个飞书应用全局只允许一个接收方,第二个会被拒(另一个进程占着同一个机器人时的典型报错)。
 */
import { spawn, type ChildProcess } from 'node:child_process';

export const LARK_PROFILE = process.env.XUANJI_LARK_PROFILE ?? 'xuanji';
const BIN = process.env.XUANJI_LARK_CLI ?? 'lark-cli';
const CALL_TIMEOUT_MS = 20_000;

export interface LarkResult<T = unknown> {
  ok: boolean;
  data?: T;
  /** 失败时的一句话原因(取自 lark-cli 错误信封的 message,或进程级错误) */
  error?: string;
  /** 错误信封里的 type/subtype,供调用方分支(如 failed_precondition = 另一个接收方占着) */
  errorType?: string;
}

/** 解析 lark-cli 的 JSON 输出:成功 `{ok:true,data}`,失败 `{ok:false,error:{type,subtype,message}}` */
export function parseCliJson<T>(stdout: string): LarkResult<T> {
  const text = stdout.trim();
  if (!text) return { ok: false, error: 'lark-cli 无输出' };
  // 部分子命令在 JSON 之前会打印提示行,取第一个 { 起的整段
  const start = text.indexOf('{');
  if (start < 0) return { ok: false, error: text.slice(0, 200) };
  try {
    const j = JSON.parse(text.slice(start)) as {
      ok?: boolean;
      data?: T;
      code?: number;
      msg?: string;
      error?: { type?: string; subtype?: string; message?: string };
    };
    if (j.ok === false || j.error) {
      return {
        ok: false,
        error: j.error?.message ?? j.msg ?? '未知错误',
        errorType: [j.error?.type, j.error?.subtype].filter(Boolean).join('/') || undefined,
      };
    }
    // `api` 子命令透传开放平台原始响应:code 非 0 即失败
    if (typeof j.code === 'number' && j.code !== 0) return { ok: false, error: j.msg ?? `code ${j.code}` };
    return { ok: true, data: (j.data ?? j) as T };
  } catch {
    return { ok: false, error: text.slice(0, 200) };
  }
}

interface RawRun {
  /** 进程退出码;spawn 失败 / 超时为 null */
  code: number | null;
  out: string;
  err: string;
  /** 进程级错误(启动失败、超时) */
  fail?: string;
}

/**
 * 跑一次 lark-cli,原样交回 stdout / stderr / 退出码。profile 缺省为飞书中控那份(LARK_PROFILE);
 * 通知机器人各用各的配置档,经 profile 指定。stdin 用于传卡片 JSON 与 app_secret,避免它们出现在进程参数里。
 */
function larkRaw(args: string[], stdin?: string, opts: { cwd?: string; profile?: string | null } = {}): Promise<RawRun> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const finish = (r: RawRun) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    let child: ChildProcess;
    try {
      // profile = null:配置档管理类命令(profile list/add/remove)不带全局 --profile
      const pre = opts.profile === null ? [] : ['--profile', opts.profile ?? LARK_PROFILE];
      child = spawn(BIN, [...pre, ...args], { stdio: ['pipe', 'pipe', 'pipe'], cwd: opts.cwd });
    } catch (e) {
      return finish({ code: null, out, err, fail: e instanceof Error ? e.message : String(e) });
    }
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      finish({ code: null, out, err, fail: `lark-cli 超时(${CALL_TIMEOUT_MS / 1000}s)` });
    }, CALL_TIMEOUT_MS);
    child.stdout?.on('data', (b: Buffer) => (out += b.toString()));
    child.stderr?.on('data', (b: Buffer) => (err += b.toString()));
    child.on('error', (e) => finish({ code: null, out, err, fail: e.message }));
    child.on('close', (code) => finish({ code, out, err }));
    child.stdin?.end(stdin ?? '');
  });
}

/** 执行一次 lark-cli 调用;stdin 用于传大段 JSON(卡片内容),避免进程参数里出现长串 */
export async function larkCall<T = unknown>(
  args: string[],
  stdin?: string,
  opts: { cwd?: string; profile?: string } = {},
): Promise<LarkResult<T>> {
  const { out, err, fail } = await larkRaw(args, stdin, opts);
  if (fail) return { ok: false, error: fail };
  const r = parseCliJson<T>(out);
  if (!r.ok && r.error === 'lark-cli 无输出') {
    const env = parseCliJson<T>(err);
    return env.ok ? { ok: false, error: err.trim().slice(0, 200) } : env;
  }
  return r;
}

// ---------- 一次性调用 ----------

export interface SentMessage {
  message_id: string;
  chat_id?: string;
}

/** 发卡片到会话;卡片 JSON 经 stdin 传入 */
export function sendCard(chatId: string, card: object, idempotencyKey?: string) {
  const args = ['im', '+messages-send', '--as', 'bot', '--chat-id', chatId, '--msg-type', 'interactive', '--content', '-'];
  if (idempotencyKey) args.push('--idempotency-key', idempotencyKey.slice(0, 50));
  return larkCall<SentMessage>(args, JSON.stringify(card));
}

/** 收件人:有单聊 chat_id 用 chat_id,否则用该应用下的 open_id(由飞书自动开单聊) */
export interface LarkRecipient {
  chatId?: string;
  openId?: string;
}

/** 用指定配置档(通知机器人)发卡片给某个人 */
export function sendCardAs(profile: string, to: LarkRecipient, card: object) {
  const target = to.chatId ? ['--chat-id', to.chatId] : to.openId ? ['--user-id', to.openId] : null;
  if (!target) return Promise.resolve<LarkResult<SentMessage>>({ ok: false, error: '没有接收人' });
  return larkCall<SentMessage>(
    ['im', '+messages-send', '--as', 'bot', ...target, '--msg-type', 'interactive', '--content', '-'],
    JSON.stringify(card),
    { profile },
  );
}

/** 用指定配置档发一句 markdown(绑定成功回执) */
export function sendMarkdownAs(profile: string, chatId: string, markdown: string) {
  return larkCall<SentMessage>(['im', '+messages-send', '--as', 'bot', '--chat-id', chatId, '--markdown', '-'], markdown, { profile });
}

/** 发纯文本(用 markdown 富文本,支持加粗与代码) */
export function sendMarkdown(chatId: string, markdown: string) {
  return larkCall<SentMessage>(['im', '+messages-send', '--as', 'bot', '--chat-id', chatId, '--markdown', '-'], markdown);
}

/** 原地更新机器人发出的卡片(卡片需带 config.update_multi=true) */
export function patchCard(messageId: string, card: object) {
  return larkCall(
    ['api', 'PATCH', `/open-apis/im/v1/messages/${messageId}`, '--as', 'bot', '--data', '-'],
    JSON.stringify({ content: JSON.stringify(card) }),
  );
}

/**
 * 下载消息里的图片 / 文件到 dir/name。lark-cli 只允许写进工作目录、/tmp、~/files 之内,
 * 所以把子进程的 cwd 设成目标目录、--output 给相对文件名。
 * 需要机器人有 im:message:readonly(或 im:message / im:message.history:readonly)权限。
 */
export function downloadResource(messageId: string, key: string, type: 'image' | 'file', dir: string, name: string) {
  return larkCall(
    ['im', '+messages-resources-download', '--as', 'bot', '--message-id', messageId, '--file-key', key, '--type', type, '--output', name],
    undefined,
    { cwd: dir },
  );
}

export interface BotInfo {
  app_name: string;
  open_id: string;
  activate_status?: number;
  avatar_url?: string;
}

/** 机器人名称 / 头像。只能用该机器人自己的凭证读(用别的应用查会权限不足) */
export function botInfo(profile?: string) {
  return larkCall<BotInfo>(['api', 'GET', '/open-apis/bot/v3/info', '--as', 'bot'], undefined, { profile });
}

// ---------- 配置档(通知机器人) ----------

export interface CliProfile {
  name: string;
  appId: string;
  /** 已登录的用户名(有用户登录身份时才有) */
  user?: string;
}

/** `profile list` 输出是 JSON 数组(不是 {ok,data} 信封) */
export function parseProfileList(stdout: string): CliProfile[] {
  const text = stdout.trim();
  const start = text.indexOf('[');
  if (start < 0) return [];
  try {
    const arr = JSON.parse(text.slice(start)) as { name?: unknown; appId?: unknown; user?: unknown }[];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((p) => typeof p?.name === 'string' && typeof p?.appId === 'string')
      .map((p) => ({ name: p.name as string, appId: p.appId as string, ...(typeof p.user === 'string' && p.user ? { user: p.user } : {}) }));
  } catch {
    return [];
  }
}

export async function listProfiles(): Promise<CliProfile[]> {
  const r = await larkRaw(['profile', 'list'], undefined, { profile: null });
  return parseProfileList(r.out);
}

/** 纯文本输出的写命令(profile add / remove):退出码 0 即成功,失败取错误信封的 message */
function plainResult(r: RawRun): LarkResult {
  if (r.fail) return { ok: false, error: r.fail };
  if (r.code === 0) return { ok: true };
  const env = parseCliJson(r.out.trim() ? r.out : r.err);
  return { ok: false, error: env.error ?? (r.err || r.out).trim().slice(0, 200), errorType: env.errorType };
}

/**
 * 新建配置档。app_secret 只经 stdin 交给 lark-cli(由它存进 keychain),不进进程参数、不落璇玑任何地方。
 * 不带 --use:不切换用户当前生效的配置档。
 */
export async function addProfile(name: string, appId: string, appSecret: string): Promise<LarkResult> {
  return plainResult(await larkRaw(['profile', 'add', '--name', name, '--app-id', appId, '--app-secret-stdin'], appSecret, { profile: null }));
}

/** 删除配置档(连同其凭证)。只用于璇玑自己建的那些 */
export async function removeProfile(name: string): Promise<LarkResult> {
  return plainResult(await larkRaw(['profile', 'remove', name], undefined, { profile: null }));
}

/** `auth status --json` 里的用户登录身份 open_id(配置档登录过用户时才有) */
export function parseUserOpenId(stdout: string): string | null {
  const text = stdout.trim();
  const start = text.indexOf('{');
  if (start < 0) return null;
  try {
    const j = JSON.parse(text.slice(start)) as { identities?: { user?: { openId?: unknown } } };
    const id = j.identities?.user?.openId;
    return typeof id === 'string' && id.startsWith('ou_') ? id : null;
  } catch {
    return null;
  }
}

export async function userOpenId(profile: string): Promise<string | null> {
  const r = await larkRaw(['auth', 'status', '--json'], undefined, { profile });
  return parseUserOpenId(r.out);
}

// ---------- 限时消费(通知机器人绑定接收人) ----------

/**
 * 限时消费一个 EventKey(`--timeout`),到时或 stop() 即结束;用于通知机器人的 /bind 绑定码。
 * onEnd 的 error 为 lark-cli 错误信封里的原因(如另一个接收方占着、事件未在开发者后台开启)。
 */
export function consumeFor(
  profile: string,
  eventKey: string,
  timeoutSec: number,
  onEvent: (e: Record<string, unknown>) => void,
  onEnd: (error?: string) => void,
): Consumer {
  let errBuf = '';
  let outBuf = '';
  let child: ChildProcess | null = null;
  try {
    child = spawn(BIN, ['--profile', profile, 'event', 'consume', eventKey, '--as', 'bot', '--timeout', `${timeoutSec}s`], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (e) {
    queueMicrotask(() => onEnd(e instanceof Error ? e.message : String(e)));
    return { stop() {} };
  }
  child.stdout?.on('data', (b: Buffer) => {
    outBuf += b.toString();
    let i: number;
    while ((i = outBuf.indexOf('\n')) >= 0) {
      const line = outBuf.slice(0, i).trim();
      outBuf = outBuf.slice(i + 1);
      if (!line) continue;
      try {
        onEvent(JSON.parse(line) as Record<string, unknown>);
      } catch {
        /* 非 JSON 行忽略 */
      }
    }
  });
  child.stderr?.on('data', (b: Buffer) => (errBuf += b.toString()));
  child.on('error', (e) => (errBuf += `\n${e.message}`));
  child.on('close', () => {
    child = null;
    const env = parseCliJson(errBuf);
    onEnd(!env.ok && env.errorType ? env.error : undefined);
  });
  return {
    stop() {
      child?.stdin?.end();
      const c = child;
      setTimeout(() => c?.kill('SIGTERM'), 3_000).unref();
    },
  };
}

// ---------- 常驻长连接 ----------

export type ConsumerState =
  | { kind: 'connecting' }
  | { kind: 'ready' }
  /** 不可自动恢复的失败(如另一个接收方占着同一个应用):停止重连,等用户手动重试 */
  | { kind: 'fail'; error: string; fatal: boolean };

export interface Consumer {
  stop(): void;
}

/** 占用冲突的重试间隔 */
export const CONFLICT_RETRY_MS = 30_000;

/**
 * 是否为「已有别的接收方」类错误。实测两种措辞(lark-cli 1.0.99):
 * 跨机器 `another event bus is already connected to this app`;
 * 同机器 `another consumer (pid N) is already running for this subscription`。
 */
export const isConflictError = (msg: string) => /another (event bus|consumer)|already (connected|running)/i.test(msg);

/** stderr 的一行是否为 ready 标记 */
export const isReadyLine = (line: string) => line.startsWith('[event] ready event_key=');

/**
 * 常驻消费一个 EventKey。进程意外退出按指数退避重连(2s → 60s 封顶);
 * 致命错误(配置缺失、另一个接收方)不重连,交由 onState 上报。
 * stdin 保持打开:lark-cli 把 stdin EOF 当作优雅退出信号。
 */
export function consume(
  eventKey: string,
  onEvent: (e: Record<string, unknown>) => void,
  onState: (s: ConsumerState) => void,
): Consumer {
  let child: ChildProcess | null = null;
  let stopped = false;
  let backoff = 2_000;
  let retry: NodeJS.Timeout | null = null;

  const start = () => {
    if (stopped) return;
    onState({ kind: 'connecting' });
    let errBuf = '';
    let fatal: { error: string } | null = null;
    let outBuf = '';
    child = spawn(BIN, ['--profile', LARK_PROFILE, 'event', 'consume', eventKey, '--as', 'bot'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', (b: Buffer) => {
      outBuf += b.toString();
      let i: number;
      while ((i = outBuf.indexOf('\n')) >= 0) {
        const line = outBuf.slice(0, i).trim();
        outBuf = outBuf.slice(i + 1);
        if (!line) continue;
        try {
          onEvent(JSON.parse(line) as Record<string, unknown>);
        } catch {
          /* 非 JSON 行忽略 */
        }
      }
    });
    child.stderr?.on('data', (b: Buffer) => {
      errBuf += b.toString();
      for (const line of b.toString().split('\n')) {
        if (isReadyLine(line.trim())) {
          backoff = 2_000;
          onState({ kind: 'ready' });
        }
      }
      // 错误信封(多行 JSON):尽早识别致命错误
      const env = parseCliJson(errBuf);
      if (!env.ok && env.errorType) fatal = { error: env.error ?? '连接失败' };
    });
    child.on('error', (e) => {
      fatal = { error: `无法启动 lark-cli:${e.message}` };
    });
    child.on('close', () => {
      child = null;
      if (stopped) return;
      if (fatal) {
        onState({ kind: 'fail', error: fatal.error, fatal: true });
        // 被别的接收方占着(典型:验收环境与生产后端同时连着同一个机器人)是暂时的:
        // 照样报「连接失败」让用户看到原因,但每 30 秒自己再试,对方一退出就自动接上,不必手点重试。
        // 配置缺失这类真·致命错误不重试,免得空转。
        if (isConflictError(fatal.error)) retry = setTimeout(start, CONFLICT_RETRY_MS);
        return;
      }
      onState({ kind: 'fail', error: '长连接已断开,正在重连', fatal: false });
      retry = setTimeout(start, backoff);
      backoff = Math.min(backoff * 2, 60_000);
    });
  };
  start();
  return {
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      // 关 stdin = 优雅退出;不用 kill -9,否则服务端订阅可能残留
      child?.stdin?.end();
      const c = child;
      setTimeout(() => c?.kill('SIGTERM'), 3_000).unref();
    },
  };
}
