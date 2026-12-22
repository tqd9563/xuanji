/**
 * `~/.claude/settings.json` 的 `modelSettings.<模型>.autoCompactWindow` 写入。
 * 铁律 2 例外⑥(2026-12-22 用户批准):仅由用户显式执行的 /update 触发,只给新模型补这一个键。
 *
 * 为什么要写:模型上限是 1M,服务端仍可能给新模型套一个更小的自动压缩窗口(Opus 5.6 首发即 400k),
 * 会话会提前压缩、上下文百分比也按小窗口算。显式配置优先于服务端默认值。
 *
 * 约束:已有值(用户手动设过)不覆盖;其余内容原样保留;先备份再原子替换;读写之间文件被别人改过则放弃。
 */
import crypto from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';

/** CLI 对 autoCompactWindow 的下限,低于它的值会被判为无效配置 */
const MIN_WINDOW = 100_000;

export interface WindowWriteResult {
  written: Record<string, number>;
  /** 已有配置、未改动的模型 */
  kept: string[];
  backup?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** settings 里的键用规范名:去掉 `[1m]` 与日期后缀(CLI 用规范名同时匹配这些写法) */
export function canonicalModelName(id: string): string {
  return id.trim().toLowerCase().replace(/\[1m\]$/, '').replace(/-\d{8}$/, '');
}

export async function addAutoCompactWindows(claudeDir: string, windows: Record<string, number>, backupDir: string): Promise<WindowWriteResult> {
  // 用户可能把 settings.json 软链到 dotfiles 仓库:落到真实文件,别把软链替换成普通文件
  const file = await fsp.realpath(path.join(claudeDir, 'settings.json'));
  const before = await fsp.stat(file);
  const text = await fsp.readFile(file, 'utf8');
  const json: unknown = JSON.parse(text);
  if (!isObj(json)) throw new Error('settings.json 不是对象');
  if (json.modelSettings !== undefined && !isObj(json.modelSettings)) throw new Error('settings.json 的 modelSettings 格式不符');
  const current = json.modelSettings ?? {};

  const result: WindowWriteResult = { written: {}, kept: [] };
  const added: Record<string, unknown> = {};
  for (const [id, limit] of Object.entries(windows)) {
    if (!Number.isInteger(limit) || limit < MIN_WINDOW) continue;
    const name = canonicalModelName(id);
    const entry = current[name];
    if (entry !== undefined && !isObj(entry)) throw new Error(`modelSettings.${name} 格式不符`);
    if (entry?.autoCompactWindow !== undefined) {
      result.kept.push(name);
      continue;
    }
    added[name] = { ...entry, autoCompactWindow: limit };
    result.written[name] = limit;
  }
  if (!Object.keys(added).length) return result;

  const rest = Object.fromEntries(Object.entries(current).filter(([k]) => !(k in added)));
  json.modelSettings = { ...added, ...rest };
  const indent = /^\{\r?\n([ \t]+)/.exec(text)?.[1] ?? 2;
  const next = JSON.stringify(json, null, indent) + (text.endsWith('\n') ? '\n' : '');

  await fsp.mkdir(backupDir, { recursive: true });
  const backup = path.join(backupDir, `settings.${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await fsp.copyFile(file, backup);
  const tmp = `${file}.xuanji-${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(tmp, next, { encoding: 'utf8', mode: before.mode & 0o777 });
    if ((await fsp.stat(file)).mtimeMs !== before.mtimeMs) throw new Error('settings.json 刚被别处改动,已放弃写入');
    await fsp.rename(tmp, file);
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    throw e;
  }
  return { ...result, backup };
}
