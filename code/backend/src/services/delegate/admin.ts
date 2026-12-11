/**
 * 设置 › 委派 背后的查询与操作:各 agent 的安装与启用情况、连通与只读测试、产物占用、草稿读取。
 * 连通测试的结果是事实不是偏好,存 meta 的独立键,不进可被前端整体回写的 prefs。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SelfTestCheck } from '../../adapters/external-agent.js';
import { readPrefs, writePrefs } from '../prefs.js';
import type { DelegateDeps } from './delegate.js';

export interface LastTest {
  at: number;
  ok: boolean;
  /** 哪一步没过:auth / read / probe;全过为 null */
  failed: 'auth' | 'read' | 'probe' | null;
}

export interface AgentStatus {
  id: string;
  label: string;
  installed: boolean;
  path: string | null;
  version: string | null;
  enabled: boolean;
  /** 设置里选的模型;空串 = 跟随 CLI */
  model: string;
  /** 「跟随 CLI」时实际会用的模型 */
  defaultModel: string | null;
  models: string[];
  lastTest: LastTest | null;
}

const testKey = (id: string) => `delegate.lastTest.${id}`;
const tilde = (p: string | null) => (p && p.startsWith(os.homedir()) ? `~${p.slice(os.homedir().length)}` : p);

function readLastTest(deps: DelegateDeps, id: string): LastTest | null {
  try {
    const raw = deps.storage.getMeta(testKey(id));
    return raw ? (JSON.parse(raw) as LastTest) : null;
  } catch {
    return null;
  }
}

/** 目录占用(字节)。产物都是小文本,量级很小,直接走一遍 */
function dirBytes(dir: string): number {
  let n = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) n += dirBytes(p);
      else if (e.isFile()) n += fs.statSync(p).size;
    }
  } catch {
    /* 目录还不存在 */
  }
  return n;
}

/** 尚未接入、但本机已装的 CLI:只为在设置里如实告知「看到了,还不能用」 */
async function detectCodex(): Promise<{ id: string; label: string; version: string | null } | null> {
  const dirs = `${process.env.PATH ?? ''}${path.delimiter}${path.join(os.homedir(), '.local', 'node', 'bin')}`.split(path.delimiter);
  const bin = dirs.map((d) => path.join(d, 'codex')).find((p) => p.length > 6 && fs.existsSync(p));
  if (!bin) return null;
  const version = await new Promise<string | null>((resolve) => {
    const env = { ...process.env, PATH: [path.dirname(bin), path.dirname(process.execPath), process.env.PATH ?? ''].join(path.delimiter) };
    execFile(bin, ['--version'], { env, timeout: 10_000 }, (err, stdout) => {
      const m = String(stdout).match(/\d+\.\d+\.\d+[^\s]*/);
      resolve(err || !m ? null : m[0]);
    });
  });
  return { id: 'codex', label: 'Codex', version };
}

let codexCache: { at: number; v: Awaited<ReturnType<typeof detectCodex>> } | null = null;

export async function delegateOverview(deps: DelegateDeps) {
  const prefs = readPrefs(deps.storage).delegate;
  const agents: AgentStatus[] = [];
  for (const a of deps.adapters.values()) {
    const info = await a.info();
    const p = (prefs as unknown as Record<string, { enabled: boolean; model: string } | undefined>)[a.id];
    agents.push({
      id: a.id,
      label: a.label,
      installed: !!info.path,
      path: tilde(info.path),
      version: info.version,
      enabled: p?.enabled !== false,
      model: p?.model ?? '',
      defaultModel: info.defaultModel,
      models: info.models,
      lastTest: readLastTest(deps, a.id),
    });
  }
  if (!codexCache || Date.now() - codexCache.at > 600_000) codexCache = { at: Date.now(), v: await detectCodex() };
  return {
    agents,
    pending: codexCache.v ? [codexCache.v] : [],
    stats: { dir: tilde(deps.rootDir), count: deps.storage.countDelegations(), bytes: dirBytes(deps.rootDir) },
  };
}

/**
 * 跑一步自检。越权探针没拦住 = 只读约束失效:立刻停用该 agent,直到下一次测试通过后由用户重新打开。
 * 两步都由前端依次调用('access' 过了才调 'probe'),这样界面能如实逐步点亮。
 */
export async function runSelfTest(
  deps: DelegateDeps,
  id: string,
  step: 'access' | 'probe',
): Promise<{ auth?: SelfTestCheck; read?: SelfTestCheck | null; probe?: SelfTestCheck; disabled?: boolean } | null> {
  const adapter = deps.adapters.get(id);
  if (!adapter) return null;
  const r = await adapter.selfTest(step);
  const save = (t: LastTest) => deps.storage.setMeta(testKey(id), JSON.stringify(t));
  if (r.step === 'access') {
    if (!r.auth.ok) save({ at: Date.now(), ok: false, failed: 'auth' });
    else if (r.read && !r.read.ok) save({ at: Date.now(), ok: false, failed: 'read' });
    return { auth: r.auth, read: r.read };
  }
  save({ at: Date.now(), ok: r.probe.ok, failed: r.probe.ok ? null : 'probe' });
  if (!r.probe.ok && id === 'gemini') {
    writePrefs(deps.storage, { delegate: { gemini: { enabled: false } } });
    return { probe: r.probe, disabled: true };
  }
  return { probe: r.probe };
}

/** 读某次委派落下的成稿。只认记录里登记的路径,且必须在产物目录之内 */
export function readDraft(deps: DelegateDeps, id: string): { path: string; content: string } | null {
  const rec = deps.storage.getDelegation(id);
  if (!rec?.draftPath) return null;
  const rel = path.relative(deps.rootDir, rec.draftPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  try {
    return { path: tilde(rec.draftPath)!, content: fs.readFileSync(rec.draftPath, 'utf8') };
  } catch {
    return null;
  }
}
