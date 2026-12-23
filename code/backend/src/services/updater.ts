/**
 * /update:一条命令把 Claude Code 两份运行时都升到最新。
 *
 * 璇玑涉及两份互不相干的 CLI:
 *  - 终端里的 `claude`(用户自己敲的那份)→ `claude update` 原地升级;
 *  - Agent SDK 自带的 CLI(派发会话、模型目录实际跑的那份)→ 只能通过升级 npm 包
 *    `@anthropic-ai/claude-agent-sdk` 带进来,这会改 package.json / 锁文件,所以按仓库规矩走
 *    worktree → 质量门 → PR → squash 合并(用户已授权自动合并,不等验收),最后把主工作区 dev 快进到合并结果。
 *
 * 不做的事:重启后端。新 SDK 要等用户自己跑 restart.sh 才会被加载(restart.sh 会按新锁文件装依赖);
 * 重启后 warmModelCatalog 发现 CLI 版本变了 → 拉新目录 → 与旧目录的差集即「new」角标(见 services/models.ts)。
 * 这里的「新模型」一步只是预检:用 worktree 里新装的 SDK 起一个空会话拿目录(0 token),提前告诉用户会多出哪些模型。
 * 预检到新模型时,顺带把它们的 autoCompactWindow 配成各自的上下文上限(见 adapters/claude-settings.ts)。
 *
 * 同一时间只跑一个任务;任务状态只在进程内存里,前端按 id 轮询。
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { addAutoCompactWindows, canonicalModelName } from '../adapters/claude-settings.js';
import type { Storage } from '../storage/db.js';
import { addedModelIds, cachedModelCatalog, modelKey, probeContextLimits, probeModelCatalog, type ModelInfo } from './models.js';

export type StepKey = 'cli' | 'sdk' | 'merge' | 'models';
export type StepState = 'wait' | 'run' | 'ok' | 'err' | 'skip';

export interface UpdateStep {
  key: StepKey;
  state: StepState;
  from?: string;
  to?: string;
  /** 一句进度/结果说明(淡色) */
  note?: string;
  /** 失败原因(红色 mono) */
  error?: string;
  /** PR 链接 */
  url?: string;
  prNumber?: number;
}

export interface UpdateJob {
  id: number;
  state: 'running' | 'done' | 'failed';
  startedAt: number;
  finishedAt?: number;
  steps: UpdateStep[];
  /** 预检到的新模型(显示名) */
  newModels: string[];
  /** 失败时保留下来供排查的 worktree */
  worktree?: string;
  /** SDK 真的换了版本 → 需要用户重启后端 */
  restartNeeded: boolean;
}

export type RunFn = (cmd: string, args: string[], opts?: { cwd?: string; timeoutMs?: number }) => Promise<string>;

export interface UpdaterDeps {
  storage: Storage;
  /** 璇玑仓库根(主工作区) */
  repoRoot: string;
  /** Claude 配置目录:新模型的 autoCompactWindow 写进它的 settings.json */
  claudeDir: string;
  /** 改 settings.json 前的备份目录 */
  settingsBackupDir: string;
  /** 集成分支 */
  baseBranch?: string;
  run?: RunFn;
  /** 当前后端加载的 SDK 包版本 */
  installedSdkVersion?: () => string | null;
  /** 用指定 SDK 目录(worktree 里新装的那份)探测模型目录 */
  probeWith?: (sdkDir: string) => Promise<ModelInfo[]>;
  /** 用同一份 SDK 探测各模型的上下文上限 */
  probeLimits?: (sdkDir: string, ids: string[]) => Promise<Record<string, number>>;
}

const SDK_PKG = '@anthropic-ai/claude-agent-sdk';

/* ---------------- 进程执行 ---------------- */

/**
 * launchd 下的后端 PATH 很瘦:补上 claude(~/.local/bin)、全局 CLI 所在的固定 Node 入口(~/.local/node/bin)与 Homebrew。
 * 剥掉 pnpm 注入的 npm_* 变量(nvm 等会被它们干扰),以及派发会话标记(子进程不是派发会话)。
 */
export function toolEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const home = os.homedir();
  const extra = [join(home, '.local', 'bin'), join(home, '.local', 'node', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (!/^npm_/i.test(k) && k !== 'XUANJI_DISPATCH') env[k] = v;
  const parts = (base.PATH ?? '').split(':').filter(Boolean);
  env.PATH = [...extra.filter((p) => !parts.includes(p)), ...parts].join(':');
  return env;
}

/** 命令失败时只取输出末尾几行当原因,整段日志进不了卡片 */
export function tailLines(text: string, n = 3): string {
  return text.trim().split('\n').map((l) => l.trim()).filter(Boolean).slice(-n).join(' · ').slice(0, 300);
}

const defaultRun: RunFn = (cmd, args, opts = {}) =>
  new Promise((ok, fail) => {
    execFile(
      cmd,
      args,
      { cwd: opts.cwd, env: toolEnv(), timeout: opts.timeoutMs ?? 120_000, maxBuffer: 32 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const why = tailLines(`${stdout}\n${stderr}`) || err.message;
          fail(new Error(why));
        } else ok(`${stdout}`.trim());
      },
    );
  });

/* ---------------- 版本 ---------------- */

/** 当前后端加载的 SDK 包版本(package.json 的 version,不是自带 CLI 的版本) */
export function installedSdkVersion(): string | null {
  try {
    const entry = createRequire(import.meta.url).resolve(SDK_PKG);
    const pkg = JSON.parse(readFileSync(join(dirname(entry), 'package.json'), 'utf8')) as { version?: unknown };
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/** `2.1.354 (Claude Code)` → `2.1.354` */
export function bareVersion(v: string | null | undefined): string | null {
  return /\d+\.\d+\.\d+/.exec(v ?? '')?.[0] ?? null;
}

/** 0.3.354 → `0-3-354`,用于分支名与 worktree 目录名 */
export const dashed = (v: string) => v.replace(/[^0-9a-z]+/gi, '-');

/** 加载某个目录下的 SDK(worktree 里新装的那份) */
async function queryFrom(sdkDir: string): Promise<Parameters<typeof probeModelCatalog>[0]> {
  return ((await import(pathToFileURL(join(sdkDir, 'sdk.mjs')).href)) as { query: Parameters<typeof probeModelCatalog>[0] }).query;
}
const probeWithSdkDir = async (sdkDir: string) => probeModelCatalog(await queryFrom(sdkDir));
const probeLimitsWithSdkDir = async (sdkDir: string, ids: string[]) => probeContextLimits(ids, await queryFrom(sdkDir));

/** 1000000 → `1M`,200000 → `200k` */
const fmtTokens = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(2)}M` : `${Math.round(n / 1000)}k`);

/** 新模型的 autoCompactWindow = 上下文上限;返回给卡片看的一句话。失败只提示、不拦升级 */
async function configureWindows(deps: UpdaterDeps, sdkDir: string, ids: string[]): Promise<string> {
  try {
    const limits = await (deps.probeLimits ?? probeLimitsWithSdkDir)(sdkDir, ids);
    const { written, kept } = await addAutoCompactWindows(deps.claudeDir, limits, deps.settingsBackupDir);
    const missing = ids.filter((id) => !(id in limits)).map(canonicalModelName);
    const sizes = [...new Set(Object.values(written))];
    const parts: string[] = [];
    if (sizes.length === 1) parts.push(`自动压缩窗口已设为 ${fmtTokens(sizes[0]!)}`);
    else if (sizes.length) parts.push(`自动压缩窗口已设:${Object.entries(written).map(([m, n]) => `${m} ${fmtTokens(n)}`).join('、')}`);
    if (kept.length) parts.push(`保留已有窗口配置:${kept.join('、')}`);
    if (missing.length) parts.push(`未探测到上限、窗口未设:${missing.join('、')}`);
    return parts.join(' · ');
  } catch (e) {
    return `自动压缩窗口未写入:${msg(e)}`;
  }
}

/* ---------------- 任务 ---------------- */

let seq = 0;
let current: UpdateJob | null = null;
const jobs = new Map<number, UpdateJob>();

export function getUpdateJob(id: number): UpdateJob | null {
  return jobs.get(id) ?? null;
}

/** 测试用 */
export function resetUpdaterForTest(): void {
  current = null;
  jobs.clear();
}

/** 发起 /update;已有任务在跑就返回那一个(不并发) */
export function startUpdate(deps: UpdaterDeps): UpdateJob {
  if (current?.state === 'running') return current;
  const job: UpdateJob = {
    id: ++seq,
    state: 'running',
    startedAt: Date.now(),
    steps: (['cli', 'sdk', 'merge', 'models'] as StepKey[]).map((key) => ({ key, state: 'wait' })),
    newModels: [],
    restartNeeded: false,
  };
  current = job;
  jobs.set(job.id, job);
  void runUpdate(job, deps).catch((e) => {
    // 兜底:编排本身抛错(不该发生),把还在跑的步骤标失败
    for (const s of job.steps) if (s.state === 'run') Object.assign(s, { state: 'err', error: msg(e) });
    finish(job, 'failed');
  });
  return job;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function finish(job: UpdateJob, state: 'done' | 'failed') {
  job.state = state;
  job.finishedAt = Date.now();
}

/** 编排主体(导出供测试直接 await) */
export async function runUpdate(job: UpdateJob, deps: UpdaterDeps): Promise<UpdateJob> {
  const run = deps.run ?? defaultRun;
  const base = deps.baseBranch ?? 'dev';
  const step = (k: StepKey) => job.steps.find((s) => s.key === k)!;
  const set = (k: StepKey, patch: Partial<UpdateStep>) => Object.assign(step(k), patch);

  /* ① 终端 CLI:失败不拦后面的 SDK(两份互相独立) */
  set('cli', { state: 'run', note: '正在执行 claude update…' });
  try {
    const before = bareVersion(await run('claude', ['--version'], { timeoutMs: 15_000 }));
    await run('claude', ['update'], { timeoutMs: 5 * 60_000 });
    const after = bareVersion(await run('claude', ['--version'], { timeoutMs: 15_000 }));
    set('cli', { state: 'ok', from: before ?? undefined, to: after ?? undefined, note: before === after ? '已是最新' : undefined });
  } catch (e) {
    set('cli', { state: 'err', note: undefined, error: msg(e) });
  }

  /* ② Agent SDK:比版本 */
  set('sdk', { state: 'run', note: '查询 npm 最新版本…' });
  const cur = (deps.installedSdkVersion ?? installedSdkVersion)();
  let latest: string | null;
  try {
    latest = bareVersion(await run('pnpm', ['view', SDK_PKG, 'version'], { timeoutMs: 60_000 }));
    if (!latest) throw new Error('npm 未返回版本号');
  } catch (e) {
    set('sdk', { state: 'err', note: undefined, error: msg(e) });
    set('merge', { state: 'skip', note: '未执行' });
    set('models', { state: 'skip', note: '未执行' });
    finish(job, 'failed');
    return job;
  }
  if (cur === latest) {
    set('sdk', { state: 'ok', from: cur ?? undefined, to: latest, note: '已是最新' });
    set('merge', { state: 'skip', note: '无改动,未提交' });
    set('models', { state: 'skip', note: '模型目录不变' });
    finish(job, step('cli').state === 'err' ? 'failed' : 'done');
    return job;
  }

  const root = deps.repoRoot;
  const branch = `fix/agent-sdk-${dashed(latest)}`;
  const wt = resolve(root, '..', `${root.split('/').pop()}-sdk-${dashed(latest)}`);
  const backend = join(wt, 'code', 'backend');
  set('sdk', { from: cur ?? undefined, to: latest });

  try {
    if (existsSync(wt)) throw new Error(`worktree 已存在(上次 /update 留下的?):${wt},清理后重试`);
    set('sdk', { note: '新建 worktree…' });
    await run('git', ['-C', root, 'fetch', 'origin', base], { timeoutMs: 120_000 });
    await run('git', ['-C', root, 'worktree', 'add', wt, '-b', branch, `origin/${base}`]);
    job.worktree = wt;

    set('sdk', { note: '升级依赖…' });
    await run('pnpm', ['--dir', backend, 'add', `${SDK_PKG}@${latest}`], { timeoutMs: 10 * 60_000 });

    // 新模型预检:用 worktree 里刚装的 SDK 起空会话(0 token),与当前目录比差集
    set('models', { state: 'run', note: '用新 SDK 探测模型目录…' });
    try {
      const probe = deps.probeWith ?? probeWithSdkDir;
      const sdkDir = join(backend, 'node_modules', '@anthropic-ai', 'claude-agent-sdk');
      const next = await probe(sdkDir);
      const prev = cachedModelCatalog(deps.storage)?.models ?? [];
      const added = new Set(addedModelIds(prev, next));
      const names: string[] = [];
      const idOf = (m: ModelInfo) => modelKey(m.resolvedModel ?? m.value);
      for (const m of next) {
        const id = idOf(m);
        // default 只是指针:它指向的模型自己有一行时,别把「Default」也报成新模型
        if (m.value === 'default' && next.some((o) => o !== m && idOf(o) === id)) continue;
        if (added.has(id) && !names.includes(m.displayName)) names.push(m.displayName);
      }
      job.newModels = names;
      // 没有旧目录可比时「全部都是新的」,不据此批量改用户配置
      if (prev.length && added.size) {
        set('models', { note: '按上下文上限配置自动压缩窗口…' });
        set('models', { state: 'ok', note: await configureWindows(deps, sdkDir, [...added]) });
      } else set('models', { state: 'ok', note: names.length ? '重启后端后出现在 /model 列表' : '没有新模型' });
    } catch (e) {
      // 预检只是提示,失败不拦升级
      set('models', { state: 'err', note: undefined, error: `预检失败:${msg(e)}` });
    }

    set('sdk', { note: '质量门:tsc + vitest…' });
    await run('pnpm', ['--dir', backend, 'exec', 'tsc', '--noEmit'], { timeoutMs: 5 * 60_000 });
    const testOut = await run('pnpm', ['--dir', backend, 'test'], { timeoutMs: 10 * 60_000 });
    const passed = /Tests\s+(\d+)\s+passed/.exec(testOut)?.[1];
    set('sdk', { state: 'ok', note: passed ? `测试 ${passed} 通过` : '质量门通过' });

    /* ③ 提交 → PR → 合并 */
    set('merge', { state: 'run', note: '提交并推送…' });
    writeChangelog(wt, branch, cur, latest, job.newModels);
    await run('git', ['-C', wt, 'add', '-A']);
    await run('git', ['-C', wt, 'commit', '-m', `fix(deps): 升级 Agent SDK 到 ${latest}`]);
    await run('git', ['-C', wt, 'push', '-u', 'origin', branch], { timeoutMs: 120_000 });

    set('merge', { note: '创建 PR…' });
    const prUrl = (
      await run(
        'gh',
        ['pr', 'create', '--base', base, '--head', branch, '--title', `fix(deps): 升级 Agent SDK 到 ${latest}`, '--body', prBody(cur, latest, job.newModels, passed)],
        { cwd: wt, timeoutMs: 60_000 },
      )
    )
      .split('\n')
      .find((l) => /^https?:\/\//.test(l.trim()))
      ?.trim();
    const prNumber = Number(/\/pull\/(\d+)/.exec(prUrl ?? '')?.[1]);
    if (!prUrl || !prNumber) throw new Error('gh 未返回 PR 链接');
    set('merge', { url: prUrl, prNumber, note: 'squash 合并…' });

    // gh pr merge 会被经典 Projects 的弃用报错拖累,走 REST
    const repo = await run('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], { cwd: wt, timeoutMs: 30_000 });
    await run('gh', ['api', '-X', 'PUT', `repos/${repo}/pulls/${prNumber}/merge`, '-f', 'merge_method=squash'], { timeoutMs: 60_000 });
    const merged = await run('gh', ['api', `repos/${repo}/pulls/${prNumber}`, '-q', '.merged'], { timeoutMs: 30_000 });
    if (merged.trim() !== 'true') throw new Error(`PR #${prNumber} 未处于已合并状态`);
    job.restartNeeded = true;

    // 合并成功:清理 worktree 与分支(squash 后本地分支不算已合并,只能 -D)
    await run('git', ['-C', root, 'worktree', 'remove', '--force', wt]);
    job.worktree = undefined;
    await run('git', ['-C', root, 'branch', '-D', branch]).catch(() => '');
    await run('git', ['-C', root, 'push', 'origin', '--delete', branch], { timeoutMs: 60_000 }).catch(() => '');

    // 主工作区快进到合并结果,restart.sh 才捡得到新锁文件;不在集成分支或有改动就只提示,不动它
    const ff = await fastForward(run, root, base);
    set('merge', { state: 'ok', note: `已 squash 合入 ${base} · worktree 已清理${ff ? '' : ' · 主工作区未快进,请手动 git pull'}` });
    finish(job, step('cli').state === 'err' ? 'failed' : 'done');
  } catch (e) {
    const failed = job.steps.find((s) => s.state === 'run') ?? step('sdk');
    Object.assign(failed, { state: 'err', note: undefined, error: msg(e) });
    for (const s of job.steps) if (s.state === 'wait') Object.assign(s, { state: 'skip', note: '未执行' });
    if (step('models').state === 'run') set('models', { state: 'skip', note: '未执行' });
    finish(job, 'failed');
  }
  return job;
}

async function fastForward(run: RunFn, root: string, base: string): Promise<boolean> {
  try {
    const head = await run('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD']);
    const dirty = await run('git', ['-C', root, 'status', '--porcelain', '--untracked-files=no']);
    if (head.trim() !== base || dirty.trim()) return false;
    await run('git', ['-C', root, 'pull', '--ff-only', 'origin', base], { timeoutMs: 120_000 });
    return true;
  } catch {
    return false;
  }
}

/** changelog 碎片(全局 R5):与依赖改动同一个 commit */
export function writeChangelog(wt: string, branch: string, from: string | null, to: string, newModels: string[]): void {
  const dir = join(wt, 'changelog.d');
  mkdirSync(dir, { recursive: true });
  const models = newModels.length ? `,新增模型:${newModels.join('、')}` : '';
  writeFileSync(
    join(dir, `${branch.replace(/\//g, '-')}.md`),
    `### 变更\n\n- **Agent SDK 升级到 ${to}**：派发会话改用新 SDK 自带的 Claude Code(原 ${from ?? '未知版本'});重启后端后 /model 列表按新目录刷新${models}。由 /update 自动生成。\n`,
  );
}

function prBody(from: string | null, to: string, newModels: string[], passed: string | undefined): string {
  return [
    '## 背景',
    '',
    '由璇玑 `/update` 命令自动发起:把 Agent SDK 升到 npm 最新版,派发会话随之换用新 SDK 自带的 Claude Code。',
    '',
    '## 改动',
    '',
    `- \`${SDK_PKG}\`:${from ?? '?'} → ${to}(package.json + pnpm-lock.yaml)`,
    `- 新模型预检:${newModels.length ? newModels.join('、') : '无'}`,
    '',
    '## 验证',
    '',
    `- 后端 \`tsc --noEmit\` 通过;vitest ${passed ? `${passed} 通过` : '通过'}`,
    '- 生效需在主工作区执行 `./restart.sh`(会按新锁文件装依赖并重启后端)',
    '',
    '🤖 由璇玑 /update 自动生成',
  ].join('\n');
}
