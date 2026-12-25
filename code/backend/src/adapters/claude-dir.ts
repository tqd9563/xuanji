/**
 * ClaudeDirAdapter —— 全仓唯一允许解析 ~/.claude 非公开格式的文件(架构铁律 1)。
 * 解析失败一律降级(跳过计数 / raw 透传),绝不 throw 到上层。全部只读。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import YAML from 'yaml';
import type { HistoryEntry, Memory, Replay, ReplayEvent, Skill, SkillPlugin } from '../types.js';

// ---------- 项目目录 ----------

/**
 * 解码 projects/ 目录名 → 真实路径。编码规则是「非字母数字一律 → '-'」('/' '_' '.' '-' 都变 '-'),
 * 无法纯文本反解。策略:优先从该目录最新 session jsonl 里嗅探 "cwd" 字段;
 * 没有 jsonl(会话被 Claude Code 按保留期清理、只剩 memory/)时沿文件系统逐级比对真实目录名;
 * 都失败才用朴素替换。曾只有朴素替换:~/baize_web 被还原成 /Users/x/baize/web,
 * 判为「目录已不存在」后整个项目从列表与 ⌘D 候选里消失。
 */
export async function decodeProjectDir(projectsRoot: string, dirName: string): Promise<string> {
  const dir = path.join(projectsRoot, dirName);
  try {
    const files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.jsonl'));
    // 取 mtime 最新的一个,嗅探前 50 行
    let newest: { file: string; mtime: number } | null = null;
    for (const f of files) {
      const st = await fsp.stat(path.join(dir, f)).catch(() => null);
      if (st && (!newest || st.mtimeMs > newest.mtime)) newest = { file: f, mtime: st.mtimeMs };
    }
    if (newest) {
      const cwd = await sniffCwd(path.join(dir, newest.file));
      if (cwd) return cwd;
    }
  } catch {
    /* fall through */
  }
  return (await probeFsPath(dirName)) ?? dirName.replace(/-/g, '/');
}

const encodeName = (name: string) => name.replace(/[^a-zA-Z0-9]/g, '-');

/** 从根目录逐级 readdir,找「编码后能接上剩余串」的子目录;同前缀兄弟(baize 与 baize_web)长名优先,走不通再回溯 */
async function probeFsPath(dirName: string): Promise<string | null> {
  const walk = async (dir: string, rest: string): Promise<string | null> => {
    if (!rest) return dir;
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    const hits = entries
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => ({ name: e.name, enc: '-' + encodeName(e.name) }))
      .filter(({ enc }) => rest === enc || rest.startsWith(enc + '-'))
      .sort((a, b) => b.enc.length - a.enc.length);
    for (const { name, enc } of hits) {
      const found = await walk(path.join(dir, name), rest.slice(enc.length));
      if (found) return found;
    }
    return null;
  };
  return dirName.startsWith('-') ? walk('/', dirName) : null;
}

async function sniffCwd(jsonlPath: string): Promise<string | null> {
  const stream = fs.createReadStream(jsonlPath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let n = 0;
  try {
    for await (const line of rl) {
      if (++n > 50) break;
      const m = line.match(/"cwd"\s*:\s*"([^"]+)"/);
      if (m?.[1]?.startsWith('/')) return m[1];
    }
  } catch {
    /* ignore */
  } finally {
    rl.close();
    stream.destroy();
  }
  return null;
}

export interface RawProjectDir {
  encodedDir: string;
  path: string;
  sessionCount: number;
  memoryCount: number;
  exists: boolean;
}

export async function scanProjectDirs(claudeDir: string): Promise<RawProjectDir[]> {
  const root = path.join(claudeDir, 'projects');
  let dirs: string[] = [];
  try {
    dirs = (await fsp.readdir(root, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
  const out: RawProjectDir[] = [];
  for (const encodedDir of dirs) {
    const full = path.join(root, encodedDir);
    const realPath = await decodeProjectDir(root, encodedDir);
    const files = await fsp.readdir(full).catch(() => [] as string[]);
    const sessionCount = files.filter((f) => f.endsWith('.jsonl')).length;
    const memoryFiles = await fsp
      .readdir(path.join(full, 'memory'))
      .catch(() => [] as string[]);
    const memoryCount = memoryFiles.filter((f) => f.endsWith('.md') && f !== 'MEMORY.md').length;
    out.push({
      encodedDir,
      path: realPath,
      sessionCount,
      memoryCount,
      exists: fs.existsSync(realPath),
    });
  }
  return out;
}

// ---------- history.jsonl ----------

export async function readHistory(claudeDir: string, opts?: { sinceMs?: number }): Promise<HistoryEntry[]> {
  const file = path.join(claudeDir, 'history.jsonl');
  if (!fs.existsSync(file)) return [];
  const out: HistoryEntry[] = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(file, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line);
      if (typeof j.display !== 'string' || typeof j.timestamp !== 'number') continue;
      if (opts?.sinceMs && j.timestamp < opts.sinceMs) continue;
      out.push({
        display: j.display,
        timestamp: j.timestamp,
        project: typeof j.project === 'string' ? j.project : '',
        sessionId: typeof j.sessionId === 'string' ? j.sessionId : '',
      });
    } catch {
      /* 坏行跳过 */
    }
  }
  return out;
}

// ---------- session jsonl 回放 ----------

/** 按 sessionId 在 projects/ 下定位 jsonl 文件 */
export async function findSessionFile(claudeDir: string, sessionId: string): Promise<string | null> {
  const root = path.join(claudeDir, 'projects');
  const dirs = await fsp.readdir(root).catch(() => [] as string[]);
  for (const d of dirs) {
    const p = path.join(root, d, `${sessionId}.jsonl`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * 批量定位 sessionId → jsonl 文件:一次扫完 projects/ 目录树,
 * 避免逐个 findSessionFile 的 O(会话数 × 目录数) readdir。
 */
export async function mapSessionFiles(claudeDir: string, sessionIds: Iterable<string>): Promise<Map<string, string>> {
  const want = new Set(sessionIds);
  const out = new Map<string, string>();
  if (!want.size) return out;
  const root = path.join(claudeDir, 'projects');
  const dirs = await fsp.readdir(root).catch(() => [] as string[]);
  for (const d of dirs) {
    if (out.size >= want.size) break;
    const files = await fsp.readdir(path.join(root, d)).catch(() => [] as string[]);
    for (const f of files) {
      if (!f.endsWith('.jsonl')) continue;
      const id = f.slice(0, -'.jsonl'.length);
      if (want.has(id) && !out.has(id)) out.set(id, path.join(root, d, f));
    }
  }
  return out;
}

export async function parseReplay(jsonlPath: string, sessionId: string): Promise<Replay> {
  const events: ReplayEvent[] = [];
  let skippedLines = 0;
  let title: string | undefined;
  let effort: string | undefined;
  let lastModel: string | undefined;
  /** tool_use id → 事件索引,用于回填 tool_result */
  const toolIndex = new Map<string, number>();
  /** 最近一条 compact_boundary 事件索引,用于回填随后的 isCompactSummary 摘要 */
  let pendingCompactIdx = -1;
  /** PR/MR url → 事件索引,同一个 PR 的重复事件合并到首次出现的那张卡上 */
  const prIndex = new Map<string, number>();

  const rl = readline.createInterface({
    input: fs.createReadStream(jsonlPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let j: any;
    try {
      j = JSON.parse(line);
    } catch {
      skippedLines++;
      continue;
    }
    switch (j.type) {
      case 'custom-title':
        if (typeof j.customTitle === 'string') title = j.customTitle;
        break;
      case 'ai-title':
        // 自动命名事件:仅在无人工命名时采用
        if (!title && typeof j.aiTitle === 'string') title = j.aiTitle;
        break;
      case 'agent-name':
        if (typeof j.agentName === 'string') title = j.agentName;
        break;
      case 'user': {
        const c = j.message?.content;
        // compact 摘要伪 user 消息:回填到 compact 卡片,不作为普通消息展示
        if (j.isCompactSummary === true) {
          const summary = typeof c === 'string' ? c : stringifyToolResult(c);
          const pending = events[pendingCompactIdx];
          if (pending?.kind === 'compact' && !pending.summary) {
            pending.summary = summary;
          } else {
            events.push({ kind: 'compact', summary, ts: j.timestamp });
          }
          break;
        }
        // isMeta 的 user 文本是 Claude Code 自己注入的(斜杠命令注意事项、技能基目录、图片占位符),
        // 不是人打的一轮:60 个最新会话 92 条实测全是这几类,零条真提问。不进回放,轮次目录才不多算
        const meta = j.isMeta === true;
        if (typeof c === 'string') {
          if (!meta) events.push({ kind: 'user', text: c, ts: j.timestamp });
        } else if (Array.isArray(c)) {
          for (const block of c) {
            if (block?.type === 'text' && typeof block.text === 'string') {
              if (!meta) events.push({ kind: 'user', text: block.text, ts: j.timestamp });
            } else if (block?.type === 'tool_result') {
              const idx = toolIndex.get(block.tool_use_id);
              if (idx !== undefined) {
                const ev = events[idx];
                if (ev?.kind === 'tool') {
                  ev.output = stringifyToolResult(block.content);
                  ev.isError = block.is_error === true;
                }
              }
            }
          }
        }
        break;
      }
      case 'assistant': {
        const blocks = j.message?.content;
        const model = j.message?.model;
        // 每条 assistant 记录都带本次请求实际用的思考深度(2026-11 起转录全覆盖),续接据此沿用原档。
        // 子代理有自己的档位、<synthetic> 是 CLI 本地合成的回复,都不代表主对话
        if (j.isSidechain !== true && model !== '<synthetic>') {
          if (typeof j.effort === 'string') effort = j.effort;
          if (typeof model === 'string' && model) lastModel = model;
        }
        if (!Array.isArray(blocks)) break;
        for (const block of blocks) {
          if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
            events.push({ kind: 'assistant', text: block.text, model, ts: j.timestamp });
          } else if (block?.type === 'tool_use') {
            events.push({
              kind: 'tool',
              id: typeof block.id === 'string' ? block.id : undefined,
              name: String(block.name ?? 'unknown'),
              input: compactInput(block.input),
            });
            toolIndex.set(block.id, events.length - 1);
          }
          // thinking 块不进回放(签名密文无展示价值)
        }
        break;
      }
      // 已知的元事件:不进回放流
      case 'mode':
      case 'permission-mode':
      case 'file-history-snapshot':
      case 'system':
        // 压缩边界:出「上下文已压缩」卡片,摘要由随后的 isCompactSummary 记录回填
        if (j.subtype === 'compact_boundary') {
          const m = j.compactMetadata ?? {};
          events.push({
            kind: 'compact',
            trigger: typeof m.trigger === 'string' ? m.trigger : undefined,
            preTokens: typeof m.preTokens === 'number' ? m.preTokens : undefined,
            durationMs: typeof m.durationMs === 'number' ? m.durationMs : undefined,
            ts: j.timestamp,
          });
          pendingCompactIdx = events.length - 1;
        }
        break;
      case 'pr-link': {
        // 同一个 PR 每次 push / 合并都会重写一条,全部并到首次出现的那张卡上,
        // 只累加次数与最近时间 —— 一个会话反复 push 会写十几条,逐条出卡即刷屏
        const url = typeof j.prUrl === 'string' ? j.prUrl : undefined;
        if (!url) break;
        const seen = prIndex.get(url);
        if (seen !== undefined) {
          const prev = events[seen];
          if (prev?.kind === 'pr') {
            prev.updates += 1;
            prev.lastTs = j.timestamp;
          }
          break;
        }
        events.push({
          kind: 'pr',
          url,
          platform: prPlatform(url),
          number: typeof j.prNumber === 'number' ? j.prNumber : undefined,
          repo: typeof j.prRepository === 'string' ? j.prRepository : undefined,
          updates: 0,
          ts: j.timestamp,
          lastTs: j.timestamp,
        });
        prIndex.set(url, events.length - 1);
        break;
      }
      case 'attachment':
      case 'last-prompt':
      case 'queue-operation':
      case 'cost-state': // CLI 成本记账快照
      case 'atis-latch': // CLI 内部状态,无对话内容
      // CLI 2.1.32x 起的请求日志与账号元数据:对话内容已在 user/assistant 行里,这些只是重复的请求快照
      // (近 40 个转录里 39 个带 api-request*,单个会话动辄上百行),不跳过回放就被原始 JSON 刷屏
      case 'api-request':
      case 'api-request-blob':
      case 'api-request-shape':
      case 'session-owner':
      case 'tools-used':
        break;
      default:
        // 未知事件类型 → 降级原样透传(adapter 兜底,T1 风险缓解)
        events.push({ kind: 'raw', type: String(j.type ?? 'unknown'), json: line.slice(0, 2000) });
    }
  }
  return { sessionId, events, skippedLines, title, effort, model: lastModel };
}

/** 由 PR/MR 链接的 host 判定平台;自建 GitLab 域名各异,按 host 含 gitlab 认 */
function prPlatform(url: string): 'gitlab' | 'github' | 'other' {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'other';
  }
  if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
  if (host.includes('gitlab')) return 'gitlab';
  return 'other';
}

function compactInput(input: unknown): string {
  if (input == null) return '';
  if (typeof input === 'string') return input.slice(0, 500);
  try {
    const j = input as Record<string, unknown>;
    // 常见工具的主参数优先展示
    for (const key of ['command', 'file_path', 'pattern', 'query', 'prompt', 'url', 'skill', 'description']) {
      if (typeof j[key] === 'string') return (j[key] as string).slice(0, 500);
    }
    return JSON.stringify(input).slice(0, 500);
  } catch {
    return String(input).slice(0, 500);
  }
}

function stringifyToolResult(content: unknown): string {
  if (typeof content === 'string') return content.slice(0, 4000);
  if (Array.isArray(content)) {
    return content
      .map((b) => (b?.type === 'text' && typeof b.text === 'string' ? b.text : ''))
      .join('\n')
      .slice(0, 4000);
  }
  try {
    return JSON.stringify(content).slice(0, 4000);
  } catch {
    return '';
  }
}

// ---------- session jsonl 用量(usage) ----------

export interface RawUsageRecord {
  model: string;
  input: number;
  cacheCreation: number;
  cacheRead: number;
  output: number;
  /** 记录自身时间戳(ms);转录里缺失或无法解析时为 undefined */
  ts?: number;
}

/**
 * 流式抽取一个 session jsonl 的 assistant usage 记录。
 * 同一条 API 回复的 usage 会随流事件重复出现,按 message.id 去重取最后一次。
 */
/**
 * 抽取会话用量记录。sinceMs/untilMs 传入时只计入记录自身 timestamp 落在窗口内的记录
 *（成本必须按记录时间过滤,不能只按文件 mtime——否则窗口内动过的老会话会把整段历史算进来)。
 */
export async function extractUsage(jsonlPath: string, sinceMs?: number, untilMs?: number): Promise<RawUsageRecord[]> {
  const byMsgId = new Map<string, RawUsageRecord>();
  let anon = 0;
  const rl = readline.createInterface({
    input: fs.createReadStream(jsonlPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.includes('"usage"')) continue;
    try {
      const j = JSON.parse(line);
      if (j.type !== 'assistant') continue;
      const u = j.message?.usage;
      if (!u || typeof u.output_tokens !== 'number') continue;
      const ts = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
      if (sinceMs !== undefined || untilMs !== undefined) {
        if (!Number.isFinite(ts)) continue; // 开了时间过滤但无时间戳:不计入
        if (sinceMs !== undefined && ts < sinceMs) continue;
        if (untilMs !== undefined && ts > untilMs) continue;
      }
      const id = typeof j.message?.id === 'string' ? j.message.id : `anon-${anon++}`;
      byMsgId.set(id, {
        model: String(j.message?.model ?? 'unknown'),
        input: u.input_tokens ?? 0,
        cacheCreation: u.cache_creation_input_tokens ?? 0,
        cacheRead: u.cache_read_input_tokens ?? 0,
        output: u.output_tokens ?? 0,
        ts: Number.isFinite(ts) ? ts : undefined,
      });
    } catch {
      /* skip */
    }
  }
  return [...byMsgId.values()];
}

/**
 * 会话默认名:注册表都查不到名字时,从转录提取一个可读标题。
 * 优先 custom-title/ai-title/agent-name 事件,其次首条 user 文本;扫描上限 120 行(标题都在开头附近)。
 */
export async function extractSessionTitle(jsonlPath: string): Promise<string | undefined> {
  const rl = readline.createInterface({
    input: fs.createReadStream(jsonlPath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  let firstUser: string | undefined;
  let scanned = 0;
  try {
    for await (const line of rl) {
      if (++scanned > 120) break;
      if (!line.trim()) continue;
      let j: Record<string, unknown>;
      try {
        j = JSON.parse(line);
      } catch {
        continue;
      }
      const type = j.type;
      if (type === 'custom-title' || type === 'ai-title' || type === 'agent-name') {
        const t = typeof j.title === 'string' ? j.title : typeof j.name === 'string' ? j.name : undefined;
        if (t?.trim()) return t.trim().slice(0, 60);
      }
      if (!firstUser && type === 'user') {
        const content = (j.message as { content?: unknown } | undefined)?.content;
        const text = typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? (content.find((b) => (b as { type?: string }).type === 'text') as { text?: string } | undefined)?.text
            : undefined;
        const t = text?.trim();
        // 跳过系统注入的伪首条:compaction 续接摘要、caveat 前缀、命令输出、工具结果 XML
        if (t && !t.startsWith('<') && !/^(This session is being continued|Caveat:|\[Request interrupted)/.test(t)) {
          firstUser = t.replace(/\s+/g, ' ').slice(0, 40);
        }
      }
    }
  } finally {
    rl.close();
  }
  return firstUser;
}

// ---------- 技能触发记录 ----------

/** 一次技能触发:技能名 + 本地日期(YYYY-MM-DD) + 触发时刻(ms) */
export interface SkillInvocation {
  skill: string;
  day: string;
  at: number;
}

/** 本地时区日期键。计数按本地日切分,与用户看到的「今天」一致(与用量口径同源) */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 抽取一个 session jsonl 里的全部技能触发(assistant 事件中 name=Skill 的 tool_use)。
 * 整文件读入后先做子串预筛:含标记的文件只占少数(实测 1965 个文件里仅 382 个),
 * 不含标记的直接跳过逐行解析,是全量扫描能压到秒级的关键。
 */
export async function extractSkillInvocations(jsonlPath: string): Promise<SkillInvocation[]> {
  const raw = await fsp.readFile(jsonlPath, 'utf8').catch(() => '');
  if (!raw.includes('"name":"Skill"')) return [];
  const out: SkillInvocation[] = [];
  for (const line of raw.split('\n')) {
    if (!line.includes('"name":"Skill"')) continue;
    try {
      const j = JSON.parse(line);
      if (j.type !== 'assistant') continue;
      const ts = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
      if (!Number.isFinite(ts)) continue; // 无时间戳无法归入窗口,不计入
      const blocks = j.message?.content;
      if (!Array.isArray(blocks)) continue;
      for (const b of blocks) {
        if (b?.type !== 'tool_use' || b.name !== 'Skill') continue;
        const skill = b.input?.skill;
        if (typeof skill !== 'string' || !skill) continue;
        out.push({ skill, day: localDay(ts), at: ts });
      }
    } catch {
      /* skip */
    }
  }
  return out;
}

/**
 * 会话记录里的斜杠命令调用。CLI 每展开一条斜杠命令,就在转录里落一条 user 消息,
 * 正文是 `<command-name>/xxx</command-name>` 信封(实测 2.1.273;`/caveman lite`
 * 另带 `<command-args>lite</command-args>`)。这是「用户真的用过哪条命令」的唯一可靠证据 ——
 * 比数模型侧的 Skill 工具调用准:斜杠命令里有一半(/model /compact /clear)压根不经过模型。
 *
 * 只取命令名,不取参数:联想面板排序只关心「这条命令用了多少次」。
 */
export async function extractCommandInvocations(jsonlPath: string): Promise<{ name: string; at: number }[]> {
  const raw = await fsp.readFile(jsonlPath, 'utf8').catch(() => '');
  if (!raw.includes('<command-name>')) return [];
  const out: { name: string; at: number }[] = [];
  for (const line of raw.split('\n')) {
    if (!line.includes('<command-name>')) continue;
    try {
      const j = JSON.parse(line);
      const ts = typeof j.timestamp === 'string' ? Date.parse(j.timestamp) : NaN;
      if (!Number.isFinite(ts)) continue; // 无时间戳无法算新近度,不计入
      const c = j.message?.content;
      const text = typeof c === 'string' ? c : Array.isArray(c) ? JSON.stringify(c) : '';
      // 信封在转录里出现两次(命令回显 + 展开后的正文),同一行只取第一个,免得一次调用记成两次
      const m = /<command-name>\/([A-Za-z0-9:_-]+)<\/command-name>/.exec(text);
      if (m) out.push({ name: m[1]!, at: ts });
    } catch {
      /* skip */
    }
  }
  return out;
}

// ---------- 技能 ----------

export async function scanSkills(claudeDir: string): Promise<Skill[]> {
  const out: Skill[] = [];
  /** root 下每个含 SKILL.md 的子目录(跟随 symlink)算一个技能;root 自身含 SKILL.md 也算 */
  const scanDir = async (root: string, onSkill: (file: string) => Promise<void>) => {
    if (fs.existsSync(path.join(root, 'SKILL.md'))) return onSkill(path.join(root, 'SKILL.md'));
    const entries = await fsp.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const dir = path.join(root, e.name);
      // 技能大多以 symlink 安装,必须跟随链接判断目录
      let isDir = e.isDirectory();
      if (e.isSymbolicLink()) {
        const st = await fsp.stat(dir).catch(() => null);
        isDir = st?.isDirectory() ?? false;
      }
      if (!isDir) continue;
      const skillMd = path.join(dir, 'SKILL.md');
      if (fs.existsSync(skillMd)) await onSkill(skillMd);
    }
  };
  const push = (s: Skill | null) => {
    if (s) out.push(s);
  };
  await scanDir(path.join(claudeDir, 'skills'), async (f) => push(await parseSkillMd(f, 'user', true)));
  await scanDir(path.join(claudeDir, 'skills-disabled'), async (f) => push(await parseSkillMd(f, 'user', false)));

  // 插件技能:只认真正安装的插件。plugins/marketplaces/ 是市场目录的整仓克隆(含大量未安装插件),
  // 递归扫整个 plugins/ 曾把 31 个已装技能虚报成 166 个。
  for (const plugin of await scanInstalledPlugins(claudeDir)) {
    for (const rel of plugin.skillDirs) {
      await scanDir(path.join(plugin.installPath, rel), async (f) => {
        const s = await parseSkillMd(f, 'plugin', plugin.info.enabled);
        // 加命名空间前缀:与 jsonl 里的调用名一致,也不会与同名用户技能互相吞掉
        if (s) push({ ...s, name: `${plugin.info.name}:${s.name}`, plugin: plugin.info });
      });
    }
  }
  const seen = new Set<string>();
  return out.filter((s) => (seen.has(s.name) ? false : (seen.add(s.name), true)));
}

interface InstalledPlugin {
  info: SkillPlugin;
  installPath: string;
  /** 相对 installPath 的技能目录:默认 skills/,plugin.json 的 skills 字段追加自定义路径 */
  skillDirs: string[];
}

/**
 * 已安装插件 = plugins/installed_plugins.json 里 user 级的安装记录;
 * 启用态 = settings.json 的 enabledPlugins[id] === true(与 claude plugin enable/disable 同一个开关)。
 * project/local 级安装只在对应项目内生效,不属于「全局技能」视图,不列出。
 */
export async function scanInstalledPlugins(claudeDir: string): Promise<InstalledPlugin[]> {
  const readJson = async (f: string): Promise<any> =>
    JSON.parse(await fsp.readFile(f, 'utf8').catch(() => 'null')) ?? null;
  const installed = await readJson(path.join(claudeDir, 'plugins', 'installed_plugins.json')).catch(() => null);
  const settings = await readJson(path.join(claudeDir, 'settings.json')).catch(() => null);
  const enabledMap: Record<string, unknown> = settings?.enabledPlugins ?? {};
  const out: InstalledPlugin[] = [];
  for (const [id, records] of Object.entries<any>(installed?.plugins ?? {})) {
    const rec = (Array.isArray(records) ? records : [records]).find((r: any) => r?.scope === 'user');
    if (!rec || typeof rec.installPath !== 'string' || !fs.existsSync(rec.installPath)) continue;
    const manifest = await readJson(path.join(rec.installPath, '.claude-plugin', 'plugin.json')).catch(() => null);
    const extra = manifest?.skills;
    const skillDirs = ['skills', ...(Array.isArray(extra) ? extra : typeof extra === 'string' ? [extra] : [])]
      .filter((d): d is string => typeof d === 'string')
      .map((d) => path.normalize(d).replace(/\/+$/, ''));
    out.push({
      info: {
        id,
        name: typeof manifest?.name === 'string' ? manifest.name : id.split('@')[0]!,
        version: manifest?.version ?? rec.version,
        description: typeof manifest?.description === 'string' ? manifest.description : undefined,
        enabled: enabledMap[id] === true,
      },
      installPath: rec.installPath,
      skillDirs: [...new Set(skillDirs)],
    });
  }
  return out;
}

async function parseSkillMd(file: string, source: 'user' | 'plugin', enabled: boolean): Promise<Skill | null> {
  try {
    const raw = await fsp.readFile(file, 'utf8');
    const fm = splitFrontmatter(raw);
    if (!fm) return null;
    const meta = YAML.parse(fm.frontmatter) ?? {};
    if (typeof meta.name !== 'string' || !meta.name) return null;
    return {
      name: meta.name,
      description: String(meta.description ?? '').slice(0, 500),
      version: meta.metadata?.version ?? meta.version,
      userInvocable: meta['user-invocable'] !== false,
      allowedTools: Array.isArray(meta['allowed-tools'])
        ? meta['allowed-tools'].join(', ')
        : typeof meta['allowed-tools'] === 'string'
          ? meta['allowed-tools']
          : undefined,
      source,
      enabled,
      body: fm.body.slice(0, 8000),
    };
  } catch {
    return null;
  }
}

// ---------- 经验 memory ----------

export async function scanMemories(
  claudeDir: string,
  projectMap: Map<string, string>, // encodedDir -> realPath
): Promise<Memory[]> {
  const root = path.join(claudeDir, 'projects');
  const out: Memory[] = [];
  for (const [encodedDir, realPath] of projectMap) {
    const memDir = path.join(root, encodedDir, 'memory');
    const files = await fsp.readdir(memDir).catch(() => [] as string[]);
    const hooks = parseMemoryIndex(await fsp.readFile(path.join(memDir, 'MEMORY.md'), 'utf8').catch(() => ''));
    for (const f of files) {
      if (!f.endsWith('.md') || f === 'MEMORY.md') continue;
      const m = await parseMemoryMd(path.join(memDir, f), realPath);
      if (m) out.push({ ...m, indexHook: hooks.get(f) ?? null });
    }
  }
  // 共享经验:同一真身被哪些项目挂载(只统计本次扫描范围内的项目)
  const byReal = new Map<string, Memory[]>();
  for (const m of out) if (m.sharedWith) byReal.set(m.realFile, [...(byReal.get(m.realFile) ?? []), m]);
  for (const group of byReal.values()) {
    for (const m of group) m.sharedWith = group.filter((x) => x !== m).map((x) => x.project).sort();
  }
  return out;
}

const VALID_TYPES = new Set(['user', 'feedback', 'project', 'reference', 'cross-project']);
/** 列表里 body 的截断上限;完整正文走 parseMemoryMd(file, path, { full: true }) */
const MEMORY_BODY_CAP = 8000;

export const memoryRev = (raw: string) => crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16);

/** MEMORY.md 索引:文件名 → 该行「](file.md)」之后的摘要(去掉前导的破折号分隔) */
export function parseMemoryIndex(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split('\n')) {
    const m = line.match(/\]\(([^)\s]+\.md)\)(.*)$/);
    if (m && !out.has(m[1]!)) out.set(m[1]!, m[2]!.replace(/^\s*[—–-]+\s*/, '').trim());
  }
  return out;
}

/** 把 memory md 拆成 frontmatter 对象与正文(编辑保存时要原样保留未知键) */
export function splitMemoryMd(raw: string): { meta: Record<string, unknown>; body: string } {
  const fm = splitFrontmatter(raw);
  let meta: Record<string, unknown> = {};
  if (fm) {
    try {
      const parsed: unknown = YAML.parse(fm.frontmatter);
      if (parsed && typeof parsed === 'object') meta = parsed as Record<string, unknown>;
    } catch {
      /* frontmatter 写坏了:当作没有,正文照旧 */
    }
  }
  return { meta, body: (fm ? fm.body : raw).trim() };
}

export async function parseMemoryMd(
  file: string,
  projectPath: string,
  opts: { full?: boolean } = {},
): Promise<Memory | null> {
  try {
    const raw = await fsp.readFile(file, 'utf8');
    const { meta, body } = splitMemoryMd(raw);
    const rawType = (meta.metadata as { type?: string } | undefined)?.type ?? (meta.type as string | undefined);
    const links = [...body.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1]!).filter(Boolean);
    const isLink = (await fsp.lstat(file)).isSymbolicLink();
    return {
      name: String(meta.name ?? path.basename(file, '.md')),
      description: String(meta.description ?? '').slice(0, 500),
      type: (rawType && VALID_TYPES.has(rawType) ? rawType : 'unknown') as Memory['type'],
      project: path.basename(projectPath),
      projectPath,
      file,
      body: opts.full ? body : body.slice(0, MEMORY_BODY_CAP),
      links,
      rev: memoryRev(raw),
      truncated: !opts.full && body.length > MEMORY_BODY_CAP,
      sharedWith: isLink ? [] : null,
      realFile: isLink ? await fsp.realpath(file) : file,
      indexHook: null,
    };
  } catch {
    return null;
  }
}

// ---------- jobs/<id>/state.json ----------

export interface JobState {
  state?: string;
  detail?: string;
  needs?: string;
  tokens?: number;
  /** state.json 的 updatedAt(ms):bg 任务最近变化时间,「待验收」比较基准 */
  updatedAt?: number;
}

export async function readJobStates(claudeDir: string): Promise<Map<string, JobState>> {
  const root = path.join(claudeDir, 'jobs');
  const out = new Map<string, JobState>();
  const dirs = await fsp.readdir(root).catch(() => [] as string[]);
  for (const d of dirs) {
    try {
      const raw = await fsp.readFile(path.join(root, d, 'state.json'), 'utf8');
      const j = JSON.parse(raw);
      const updatedAt = typeof j.updatedAt === 'string' ? Date.parse(j.updatedAt) : NaN;
      out.set(d, {
        state: typeof j.state === 'string' ? j.state : undefined,
        detail: typeof j.detail === 'string' ? j.detail : undefined,
        needs: typeof j.needs === 'string' ? j.needs : undefined,
        tokens: typeof j.tokens === 'number' ? j.tokens : undefined,
        updatedAt: Number.isFinite(updatedAt) ? updatedAt : undefined,
      });
    } catch {
      /* 无 state.json 或坏文件,跳过 */
    }
  }
  return out;
}

// ---------- 技能启停(唯一的 ~/.claude 写操作之一) ----------

/**
 * 铁律 2 例外②(2026-07-08 用户批准):用户在界面显式触发、带二次确认的管理操作。
 * 启停 = 在 skills/ 与 skills-disabled/ 间移动技能目录(rename,不改内容,可逆)。
 */
export async function moveSkill(
  claudeDir: string,
  name: string,
  enable: boolean,
): Promise<{ ok: boolean; error?: string }> {
  if (!/^[\w.-]+$/.test(name)) return { ok: false, error: 'invalid skill name' };
  const from = path.join(claudeDir, enable ? 'skills-disabled' : 'skills', name);
  const to = path.join(claudeDir, enable ? 'skills' : 'skills-disabled', name);
  try {
    const st = await fsp.lstat(from).catch(() => null);
    if (!st) return { ok: false, error: `技能不在${enable ? '禁用' : '启用'}目录中` };
    if (await fsp.lstat(to).catch(() => null)) return { ok: false, error: '目标位置已存在同名技能' };
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.rename(from, to);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------- 工具 ----------

function splitFrontmatter(raw: string): { frontmatter: string; body: string } | null {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  return { frontmatter: m[1]!, body: m[2] ?? '' };
}
