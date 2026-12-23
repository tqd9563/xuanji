import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GEMINI_DENIED_TOOLS,
  GeminiCliAdapter,
  buildGeminiArgs,
  classifyGeminiError,
  geminiReadonlyPolicy,
  loadGeminiEnv,
  parseGeminiLine,
} from '../src/adapters/gemini-cli.js';

const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'gemini', 'stream-0.70.0.jsonl');

describe('gemini 事件流解析(契约:gemini CLI 0.70.0 的真实输出)', () => {
  const events = fs
    .readFileSync(FIXTURE, 'utf8')
    .split('\n')
    .map(parseGeminiLine)
    .filter((e) => e !== null);

  it('init 带出会话 id 与模型', () => {
    expect(events[0]).toEqual({ type: 'init', sessionId: '8abc56ba-1f6a-437f-a32e-636a38e8cbe5', model: 'gemini-4-argon' });
  });

  it('用户消息回显被丢弃,只留 assistant 文字', () => {
    const texts = events.filter((e) => e.type === 'assistant');
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatchObject({ text: expect.stringContaining('事实出入') });
  });

  it('工具调用带出名字与路径类参数', () => {
    const tools = events.filter((e) => e.type === 'tool_use');
    expect(tools.map((t) => t.name)).toEqual(['update_topic', 'read_file', 'grep_search', 'list_directory']);
    expect(tools[1]).toMatchObject({ detail: expect.stringContaining('/Users/me/proj') });
  });

  it('工具结果区分成功与失败', () => {
    expect(events.filter((e) => e.type === 'tool_result').map((e) => e.ok)).toEqual([true, false]);
    // 失败原因翻成一句人话:这条是真实运行里读 .planning/ 被挡住的报错
    expect(events.filter((e) => e.type === 'tool_result')[1]).toMatchObject({ why: '被忽略规则挡住' });
  });

  it('result 成功', () => {
    expect(events.at(-1)).toMatchObject({ type: 'result', ok: true });
  });

  it('result 失败带出报错原文', () => {
    const line =
      '{"type":"result","status":"error","error":{"type":"Error","message":"[API Error: API key not valid. Please pass a valid API key.]"},"stats":{"tool_calls":0}}';
    expect(parseGeminiLine(line)).toEqual({
      type: 'result',
      ok: false,
      error: '[API Error: API key not valid. Please pass a valid API key.]',
      toolCalls: 0,
    });
  });

  it('非 JSON 行(CLI 的启动告警)与残缺 JSON 一律忽略', () => {
    expect(parseGeminiLine('Warning: 256-color support not detected.')).toBeNull();
    expect(parseGeminiLine('{"type":"init"')).toBeNull();
    expect(parseGeminiLine('')).toBeNull();
  });
});

describe('gemini 只读约束', () => {
  it('策略文件拒绝退出计划模式与一切写入/执行/转派工具', () => {
    const policy = geminiReadonlyPolicy();
    // 实测:只开 plan 档时模型能调 exit_plan_mode 自己切到 YOLO,所以这一条绝不能漏
    for (const t of ['exit_plan_mode', 'run_shell_command', 'write_file', 'replace', 'invoke_agent']) {
      expect(GEMINI_DENIED_TOOLS).toContain(t);
      expect(policy).toContain(`toolName = "${t}"\ndecision = "deny"`);
    }
  });

  it('命令行固定带 plan 档与策略文件,调用方改不了', () => {
    const args = buildGeminiArgs({ prompt: '你好', policyFile: '/x/p.toml' });
    expect(args).toEqual(['-p', '你好', '-o', 'stream-json', '--approval-mode', 'plan', '--skip-trust', '--policy', '/x/p.toml']);
    expect(buildGeminiArgs({ prompt: 'p', policyFile: '/x/p.toml', resume: 'sid', model: 'm' }).slice(-4)).toEqual([
      '--resume',
      'sid',
      '--model',
      'm',
    ]);
  });
});

describe('gemini 报错分类与密钥文件', () => {
  it('认证类单列', () => {
    expect(classifyGeminiError('[API Error: API key not valid. Please pass a valid API key.]')).toBe('auth');
    expect(classifyGeminiError('request failed with status 401')).toBe('auth');
    expect(classifyGeminiError('Quota exceeded for model')).toBe('api');
    expect(classifyGeminiError('socket hang up')).toBe('api');
  });

  it('读得懂带 export / 引号 / 注释的 .env', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-genv-'));
    const file = path.join(dir, '.env');
    fs.writeFileSync(file, '# 注释\nexport GEMINI_API_KEY="abc=123"\nGOOGLE_GEMINI_BASE_URL=https://example.test/v1 # 行尾注释\n');
    expect(loadGeminiEnv(file)).toEqual({ GEMINI_API_KEY: 'abc=123', GOOGLE_GEMINI_BASE_URL: 'https://example.test/v1' });
    expect(loadGeminiEnv(path.join(dir, 'missing'))).toEqual({});
  });
});

describe('gemini 模型配置读取', () => {
  it('取默认模型与出现过的模型名;文件缺失或损坏时给空', async () => {
    const { readGeminiModels } = await import('../src/adapters/gemini-cli.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-gset-'));
    const file = path.join(dir, 'settings.json');
    fs.writeFileSync(file, JSON.stringify({ model: { name: 'gemini-4-argon' }, modelConfigs: { customAliases: { a: { modelConfig: { model: 'gemini-3.7-flash' } }, b: { modelConfig: { model: 'gemini-4-argon' } } } } }));
    expect(readGeminiModels(file)).toEqual({ defaultModel: 'gemini-4-argon', models: ['gemini-4-argon', 'gemini-3.7-flash'] });
    expect(readGeminiModels(path.join(dir, 'missing.json'))).toEqual({ defaultModel: null, models: [] });
    fs.writeFileSync(file, '{坏的');
    expect(readGeminiModels(file)).toEqual({ defaultModel: null, models: [] });
  });
});

describe('GeminiCliAdapter.run(假 CLI)', () => {
  let dir: string;
  let bin: string;
  let envFile: string;

  /** 假 gemini:把收到的参数与环境记到文件,再按 FAKE_MODE 吐事件流 */
  const FAKE = `#!/usr/bin/env node
const fs = require('fs');
fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify({
  argv: process.argv.slice(2), cwd: process.cwd(),
  key: process.env.GEMINI_API_KEY ?? null, dispatch: process.env.XUANJI_DISPATCH ?? null,
}));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const mode = process.env.FAKE_MODE;
console.error('Warning: 256-color support not detected.');
out({ type: 'init', session_id: 'sid-1', model: 'fake-model' });
if (mode === 'hang') { setInterval(() => {}, 1000); }
else if (mode === 'error') {
  out({ type: 'result', status: 'error', error: { message: 'API key not valid.' } });
} else if (mode === 'empty') {
  out({ type: 'result', status: 'success', stats: { tool_calls: 0 } });
} else {
  out({ type: 'message', role: 'assistant', content: '我先看看文件。', delta: true });
  out({ type: 'tool_use', tool_name: 'read_file', parameters: { file_path: '/p/a.ts' } });
  out({ type: 'tool_result', status: 'success' });
  out({ type: 'message', role: 'assistant', content: '最终', delta: true });
  out({ type: 'message', role: 'assistant', content: '答复', delta: true });
  out({ type: 'result', status: 'success', stats: { tool_calls: 1 } });
}
`;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-gemini-'));
    bin = path.join(dir, 'gemini');
    fs.writeFileSync(bin, FAKE, { mode: 0o755 });
    envFile = path.join(dir, 'gemini.env');
    fs.writeFileSync(envFile, 'GEMINI_API_KEY=from-home-env\n');
    process.env.FAKE_LOG = path.join(dir, 'log.json');
  });
  afterEach(() => {
    delete process.env.FAKE_LOG;
    delete process.env.FAKE_MODE;
    delete process.env.XUANJI_DISPATCH;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const adapter = () => new GeminiCliAdapter({ bin, policyDir: path.join(dir, 'policy'), envFile });
  const log = () => JSON.parse(fs.readFileSync(process.env.FAKE_LOG!, 'utf8')) as { argv: string[]; cwd: string; key: string; dispatch: string | null };

  it('成功:最终答复只取最后一次工具调用之后的文字,过程性文字留在 transcript', async () => {
    const seen: string[] = [];
    const r = await adapter().run({ cwd: dir, prompt: '问题', timeoutMs: 10_000, onEvent: (e) => seen.push(e.kind) });
    expect(r).toMatchObject({ status: 'ok', answer: '最终答复', sessionId: 'sid-1', model: 'fake-model', toolCalls: 1 });
    expect(r.transcript).toContain('我先看看文件。');
    expect(seen).toEqual(['init', 'text', 'tool', 'tool-result', 'text', 'text']);
  });

  it('子进程环境:注入 ~/.gemini/.env 的密钥,剥掉璇玑的内部标记,在项目目录里运行', async () => {
    process.env.XUANJI_DISPATCH = '1';
    await adapter().run({ cwd: dir, prompt: '问题', timeoutMs: 10_000 });
    const l = log();
    expect(l.key).toBe('from-home-env');
    expect(l.dispatch).toBeNull();
    expect(fs.realpathSync(l.cwd)).toBe(fs.realpathSync(dir));
  });

  it('只读参数与策略文件真的传给了 CLI,策略文件已落盘', async () => {
    await adapter().run({ cwd: dir, prompt: '问题', resume: 'old-sid', timeoutMs: 10_000 });
    const { argv } = log();
    expect(argv.slice(0, 2)).toEqual(['-p', '问题']);
    expect(argv).toContain('plan');
    const policyFile = argv[argv.indexOf('--policy') + 1]!;
    expect(fs.readFileSync(policyFile, 'utf8')).toBe(geminiReadonlyPolicy());
    expect(argv.slice(-2)).toEqual(['--resume', 'old-sid']);
  });

  it('CLI 报错 → failed,并按报错文案分类', async () => {
    process.env.FAKE_MODE = 'error';
    const r = await adapter().run({ cwd: dir, prompt: 'p', timeoutMs: 10_000 });
    expect(r).toMatchObject({ status: 'failed', failure: 'auth', message: 'API key not valid.' });
  });

  it('跑完但一个字没说 → failed/empty', async () => {
    process.env.FAKE_MODE = 'empty';
    const r = await adapter().run({ cwd: dir, prompt: 'p', timeoutMs: 10_000 });
    expect(r).toMatchObject({ status: 'failed', failure: 'empty' });
  });

  it('超时 → 杀掉进程并报 timeout', async () => {
    process.env.FAKE_MODE = 'hang';
    const r = await adapter().run({ cwd: dir, prompt: 'p', timeoutMs: 400 });
    expect(r).toMatchObject({ status: 'failed', failure: 'timeout', sessionId: 'sid-1' });
    expect(r.durationMs).toBeLessThan(5000);
  });

  it('中断信号 → aborted', async () => {
    process.env.FAKE_MODE = 'hang';
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 300);
    const r = await adapter().run({ cwd: dir, prompt: 'p', timeoutMs: 10_000, signal: ac.signal });
    expect(r.status).toBe('aborted');
  });

  it('找不到可执行文件 → 明确的失败而不是抛异常', async () => {
    const r = await new GeminiCliAdapter({ bin: path.join(dir, 'nope'), policyDir: dir, envFile }).run({ cwd: dir, prompt: 'p', timeoutMs: 1000 });
    expect(r).toMatchObject({ status: 'failed', failure: 'api', message: expect.stringContaining('找不到 gemini') });
  });
});
