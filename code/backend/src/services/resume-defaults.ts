import type { EffortLevel } from '@anthropic-ai/claude-agent-sdk';
import type { Storage } from '../storage/db.js';
import { parseEffort } from './effort.js';
import { cachedModelCatalog, modelKey, type ModelInfo } from './models.js';
import { sessionReplay } from './sessions.js';

/**
 * 转录里的模型 id → 续接时该下发的模型;目录里没有(已下线)则 undefined,交给 CLI 默认,
 * 硬传一个不可用的 id 会让续接直接失败。`default` 行换成它解析到的真实 id,免得 CLI 改了默认后跟着漂。
 */
export function resumableModel(catalog: ModelInfo[], id: string | undefined): string | undefined {
  if (!id) return undefined;
  const real = (m: ModelInfo) => m.resolvedModel ?? m.value;
  const hit = catalog.find((m) => real(m) === id) ?? catalog.find((m) => modelKey(real(m)) === modelKey(id));
  return hit && real(hit);
}

/** 续接沿用会话上次的模型与思考深度:CLI 的 --resume 两样都不继承,不传就回落默认 */
export async function resumeDefaults(storage: Storage, sessionId: string): Promise<{ model?: string; effort?: EffortLevel }> {
  const r = await sessionReplay(sessionId).catch(() => null);
  return { model: resumableModel(cachedModelCatalog(storage)?.models ?? [], r?.model), effort: parseEffort(r?.effort) };
}
