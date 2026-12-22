import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Storage } from '../src/storage/db.js';
import { rememberModelCatalog, resetModelCatalogForTest } from '../src/services/models.js';
import { resetUpdaterForTest, runUpdate, toolEnv, type RunFn, type UpdateJob } from '../src/services/updater.js';

/**
 * /update 编排(services/updater.ts)。命令全部走注入的假 run,钉住:
 * - CLI 与 SDK 两步互相独立(CLI 失败不拦 SDK);
 * - SDK 已是最新 → 不建 worktree、不提交;
 * - 有新版:worktree → pnpm add → 预检新模型 → tsc/vitest → changelog 碎片 + commit → PR → REST squash 合并 → 清理 → 主工作区快进;
 * - 质量门失败 → 不提 PR、保留 worktree;
 * - 永远不重启后端(命令里不出现 launchctl / restart.sh)。
 */

let root: string;
let storage: Storage;
let claudeDir: string;
let settingsBackupDir: string;
const settings = () => JSON.parse(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8'));
const newJob = (): UpdateJob => ({
  id: 1,
  state: 'running',
  startedAt: 0,
  steps: (['cli', 'sdk', 'merge', 'models'] as const).map((key) => ({ key, state: 'wait' as const })),
  newModels: [],
  restartNeeded: false,
});

function fakeRun(over: (cmd: string, args: string[]) => string | Error | undefined = () => undefined) {
  const calls: string[] = [];
  let cliVer = '2.1.341';
  const run: RunFn = async (cmd, args) => {
    const line = `${cmd} ${args.join(' ')}`;
    calls.push(line);
    const o = over(cmd, args);
    if (o instanceof Error) throw o;
    if (o !== undefined) return o;
    if (line === 'claude --version') return `${cliVer} (Claude Code)`;
    if (line === 'claude update') {
      cliVer = '2.1.354';
      return 'updated';
    }
    if (line.startsWith('pnpm view')) return '0.3.354';
    if (cmd === 'git' && args.includes('worktree') && args.includes('add')) {
      fs.mkdirSync(path.join(args[args.indexOf('add') + 1]!, 'code', 'backend'), { recursive: true });
      return '';
    }
    if (line.endsWith(' test')) return ' Tests  412 passed (412)';
    if (line.startsWith('gh pr create')) return 'https://github.com/o/r/pull/122';
    if (line.startsWith('gh repo view')) return 'o/r';
    if (line.endsWith('-q .merged')) return 'true';
    if (line.includes('rev-parse --abbrev-ref')) return 'dev';
    return '';
  };
  return { run, calls };
}

const probe = async () => [
  { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default', description: '' },
  { value: 'opus', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6', description: '' },
  { value: 'claude-opus-5-5', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-5-6', displayName: 'Sonnet 5.6', description: '' },
];

beforeEach(() => {
  resetUpdaterForTest();
  resetModelCatalogForTest();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-upd-'));
  root = path.join(base, 'xuanji');
  fs.mkdirSync(root);
  claudeDir = path.join(base, 'claude');
  settingsBackupDir = path.join(base, 'backup');
  fs.mkdirSync(claudeDir);
  fs.writeFileSync(path.join(claudeDir, 'settings.json'), JSON.stringify({ theme: 'dark', modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 1000000 } } }, null, 2));
  storage = new Storage(fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-upd-db-')));
  rememberModelCatalog(
    storage,
    [
      { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default', description: '' },
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' },
      { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5', description: '' },
    ],
    'v1',
  );
});

const probeLimits = async (_dir: string, ids: string[]) => Object.fromEntries(ids.map((id) => [id, 1_000_000]));
const deps = (run: RunFn) => ({ storage, repoRoot: root, claudeDir, settingsBackupDir, run, installedSdkVersion: () => '0.3.321', probeWith: probe, probeLimits });

describe('runUpdate', () => {
  it('全流程:升级 → 质量门 → PR → REST squash 合并 → 清理 → 快进;预检出新模型;不重启后端', async () => {
    const { run, calls } = fakeRun();
    const job = await runUpdate(newJob(), deps(run));
    expect(job.state).toBe('done');
    const by = Object.fromEntries(job.steps.map((s) => [s.key, s]));
    expect(by.cli).toMatchObject({ state: 'ok', from: '2.1.341', to: '2.1.354' });
    expect(by.sdk).toMatchObject({ state: 'ok', from: '0.3.321', to: '0.3.354', note: '测试 412 通过' });
    expect(by.merge).toMatchObject({ state: 'ok', prNumber: 122, url: 'https://github.com/o/r/pull/122' });
    expect(by.models?.state).toBe('ok');
    expect(job.newModels).toEqual(['Opus 5.6', 'Sonnet 5.6']);
    expect(job.restartNeeded).toBe(true);
    // 新模型的自动压缩窗口 = 上下文上限;老模型与其它配置不动
    expect(by.models?.note).toBe('自动压缩窗口已设为 1M');
    expect(settings()).toEqual({
      theme: 'dark',
      modelSettings: {
        'claude-opus-5-6': { autoCompactWindow: 1000000 },
        'claude-sonnet-5-6': { autoCompactWindow: 1000000 },
        'claude-opus-5-5': { autoCompactWindow: 1000000 },
      },
    });

    const wt = path.join(path.dirname(root), 'xuanji-sdk-0-3-354');
    const idx = (p: string) => calls.findIndex((c) => c.startsWith(p));
    expect(idx(`git -C ${root} worktree add ${wt} -b fix/agent-sdk-0-3-354 origin/dev`)).toBeGreaterThan(-1);
    expect(idx(`pnpm --dir ${wt}/code/backend add @anthropic-ai/claude-agent-sdk@0.3.354`)).toBeGreaterThan(-1);
    // 质量门在提交之前;合并在 PR 之后;清理在合并之后
    expect(idx('pnpm --dir') < idx(`git -C ${wt} commit`)).toBe(true);
    expect(idx('gh pr create')).toBeLessThan(idx('gh api -X PUT repos/o/r/pulls/122/merge -f merge_method=squash'));
    expect(idx(`git -C ${root} worktree remove`)).toBeGreaterThan(idx('gh api -X PUT'));
    expect(idx(`git -C ${root} pull --ff-only origin dev`)).toBeGreaterThan(-1);
    expect(calls.some((c) => /^(launchctl|\S*restart\.sh)\b/.test(c) || /^(bash|sh) \S*restart\.sh/.test(c))).toBe(false);
    expect(calls.find((c) => c.startsWith('gh pr create'))).toContain('./restart.sh'); // 只在正文里提示用户

    // changelog 碎片与依赖改动同一个 commit
    const frag = fs.readFileSync(path.join(wt, 'changelog.d', 'fix-agent-sdk-0-3-354.md'), 'utf8');
    expect(frag).toContain('### 变更');
    expect(frag).toContain('0.3.354');
    expect(frag).toContain('Opus 5.6、Sonnet 5.6');
  });

  it('SDK 已是最新:不建 worktree、不提交', async () => {
    const { run, calls } = fakeRun();
    const job = await runUpdate(newJob(), { ...deps(run), installedSdkVersion: () => '0.3.354' });
    expect(job.state).toBe('done');
    expect(job.steps.find((s) => s.key === 'sdk')).toMatchObject({ state: 'ok', note: '已是最新' });
    expect(job.steps.find((s) => s.key === 'merge')?.state).toBe('skip');
    expect(calls.some((c) => c.includes('worktree') || c.includes('commit'))).toBe(false);
    expect(job.restartNeeded).toBe(false);
  });

  it('各模型按各自上限写;探测不到的不写并提示', async () => {
    const { run } = fakeRun();
    const job = await runUpdate(newJob(), { ...deps(run), probeLimits: async () => ({ 'claude-opus-5-6': 500_000 }) });
    expect(job.steps.find((s) => s.key === 'models')?.note).toBe('自动压缩窗口已设为 500k · 未探测到上限、窗口未设:claude-sonnet-5-6');
    expect(settings().modelSettings['claude-opus-5-6']).toEqual({ autoCompactWindow: 500_000 });
    expect(settings().modelSettings['claude-sonnet-5-6']).toBeUndefined();
  });

  it('default 指向新模型时不重复列为「新模型」', async () => {
    const probeWith = async () => (await probe()).map((m) => (m.value === 'default' ? { ...m, resolvedModel: 'claude-opus-5-6' } : m));
    const job = await runUpdate(newJob(), { ...deps(fakeRun().run), probeWith });
    expect(job.newModels).toEqual(['Opus 5.6', 'Sonnet 5.6']);
  });

  it('settings.json 坏了:原文件不动、提示原因,升级照常完成', async () => {
    fs.writeFileSync(path.join(claudeDir, 'settings.json'), '{ broken');
    const { run } = fakeRun();
    const job = await runUpdate(newJob(), deps(run));
    expect(job.state).toBe('done');
    expect(job.steps.find((s) => s.key === 'models')?.note).toContain('自动压缩窗口未写入');
    expect(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8')).toBe('{ broken');
  });

  it('没有新模型 / 没有旧目录可比:不碰 settings.json', async () => {
    const before = fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8');
    rememberModelCatalog(storage, await probe(), 'v2');
    await runUpdate(newJob(), deps(fakeRun().run));
    resetModelCatalogForTest();
    fs.rmSync(path.join(path.dirname(root), 'xuanji-sdk-0-3-354'), { recursive: true, force: true });
    const fresh = new Storage(fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-upd-db-')));
    const job = await runUpdate(newJob(), { ...deps(fakeRun().run), storage: fresh });
    expect(job.steps.find((s) => s.key === 'models')?.state).toBe('ok');
    expect(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8')).toBe(before);
    expect(fs.existsSync(settingsBackupDir)).toBe(false);
  });

  it('CLI 升级失败不拦 SDK 步骤,整体记为失败', async () => {
    const { run } = fakeRun((cmd, args) => (cmd === 'claude' && args[0] === 'update' ? new Error('network down') : undefined));
    const job = await runUpdate(newJob(), deps(run));
    expect(job.steps.find((s) => s.key === 'cli')).toMatchObject({ state: 'err', error: 'network down' });
    expect(job.steps.find((s) => s.key === 'merge')?.state).toBe('ok');
    expect(job.state).toBe('failed');
  });

  it('测试失败:不提交、不建 PR,保留 worktree 供排查', async () => {
    const { run, calls } = fakeRun((_c, args) => (args.at(-1) === 'test' ? new Error('Tests 3 failed') : undefined));
    const job = await runUpdate(newJob(), deps(run));
    expect(job.state).toBe('failed');
    expect(job.steps.find((s) => s.key === 'sdk')).toMatchObject({ state: 'err', error: 'Tests 3 failed' });
    expect(job.steps.find((s) => s.key === 'merge')?.state).toBe('skip');
    expect(job.worktree).toBe(path.join(path.dirname(root), 'xuanji-sdk-0-3-354'));
    expect(calls.some((c) => c.includes('commit') || c.startsWith('gh '))).toBe(false);
  });

  it('上次留下的 worktree 还在:直接报错,不覆盖', async () => {
    fs.mkdirSync(path.join(path.dirname(root), 'xuanji-sdk-0-3-354'));
    const { run, calls } = fakeRun();
    const job = await runUpdate(newJob(), deps(run));
    expect(job.steps.find((s) => s.key === 'sdk')?.error).toContain('worktree 已存在');
    expect(calls.some((c) => c.includes('worktree add'))).toBe(false);
  });

  it('主工作区不在 dev 或有改动:不快进,只提示', async () => {
    const { run, calls } = fakeRun((_c, args) => (args.includes('--porcelain') ? ' M code/x.ts' : undefined));
    const job = await runUpdate(newJob(), deps(run));
    expect(job.steps.find((s) => s.key === 'merge')?.note).toContain('请手动 git pull');
    expect(calls.some((c) => c.includes('pull --ff-only'))).toBe(false);
  });
});

describe('toolEnv', () => {
  it('补 ~/.local/bin 等路径、剥掉 npm_* 与派发会话标记', () => {
    const env = toolEnv({ PATH: '/usr/bin', npm_config_x: '1', XUANJI_DISPATCH: '1', HOME: '/h' });
    expect(env.PATH?.split(':')).toContain(path.join(os.homedir(), '.local', 'bin'));
    expect(env.PATH?.endsWith('/usr/bin')).toBe(true);
    expect(env.npm_config_x).toBeUndefined();
    expect(env.XUANJI_DISPATCH).toBeUndefined();
  });
});
