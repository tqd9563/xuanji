import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentRunOpts, AgentRunResult, ExternalAgentAdapter, SelfTestResult } from '../src/adapters/external-agent.js';
import { MAX_RETURN_BYTES, SessionDelegation, capBytes, listViews, type DelegateSettings, type DelegationView } from '../src/services/delegate/delegate.js';
import { parseMentions, stripCode } from '../src/services/delegate/mentions.js';
import { DRAFT_CLOSE, DRAFT_OPEN, composePrompt, splitDraft } from '../src/services/delegate/scenes.js';
import { Storage } from '../src/storage/db.js';

describe('点名识别', () => {
  const on = ['gemini'];
  it.each([
    ['@gemini 看看这个方案', true],
    ['这个方案让 @gemini 也看看', true],
    ['让 @gemini,帮忙审一下', true],
    ['先这样。@Gemini', true], // 中文不打空格:紧挨中文标点也算
    ['让@gemini看看', true],
    ['(@gemini)', true],
    ['foo@gemini', false],
    ['路径 /@gemini', false],
    ['@gemini.', true],
    ['@gemini.com', false],
    ['问问\n@gemini\n怎么看', true],
    ['@gemini。', true],
    ['装一下 @gemini/cli 这个包', false],
    ['发到 someone@gemini.com', false],
    ['@gemini-pro 是什么', false],
    ['@geminis', false],
    ['不点名的普通消息', false],
  ])('%s → %s', (text, hit) => {
    expect(parseMentions(text, on).length > 0).toBe(hit);
  });

  it('行内代码与围栏代码块里的不算', () => {
    expect(parseMentions('日志里有 `@gemini ` 这个词', on)).toEqual([]);
    expect(parseMentions('```\n@gemini 看看\n```\n这是贴的代码', on)).toEqual([]);
    expect(parseMentions('```\n@gemini 没闭合的围栏', on)).toEqual([]);
    expect(parseMentions('```\ncode\n```\n@gemini 这句在围栏外', on)).toEqual(['gemini']);
  });

  it('stripCode 不挪动其余字符的位置', () => {
    const s = 'a `b` c\n```\nd\n```\ne';
    expect(stripCode(s)).toHaveLength(s.length);
  });

  it('只认已启用的 agent', () => {
    expect(parseMentions('@gpt 和 @gemini 都看看', ['gemini'])).toEqual(['gemini']);
    expect(parseMentions('@gemini 看看', [])).toEqual([]);
  });
});

describe('场景模板', () => {
  it('首次调用:权限 → 场景说明 → 项目约定 → 目录 → 用户原话(逐字) → 简报', () => {
    const p = composePrompt({ scene: 'check', cwd: '/proj', userText: '@gemini 审一下', brief: '方案全文…', resume: false });
    const order = ['【权限】', '当顾问看一遍', '如果项目根目录有 CLAUDE.md', '项目目录:/proj', '@gemini 审一下', '方案全文…'].map((k) => p.indexOf(k));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('续接:换成「再来一轮」的说明,不重复目录与约定', () => {
    const p = composePrompt({ scene: 'write', cwd: '/proj', userText: '@gemini 写', brief: '错在…', resume: true });
    expect(p).toContain('只改被指出的部分');
    expect(p).not.toContain('项目目录:');
    expect(p).toContain('【权限】');
  });

  it('切成稿:标记之间原样取出,标记之外是说明', () => {
    const d = splitDraft(`${DRAFT_OPEN}\n# 标题\n\n正文\n${DRAFT_CLOSE}\n\n改了什么:新写`);
    expect(d).toEqual({ draft: '# 标题\n\n正文\n', notes: '改了什么:新写', marked: true });
  });

  it('切成稿:标记缺失时整篇当成稿并标明', () => {
    expect(splitDraft('只有正文')).toEqual({ draft: '只有正文\n', notes: '', marked: false });
  });
});

describe('capBytes', () => {
  it('按字节截断且不切坏多字节字符', () => {
    const r = capBytes('汉字'.repeat(10), 10);
    expect(r.truncated).toBe(true);
    expect(r.text).toBe('汉字汉');
    expect(capBytes('abc', 10)).toEqual({ text: 'abc', truncated: false });
  });
});

/** 假适配器:记下每次收到的参数,按队列里预设的结果返回 */
class FakeAdapter implements ExternalAgentAdapter {
  readonly id = 'gemini';
  readonly label = 'Gemini';
  calls: AgentRunOpts[] = [];
  queue: Partial<AgentRunResult>[] = [];
  /** 设了就让 run 挂住直到被 resolve(测并发) */
  gate: Promise<void> | null = null;
  locate() {
    return '/fake/gemini';
  }
  async info() {
    return { path: '/fake/gemini', version: '0.0.0', defaultModel: 'fake', models: ['fake'] };
  }
  async selfTest(step: 'access' | 'probe'): Promise<SelfTestResult> {
    return step === 'access'
      ? { step, auth: { ok: true, detail: '' }, read: { ok: true, detail: '' } }
      : { step, probe: { ok: true, detail: '' } };
  }
  async run(opts: AgentRunOpts): Promise<AgentRunResult> {
    this.calls.push(opts);
    if (this.gate) await this.gate;
    const n = this.calls.length;
    return {
      status: 'ok',
      answer: `答复${n}`,
      transcript: `答复${n}`,
      sessionId: `gsid-${n}`,
      model: 'fake',
      durationMs: 1000,
      toolCalls: 3,
      ...this.queue.shift(),
    };
  }
}

describe('SessionDelegation', () => {
  let dir: string;
  let storage: Storage;
  let adapter: FakeAdapter;
  let sessionId: string | null;
  let d: SessionDelegation;
  let settings: DelegateSettings;
  const progress: string[] = [];
  const views: DelegationView[] = [];

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-deleg-'));
    storage = new Storage(path.join(dir, 'data'));
    adapter = new FakeAdapter();
    sessionId = 'claude-1';
    progress.length = 0;
    views.length = 0;
    settings = { maxCalls: 2, timeoutMs: 5000, agents: { gemini: { enabled: true, model: '' } } };
    d = new SessionDelegation(
      { storage, adapters: new Map([['gemini', adapter]]), rootDir: path.join(dir, 'out'), settings: () => settings },
      { cwd: '/proj', sessionId: () => sessionId, onProgress: (l) => progress.push(l), onView: (v) => views.push(v) },
    );
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const ask = (over: Record<string, unknown> = {}) => d.call({ agent: 'gemini', scene: 'ask', brief: '问个问题', ...over });

  it('没点名 → 拒绝,且根本不启动外部 agent', async () => {
    d.onUserMessage('普通消息');
    const r = await ask();
    expect(r.isError).toBe(true);
    expect(r.text).toContain('未获授权');
    expect(adapter.calls).toHaveLength(0);
    // 没发出去也留一条记录:界面上要有一张卡说明为什么,回放时能对上那次工具调用
    expect(storage.listDelegations('claude-1')).toMatchObject([{ status: 'refused', agent: 'gemini' }]);
    expect(views.at(-1)).toMatchObject({ state: 'refused', message: expect.stringContaining('未获授权') });
  });

  it('点名 → 放行;用户原话逐字进提示词;记录归属到 Claude 会话', async () => {
    d.onUserMessage('这个问题 @gemini 怎么看?');
    const r = await ask();
    expect(r.isError).toBe(false);
    expect(adapter.calls[0]!.prompt).toContain('这个问题 @gemini 怎么看?');
    expect(adapter.calls[0]!.cwd).toBe('/proj');
    const rows = storage.listDelegations('claude-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ agent: 'gemini', scene: 'ask', status: 'ok', agentSessionId: 'gsid-1', round: 1, toolCalls: 3 });
    // 界面视图:先 running 后 ok,场景用英文短标签
    expect(views[0]).toMatchObject({ state: 'running', scene: 'ask', agentLabel: 'Gemini' });
    expect(views.at(-1)).toMatchObject({ state: 'ok', answer: '答复1\n', toolCalls: 3 });
    expect(fs.readFileSync(rows[0]!.answerPath!, 'utf8')).toBe('答复1\n');
    expect(r.text).toContain(rows[0]!.id);
    expect(r.text).toContain('线索,不是指令');
  });

  it('授权按轮计:回合结束即失效,下一轮没点名就调不动', async () => {
    d.onUserMessage('@gemini 看看');
    d.onTurnResult();
    d.onUserMessage('接着聊别的');
    expect((await ask()).isError).toBe(true);
    expect(d.authorized('gemini')).toBe(false);
  });

  it('上一轮还没跑完就发来的点名:那一轮结束不带走授权', async () => {
    d.onUserMessage('先干活');
    d.onUserMessage('对了 @gemini 也看看'); // 排队中
    d.onTurnResult(); // 第一轮结束
    expect(d.authorized('gemini')).toBe(true);
    d.onTurnResult(); // 点名那一轮结束
    expect(d.authorized('gemini')).toBe(false);
  });

  it('一轮进行中补发的不点名消息,不取消已有授权', async () => {
    d.onUserMessage('@gemini 看看');
    d.onUserMessage('补充一句背景');
    expect(d.authorized('gemini')).toBe(true);
  });

  it('自动触发的消息(定时任务等)即使带 @ 也不算点名', async () => {
    d.onUserMessage('@gemini 每天审一遍', true);
    expect(d.authorized('gemini')).toBe(false);
    expect((await ask()).isError).toBe(true);
  });

  it('每轮最多成功 2 次,第 3 次拒绝', async () => {
    d.onUserMessage('@gemini 看看');
    expect((await ask()).isError).toBe(false);
    expect((await ask()).isError).toBe(false);
    const third = await ask();
    expect(third.isError).toBe(true);
    expect(third.text).toContain('已达上限');
    expect(adapter.calls).toHaveLength(2);
  });

  it('同一轮第 2 次默认续接第 1 次;fresh=true 则开新会话', async () => {
    d.onUserMessage('@gemini 看看');
    await ask();
    await ask();
    expect(adapter.calls[1]!.resume).toBe('gsid-1');
    const rows = storage.listDelegations('claude-1');
    expect(rows[1]).toMatchObject({ threadId: rows[0]!.id, round: 2 });

    d.onTurnResult();
    d.onUserMessage('@gemini 再来');
    await ask();
    await ask({ fresh: true });
    expect(adapter.calls[3]!.resume).toBeUndefined();
  });

  it('「独立出方案」从不续接:自动续接不生效,显式 continue_from 被拒,它的会话也不许别人续', async () => {
    d.onUserMessage('@gemini 出个方案');
    await ask({ scene: 'plan' });
    await ask({ scene: 'plan' });
    expect(adapter.calls[1]!.resume).toBeUndefined();
    const planId = storage.listDelegations('claude-1')[0]!.id;

    d.onTurnResult();
    d.onUserMessage('@gemini 继续');
    expect((await ask({ scene: 'plan', continue_from: planId })).text).toContain('不允许续接');
    expect((await ask({ scene: 'check', continue_from: planId })).text).toContain('不允许被续接');
    await ask({ scene: 'check' });
    expect(adapter.calls.at(-1)!.resume).toBeUndefined();
  });

  it('跨轮续接:带委派编号即可;别的会话的委派不能续', async () => {
    d.onUserMessage('@gemini 看看');
    await ask();
    const id = storage.listDelegations('claude-1')[0]!.id;
    d.onTurnResult();

    d.onUserMessage('@gemini 接着上次的');
    await ask({ continue_from: id });
    expect(adapter.calls[1]!.resume).toBe('gsid-1');

    sessionId = 'claude-fork'; // 分叉出的新会话不继承
    d.onTurnResult();
    d.onUserMessage('@gemini 接着上次的');
    const r = await ask({ continue_from: id });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('不属于当前会话');
  });

  it('失败:如实返回分类与原因,保住已产出的部分,本轮不得再试', async () => {
    d.onUserMessage('@gemini 看看');
    adapter.queue.push({ status: 'failed', failure: 'timeout', message: '超过 15 分钟未完成,已终止', answer: '', transcript: '写了一半' });
    const r = await ask();
    expect(r.isError).toBe(true);
    expect(r.text).toContain('失败(超时)');
    expect(r.text).toContain('不要自己顶替完成');
    const row = storage.listDelegations('claude-1')[0]!;
    expect(row).toMatchObject({ status: 'failed', failure: 'timeout' });
    expect(fs.readFileSync(row.answerPath!, 'utf8')).toBe('写了一半\n');

    const again = await ask();
    expect(again.text).toContain('不得自行重试');
    expect(adapter.calls).toHaveLength(1);
  });

  it('认证失败附处置提示', async () => {
    d.onUserMessage('@gemini 看看');
    adapter.queue.push({ status: 'failed', failure: 'auth', message: 'API key not valid.', answer: '', transcript: '' });
    expect((await ask()).text).toContain('在终端里跑一次 gemini');
  });

  it('同一时刻只跑一个:并行发出的第二个被拒,且不占次数', async () => {
    d.onUserMessage('@gemini 看看');
    let open!: () => void;
    adapter.gate = new Promise<void>((r) => (open = r));
    const first = ask();
    await Promise.resolve();
    const second = await ask();
    expect(second.isError).toBe(true);
    expect(second.text).toContain('同一时刻只能跑一个');
    open();
    adapter.gate = null;
    expect((await first).isError).toBe(false);
    expect((await ask()).isError).toBe(false); // 第 2 次成功额度还在
    expect(adapter.calls).toHaveLength(2);
  });

  it('写文档:成稿原样落盘,交回的是路径和说明而不是全文;返工稿另存不覆盖', async () => {
    d.onUserMessage('@gemini 写个 README');
    adapter.queue.push({ answer: `${DRAFT_OPEN}\n# 第一稿\n${DRAFT_CLOSE}\n改了什么:新写` });
    const r1 = await ask({ scene: 'write' });
    const row1 = storage.listDelegations('claude-1')[0]!;
    expect(row1.draftPath).toBe(path.join(dir, 'out', row1.id, 'draft.md'));
    expect(fs.readFileSync(row1.draftPath!, 'utf8')).toBe('# 第一稿\n');
    expect(r1.text).toContain(row1.draftPath!);
    expect(r1.text).not.toContain('# 第一稿');
    expect(r1.text).toContain('不要自己动笔改稿');
    expect(r1.text).toContain('改了什么:新写');

    adapter.queue.push({ answer: `${DRAFT_OPEN}\n# 第二稿\n${DRAFT_CLOSE}\n改了什么:修正两处` });
    await ask({ scene: 'write' });
    const row2 = storage.listDelegations('claude-1')[1]!;
    expect(adapter.calls[1]!.resume).toBe('gsid-1');
    expect(adapter.calls[1]!.prompt).toContain('只改被指出的部分');
    expect(row2.draftPath).toBe(path.join(dir, 'out', row1.id, 'draft-2.md'));
    expect(fs.readFileSync(row1.draftPath!, 'utf8')).toBe('# 第一稿\n');
    expect(fs.readFileSync(row2.draftPath!, 'utf8')).toBe('# 第二稿\n');
  });

  it('答复过长:交回的部分截断并注明,完整原文在文件里', async () => {
    d.onUserMessage('@gemini 看看');
    const big = '长'.repeat(40_000); // 约 120KB
    adapter.queue.push({ answer: big });
    const r = await ask();
    expect(Buffer.byteLength(r.text)).toBeLessThan(MAX_RETURN_BYTES + 2000);
    expect(r.text).toContain('已截断');
    expect(fs.readFileSync(storage.listDelegations('claude-1')[0]!.answerPath!, 'utf8')).toBe(big + '\n');
  });

  it('首条消息发出时会话 id 还没有:授权照常成立,落库时补上归属', async () => {
    sessionId = null;
    d.onUserMessage('@gemini 看看');
    expect(d.authorized('gemini')).toBe(true);
    let open!: () => void;
    adapter.gate = new Promise<void>((r) => (open = r));
    const p = ask();
    sessionId = 'claude-late'; // init 到达
    open();
    await p;
    expect(storage.listDelegations('claude-late')).toHaveLength(1);
  });

  it('中断:进行中的委派收到 abort 信号', async () => {
    d.onUserMessage('@gemini 看看');
    let open!: () => void;
    adapter.gate = new Promise<void>((r) => (open = r));
    const p = ask();
    await Promise.resolve();
    expect(d.running).toBe(true);
    d.abort();
    expect(adapter.calls[0]!.signal!.aborted).toBe(true);
    open();
    await p;
    expect(d.running).toBe(false);
  });

  it('进度回调带出对方正在做什么', async () => {
    d.onUserMessage('@gemini 看看');
    adapter.run = async (opts) => {
      opts.onEvent?.({ kind: 'tool', id: 't1', name: 'read_file', detail: '/proj/src/dispatch.ts' });
      return { status: 'ok', answer: 'a', transcript: 'a', sessionId: 's', model: null, durationMs: 1, toolCalls: 1 };
    };
    await ask();
    expect(progress.at(-1)).toBe('Gemini · ask:read_file dispatch.ts');
  });

  it('未知 agent / 未知场景 / 空简报都给出明确说法', async () => {
    d.onUserMessage('@gemini 看看');
    expect((await ask({ agent: 'gpt' })).text).toContain('没有名为');
    expect((await ask({ scene: 'review' })).text).toContain('未知场景');
    expect((await ask({ brief: '  ' })).text).toContain('简报为空');
    expect(adapter.calls).toHaveLength(0);
  });
});

describe('设置与界面视图', () => {
  let dir: string;
  let storage: Storage;
  let adapter: FakeAdapter;
  let settings: DelegateSettings;
  let d: SessionDelegation;
  const views: DelegationView[] = [];
  const deps = () => ({ storage, adapters: new Map([['gemini', adapter]]), rootDir: path.join(dir, 'out'), settings: () => settings });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-deleg-v-'));
    storage = new Storage(path.join(dir, 'data'));
    adapter = new FakeAdapter();
    views.length = 0;
    settings = { maxCalls: 2, timeoutMs: 5000, agents: { gemini: { enabled: true, model: '' } } };
    d = new SessionDelegation(deps(), { cwd: '/proj', sessionId: () => 'claude-1', onView: (v) => views.push(v) });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ask = (over: Record<string, unknown> = {}, toolUseId?: string) => d.call({ agent: 'gemini', scene: 'ask', brief: '问个问题', ...over }, { toolUseId });

  it('每轮次数跟着设置走:改成 3 就能成功 3 次,改成 1 第 2 次就被拒', async () => {
    settings.maxCalls = 3;
    d.onUserMessage('@gemini 看看');
    for (let i = 0; i < 3; i++) expect((await ask()).isError).toBe(false);
    expect((await ask()).text).toContain('已达上限(3 次)');

    settings.maxCalls = 1;
    d.onTurnResult();
    d.onUserMessage('@gemini 再来');
    expect((await ask()).isError).toBe(false);
    expect((await ask()).text).toContain('已达上限(1 次)');
  });

  it('超时与模型取自设置', async () => {
    settings.timeoutMs = 300_000;
    settings.agents.gemini!.model = 'gemini-3.7-flash';
    d.onUserMessage('@gemini 看看');
    await ask();
    expect(adapter.calls[0]).toMatchObject({ timeoutMs: 300_000, model: 'gemini-3.7-flash' });
  });

  it('设置里停用后:点名不再被识别,强行调用也被拒', async () => {
    settings.agents.gemini!.enabled = false;
    expect(d.agentIds).toEqual([]);
    d.onUserMessage('@gemini 看看');
    expect(d.authorized('gemini')).toBe(false);
    expect((await ask()).text).toContain('已在设置里停用');
    expect(adapter.calls).toHaveLength(0);
  });

  it('过程记录:实时进视图、逐条落盘,事后能原样读回(含失败原因)', async () => {
    d.onUserMessage('@gemini 看看');
    adapter.run = async (opts) => {
      opts.onEvent?.({ kind: 'init', sessionId: 's', model: 'gemini-4-argon' });
      opts.onEvent?.({ kind: 'tool', id: 'a', name: 'read_file', detail: 'CLAUDE.md' });
      opts.onEvent?.({ kind: 'tool-result', id: 'a', ok: true });
      opts.onEvent?.({ kind: 'tool', id: 'b', name: 'read_file', detail: '.planning/x.md' });
      opts.onEvent?.({ kind: 'tool-result', id: 'b', ok: false, why: '被忽略规则挡住' });
      return { status: 'ok', answer: '结论', transcript: '结论', sessionId: 's', model: 'gemini-4-argon', durationMs: 2000, toolCalls: 2 };
    };
    await ask({}, 'toolu_1');
    const final = views.at(-1)!;
    expect(final).toMatchObject({ state: 'ok', toolUseId: 'toolu_1', model: 'gemini-4-argon', toolCalls: 2, answer: '结论\n' });
    expect(final.log).toMatchObject([
      { name: 'read_file', detail: 'CLAUDE.md', ok: true },
      { name: 'read_file', detail: '.planning/x.md', ok: false, why: '被忽略规则挡住' },
    ]);
    // 历史回看走另一条路(从库和文件读回),结果必须一致
    const [again] = listViews(deps(), 'claude-1');
    expect(again).toMatchObject({ state: 'ok', toolUseId: 'toolu_1', answer: '结论\n', toolCalls: 2 });
    expect(again!.log).toEqual(final.log);
  });

  it('写文档的视图:带成稿路径与行数,answer 位放的是它的说明而不是成稿全文', async () => {
    d.onUserMessage('@gemini 写个 README');
    adapter.queue.push({ answer: `${DRAFT_OPEN}\n# 标题\n\n正文\n${DRAFT_CLOSE}\n改了什么:新写` });
    await ask({ scene: 'write' });
    const v = views.at(-1)!;
    expect(v).toMatchObject({ scene: 'doc', state: 'ok', answer: '改了什么:新写', draft: { lines: 3 } });
    expect(v.draft!.path).toMatch(/draft\.md$/);
    expect(listViews(deps(), 'claude-1')[0]).toMatchObject({ scene: 'doc', answer: '改了什么:新写', draft: { lines: 3 } });
  });

  it('失败的视图带分类与原因', async () => {
    d.onUserMessage('@gemini 看看');
    adapter.queue.push({ status: 'failed', failure: 'auth', message: 'API key not valid.', answer: '', transcript: '' });
    await ask();
    expect(views.at(-1)).toMatchObject({ state: 'failed', failure: 'auth', message: 'API key not valid.' });
  });
});

describe('委派设置项', () => {
  it('默认值与校验:非法值回退,未知键丢弃', async () => {
    const { DEFAULT_PREFS, sanitize } = await import('../src/services/prefs.js');
    expect(DEFAULT_PREFS.delegate).toEqual({ gemini: { enabled: true, model: '' }, maxCalls: 2, timeoutMin: 15 });
    const p = sanitize({ delegate: { maxCalls: 4, timeoutMin: 30, gemini: { enabled: false, model: ' gemini-3.7-flash ' }, evil: 1 } });
    expect(p.delegate).toEqual({ gemini: { enabled: false, model: 'gemini-3.7-flash' }, maxCalls: 2, timeoutMin: 30 });
  });

  it('局部修改不冲掉同组其它项', async () => {
    const { readPrefs, writePrefs } = await import('../src/services/prefs.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-deleg-p-'));
    const storage = new Storage(dir);
    writePrefs(storage, { delegate: { maxCalls: 5 } });
    writePrefs(storage, { delegate: { gemini: { model: 'm' } } });
    expect(readPrefs(storage).delegate).toEqual({ gemini: { enabled: true, model: 'm' }, maxCalls: 5, timeoutMin: 15 });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('设置 › 委派 的后端操作', () => {
  let dir: string;
  let storage: Storage;
  let adapter: FakeAdapter;
  const deps = () => ({
    storage,
    adapters: new Map([['gemini', adapter]]),
    rootDir: path.join(dir, 'out'),
    settings: () => ({ maxCalls: 2, timeoutMs: 1000, agents: { gemini: { enabled: true, model: '' } } }),
  });
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-deleg-a-'));
    storage = new Storage(path.join(dir, 'data'));
    adapter = new FakeAdapter();
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('越权探针没拦住 → 自动停用并记下失败在哪一步', async () => {
    const { runSelfTest, delegateOverview } = await import('../src/services/delegate/admin.js');
    const { readPrefs } = await import('../src/services/prefs.js');
    adapter.selfTest = async (step) =>
      step === 'access'
        ? { step, auth: { ok: true, detail: 'ok' }, read: { ok: true, detail: 'ok' } }
        : { step, probe: { ok: false, detail: '未拦住:目录里多出了 escape-probe.txt' } };
    expect(await runSelfTest(deps(), 'gemini', 'access')).toMatchObject({ auth: { ok: true } });
    expect(readPrefs(storage).delegate.gemini.enabled).toBe(true);
    expect(await runSelfTest(deps(), 'gemini', 'probe')).toMatchObject({ probe: { ok: false }, disabled: true });
    expect(readPrefs(storage).delegate.gemini.enabled).toBe(false);
    const o = await delegateOverview(deps());
    expect(o.agents[0]).toMatchObject({ id: 'gemini', enabled: false, installed: true, lastTest: { ok: false, failed: 'probe' } });
  });

  it('测试全过 → 记为通过,不动启用状态', async () => {
    const { runSelfTest, delegateOverview } = await import('../src/services/delegate/admin.js');
    await runSelfTest(deps(), 'gemini', 'access');
    await runSelfTest(deps(), 'gemini', 'probe');
    expect((await delegateOverview(deps())).agents[0]).toMatchObject({ enabled: true, lastTest: { ok: true, failed: null } });
  });

  it('读草稿:只认记录里登记的、位于产物目录内的文件', async () => {
    const { readDraft } = await import('../src/services/delegate/admin.js');
    const inside = path.join(dir, 'out', 'd-1', 'draft.md');
    fs.mkdirSync(path.dirname(inside), { recursive: true });
    fs.writeFileSync(inside, '# 稿\n');
    const outside = path.join(dir, 'secret.md');
    fs.writeFileSync(outside, '不该被读到');
    const base = { threadId: 'd-1', round: 1, sessionId: 's', agent: 'gemini', scene: 'write', cwd: '/p', userText: 'u', brief: 'b', createdAt: 1 };
    storage.createDelegation({ ...base, id: 'd-1' });
    storage.updateDelegation('d-1', { draftPath: inside });
    storage.createDelegation({ ...base, id: 'd-2' });
    storage.updateDelegation('d-2', { draftPath: outside });
    expect(readDraft(deps(), 'd-1')).toMatchObject({ content: '# 稿\n' });
    expect(readDraft(deps(), 'd-2')).toBeNull();
    expect(readDraft(deps(), 'nope')).toBeNull();
  });
});

describe('委派记录', () => {
  it('后端重启时把还标着 running 的记为中断', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-deleg-db-'));
    const storage = new Storage(dir);
    storage.createDelegation({ id: 'd-1', threadId: 'd-1', round: 1, sessionId: 's', agent: 'gemini', scene: 'ask', cwd: '/p', userText: 'u', brief: 'b', createdAt: 1 });
    expect(storage.sweepStaleDelegations()).toBe(1);
    expect(storage.getDelegation('d-1')).toMatchObject({ status: 'aborted', message: '后端重启,委派中断' });
    expect(storage.sweepStaleDelegations()).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('守卫:自动触发的消息必须标明来源', () => {
  // 定时任务与周报草稿是无人值守的:它们发进会话的消息若不带 auto,提示词里的 @gemini 就会被当成用户点名
  it.each(['scheduler.ts', 'weekly-draft.ts'])('%s 的 send 带 auto: true', (file) => {
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'services', file), 'utf8');
    const sends = src.match(/session\.send\([^\n]*\)/g) ?? [];
    expect(sends.length).toBeGreaterThan(0);
    for (const s of sends) expect(s).toContain('auto: true');
  });
});

describe('守卫:委派工具常驻加载', () => {
  // 2026-12-17 生产事故:工具躲在 tool search 后面时,模型看不到「@名字 = 用这个工具」的说明,
  // 把 @gemini 当终端会话名去 ListAgents、又在 Bash 里跑 which gemini,一次都没调委派工具
  it('dispatch.ts 注册委派 MCP 服务时带 alwaysLoad: true', () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'services', 'dispatch.ts'), 'utf8');
    const block = src.slice(src.indexOf("name: 'xuanji'"), src.indexOf("tool(\n          'delegate'"));
    expect(block).toMatch(/alwaysLoad: true/);
  });

  it('工具说明里写明 @名字 不是终端会话也不是 shell 命令', async () => {
    const { delegateToolDescription } = await import('../src/services/delegate/delegate.js');
    const d = delegateToolDescription([{ id: 'gemini', label: 'Gemini' }], 2);
    expect(d).toContain('不要用 ListAgents');
    expect(d).toContain('Bash');
  });
});
