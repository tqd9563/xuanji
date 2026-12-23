/**
 * 模型目录:派发页模型选择器的候选,来源只有 Agent SDK 的 `query.supportedModels()`
 * (即 CLI `/model` 面板那份:别名、解析到的真实 id、显示名、说明、思考档)。
 *
 * 不再在前端写死模型名 —— 每次 CLI 升级都要手改一次前端,且改之前用户在面板里
 * 看不到新模型(2026-09-23 Opus 5.5 即此)。目录跟 CLI 走,CLI 升级、后端重启即自动跟上。
 *
 * 两条刷新路径:
 *  - 每个派发会话 init 之后顺手拉一次(零成本,与斜杠命令目录同款);
 *  - 后端启动时若缓存的 CLI 版本(SDK 自带那份,非系统 `claude`)与当前不一致,起一个不发消息的空会话专门拉一次
 *    (实测 ~8s、0 token),这样升级 CLI 后打开面板不用先派发一个会话才能看到新模型。
 * 目录落 meta 表(单键 JSON),重启后立刻可用;fresh=false 表示这是缓存而非本次会话报的。
 */
import { query } from '@anthropic-ai/claude-agent-sdk';
import { sdkCliVersion } from '../adapters/agents-cli.js';
import type { Storage } from '../storage/db.js';

const META_KEY = 'model-catalog';

/** 与前端 lib/models.ts 的 ModelOption 同形 */
export type ModelInfo = {
  /** 传给 SDK 的值(多为别名,如 `opus[1m]` / `sonnet`;`default` = CLI 当前默认) */
  value: string;
  /** 别名解析到的真实 id(如 `claude-opus-5-5[1m]`),持久化的完整 id 靠它反查行 */
  resolvedModel?: string;
  displayName: string;
  description: string;
  /** 该模型支持的思考档;缺省 = 不支持 effort */
  effortLevels?: string[];
};

export interface ModelCatalog {
  models: ModelInfo[];
  /** 拉取目录时 SDK 自带 CLI 的版本(如 `2.1.321 (Claude Code)`);null = 未探测到 */
  cliVersion: string | null;
  at: number;
}

/** SDK 报的 ModelInfo 形状(只取用得到的字段,其余透传丢弃) */
type RawModel = {
  value?: unknown;
  resolvedModel?: unknown;
  displayName?: unknown;
  description?: unknown;
  supportedEffortLevels?: unknown;
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 整理 SDK 报的目录:丢掉没有 value 的行、value 去重;缺显示名用 value 顶 */
export function normalizeModelCatalog(raw: unknown): ModelInfo[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ModelInfo[] = [];
  for (const r of raw as RawModel[]) {
    const value = str(r?.value);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    const resolved = str(r.resolvedModel);
    const levels = Array.isArray(r.supportedEffortLevels)
      ? r.supportedEffortLevels.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : [];
    out.push({
      value,
      ...(resolved ? { resolvedModel: resolved } : {}),
      displayName: str(r.displayName) || value,
      description: str(r.description),
      ...(levels.length ? { effortLevels: levels } : {}),
    });
  }
  return out;
}

/** 进程内最新一份(会话报的即时值);进程重启后由 meta 表补回 */
let live: ModelCatalog | null = null;

export function rememberModelCatalog(storage: Storage, models: ModelInfo[], version: string | null): void {
  if (!models.length) return;
  const prev = cachedModelCatalog(storage);
  live = { models, cliVersion: version, at: Date.now() };
  storage.setMeta(META_KEY, JSON.stringify(live));
  // 首次落库(全新安装)没有「旧目录」可比,不标 new —— 否则所有模型一起亮角标
  if (prev) {
    const added = addedModelIds(prev.models, models);
    if (added.length) setModelBadges(storage, Object.fromEntries(added.map((id) => [id, 'new' as const])));
  }
}

/* ---------- new / latest 角标 ----------
 * 目录里新出现的真实 id(按 resolvedModel 比,去掉 [1m] 后缀)标 new;用户选用过一次转 latest;
 * 下一次目录再出现新模型时整张表被替换(上一批的 latest 让位)。只存璇玑 meta 表,不写 ~/.claude。
 * 触发点就是目录刷新本身:/update 升级 SDK 后用户重启后端 → warmModelCatalog 发现版本变了 → 新目录落库 → 差集即新模型。
 */
const BADGE_KEY = 'model-badges';
export type ModelBadge = 'new' | 'latest';

/** 角标的键:真实 id 去掉 `[1m]`,同一模型的 200K / 1M 两行共享一个角标 */
export function modelKey(id: string): string {
  return id.trim().toLowerCase().replace(/\[1m\]$/, '');
}

/** 新目录里有、旧目录里没有的真实 id(去重、保持新目录顺序) */
export function addedModelIds(prev: ModelInfo[], next: ModelInfo[]): string[] {
  const keyOf = (m: ModelInfo) => modelKey(m.resolvedModel ?? m.value);
  const old = new Set(prev.map(keyOf));
  const out: string[] = [];
  for (const m of next) {
    const k = keyOf(m);
    if (!old.has(k) && !out.includes(k)) out.push(k);
  }
  return out;
}

export function modelBadges(storage: Storage): Record<string, ModelBadge> {
  const raw = storage.getMeta(BADGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as { models?: Record<string, unknown> };
    const out: Record<string, ModelBadge> = {};
    for (const [k, v] of Object.entries(parsed.models ?? {})) if (v === 'new' || v === 'latest') out[k] = v;
    return out;
  } catch {
    return {};
  }
}

function setModelBadges(storage: Storage, models: Record<string, ModelBadge>): void {
  storage.setMeta(BADGE_KEY, JSON.stringify({ models, at: Date.now() }));
}

/** 用户选用了某模型:它若挂着 new 就转 latest;返回最新角标表 */
export function markModelUsed(storage: Storage, id: string): Record<string, ModelBadge> {
  const badges = modelBadges(storage);
  const k = modelKey(id);
  if (badges[k] === 'new') {
    badges[k] = 'latest';
    setModelBadges(storage, badges);
  }
  return badges;
}

export function cachedModelCatalog(storage: Storage): ModelCatalog | null {
  if (live) return live;
  const raw = storage.getMeta(META_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ModelCatalog>;
    const models = normalizeModelCatalog(parsed.models);
    if (!models.length) return null;
    live = {
      models,
      cliVersion: typeof parsed.cliVersion === 'string' ? parsed.cliVersion : null,
      at: typeof parsed.at === 'number' ? parsed.at : 0,
    };
    return live;
  } catch {
    return null;
  }
}

/** 测试用:清掉进程内缓存 */
export function resetModelCatalogForTest(): void {
  live = null;
}

/**
 * 不发消息、只为拿目录的空会话:输入流永不产出,拿到 supportedModels 就关。
 * 之所以能 0 token:控制协议的 initialize 在第一条用户消息之前就完成,目录随之可查。
 */
export async function probeModelCatalog(queryFn: typeof query = query): Promise<ModelInfo[]> {
  async function* never(): AsyncGenerator<never> {
    await new Promise<never>(() => {});
  }
  const q = queryFn({
    prompt: never() as never,
    options: { cwd: process.cwd(), permissionMode: 'plan', env: { ...process.env, XUANJI_DISPATCH: '1' } },
  });
  try {
    if (typeof q.supportedModels !== 'function') return [];
    return normalizeModelCatalog(await q.supportedModels());
  } finally {
    // 旧 SDK 无 close;有则关掉子进程,别留一个空转的 CLI
    (q as { close?: () => void }).close?.();
  }
}

/**
 * 探测各模型的上下文上限(token):每个模型起一个不发消息的空会话读 getContextUsage(0 token,约 2s)。
 * - settingSources 置空:读到的是模型自身上限,不受用户已有的窗口配置影响;
 * - CLI 不认识的模型也会报 1M(autocompactSource = 'unknown-model'),那是兜底值不是上限,丢弃;
 * - 单个失败 / 超时只缺那一个,由调用方提示。
 */
export async function probeContextLimits(ids: string[], queryFn: typeof query = query, timeoutMs = 45_000): Promise<Record<string, number>> {
  const one = async (model: string): Promise<number | null> => {
    async function* never(): AsyncGenerator<never> {
      await new Promise<never>(() => {});
    }
    const q = queryFn({
      prompt: never() as never,
      options: { model, cwd: process.cwd(), permissionMode: 'plan', settingSources: [], persistSession: false, env: { ...process.env, XUANJI_DISPATCH: '1' } },
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const usage = (await Promise.race([
        q.getContextUsage(),
        new Promise<never>((_, fail) => {
          timer = setTimeout(() => fail(new Error('timeout')), timeoutMs);
        }),
      ])) as { rawMaxTokens?: unknown; autocompactSource?: unknown };
      const max = usage.rawMaxTokens;
      return usage.autocompactSource !== 'unknown-model' && typeof max === 'number' && max > 0 ? max : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      (q as { close?: () => void }).close?.();
    }
  };
  const limits = await Promise.all(ids.map(one));
  return Object.fromEntries(ids.flatMap((id, i) => (limits[i] ? [[id, limits[i]]] : [])));
}

/**
 * 启动预热:缓存里的目录是别的 CLI 版本拉的(或压根没有)才探测,版本一致则零开销。
 * 探测失败只记日志 —— 前端有写死的兜底清单,少的只是新模型那几行。
 */
export async function warmModelCatalog(storage: Storage): Promise<'hit' | 'refreshed' | 'failed'> {
  const version = sdkCliVersion();
  const cached = cachedModelCatalog(storage);
  if (cached && version && cached.cliVersion === version) return 'hit';
  try {
    const models = await probeModelCatalog();
    if (!models.length) return 'failed';
    rememberModelCatalog(storage, models, version);
    return 'refreshed';
  } catch (e) {
    console.error('[xuanji] model catalog probe failed:', e instanceof Error ? e.message : e);
    return 'failed';
  }
}
