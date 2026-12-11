import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

/** 派发通道打桩:只看 scheduler 传给 createDispatch 的选项 */
const { created } = vi.hoisted(() => ({ created: [] as Record<string, unknown>[] }));
vi.mock('../src/services/dispatch.js', () => ({
  createDispatch: vi.fn((_s: unknown, opts: Record<string, unknown>) => {
    created.push(opts);
    return { subscribe: () => () => {}, send: () => {} };
  }),
}));
vi.mock('../src/adapters/notify.js', () => ({ notifyMac: vi.fn() }));

const { Storage } = await import('../src/storage/db.js');
const { SchedulerService } = await import('../src/services/scheduler.js');
const { reminderCard } = await import('../src/services/lark/cards.js');
const { parseProfileList, parseUserOpenId } = await import('../src/adapters/lark-cli.js');
const { NotifyBotService, CENTER_BOT_ID, classifyVerifyError } = await import('../src/services/lark/notify-bots.js');
const { notifyDispatchOpts, notifyHandler, NOTIFY_TOOL_FQN } = await import('../src/services/lark/notify-tool.js');
type NotifyDeps = import('../src/services/lark/notify-bots.js').NotifyDeps;

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-nb-'));
const OWNER = { openId: 'ou_owner', chatId: 'oc_owner', boundAt: 1 };

function fakeDeps(over: Partial<NotifyDeps> = {}) {
  const deps = {
    botInfo: vi.fn(async (profile?: string) => ({ ok: true, data: { app_name: profile === 'xuanji' ? '璇玑' : '傻梨', open_id: 'ou_bot', activate_status: 2, avatar_url: `https://img/${profile}` } })),
    listProfiles: vi.fn(async () => [{ name: 'xuanji', appId: 'cli_center' }, { name: 'cli_shali', appId: 'cli_shali', user: '某人' }]),
    addProfile: vi.fn(async () => ({ ok: true })),
    removeProfile: vi.fn(async () => ({ ok: true })),
    userOpenId: vi.fn(async (profile: string) => (profile === 'cli_shali' ? 'ou_cli_user' : null)),
    sendCardAs: vi.fn(async () => ({ ok: true, data: { message_id: 'om_1' } })),
    sendMarkdownAs: vi.fn(async () => ({ ok: true, data: { message_id: 'om_2' } })),
    consumeFor: vi.fn((..._a: unknown[]) => ({ stop: vi.fn() })),
  };
  // 覆盖项不改变返回类型:各用例仍按 vi.fn 取 mock 记录
  return Object.assign(deps, over as object) as typeof deps;
}

function setup(over: Partial<NotifyDeps> = {}, owner = true) {
  const storage = new Storage(tmpDir());
  if (owner) storage.setMeta('lark.owner', JSON.stringify(OWNER));
  const deps = fakeDeps(over);
  return { storage, deps, svc: new NotifyBotService(storage, deps as unknown as NotifyDeps) };
}

afterEach(() => {
  created.length = 0;
  vi.clearAllMocks();
});

describe('reminderCard(agent 发出的提醒卡)', () => {
  it('header 只有 title + template,body 只有一个 markdown 元素', () => {
    const c = reminderCard('flomo 笔记数提醒', 'warn', '今天只记了 **3** 条') as {
      schema: string;
      header: Record<string, unknown>;
      body: { elements: Record<string, unknown>[] };
    };
    expect(c.schema).toBe('2.0');
    expect(Object.keys(c.header).sort()).toEqual(['template', 'title']);
    expect(c.header.title).toEqual({ tag: 'plain_text', content: 'flomo 笔记数提醒' });
    expect(c.header.template).toBe('orange');
    expect(c.body.elements).toEqual([{ tag: 'markdown', content: '今天只记了 **3** 条' }]);
    expect(JSON.stringify(c)).not.toMatch(/button|text_tag|subtitle|notation/);
  });

  it('级别 → 顶色:info 蓝 / warn 橙 / error 红', () => {
    const tpl = (l: 'info' | 'warn' | 'error') => (reminderCard('t', l, 'x') as { header: { template: string } }).header.template;
    expect([tpl('info'), tpl('warn'), tpl('error')]).toEqual(['blue', 'orange', 'red']);
  });
});

describe('lark-cli 输出解析', () => {
  it('profile list 是数组;user 仅在登录过时有', () => {
    const out = JSON.stringify([
      { name: 'cli_a', appId: 'cli_a', user: '张三', active: true },
      { name: 'xuanji', appId: 'cli_b', active: false },
    ]);
    expect(parseProfileList(out)).toEqual([
      { name: 'cli_a', appId: 'cli_a', user: '张三' },
      { name: 'xuanji', appId: 'cli_b' },
    ]);
    expect(parseProfileList('not json')).toEqual([]);
  });

  it('auth status:取用户登录身份的 open_id;未登录为 null', () => {
    expect(parseUserOpenId(JSON.stringify({ identities: { user: { status: 'ready', openId: 'ou_x' } } }))).toBe('ou_x');
    expect(parseUserOpenId(JSON.stringify({ identities: { user: { status: 'missing' } } }))).toBeNull();
  });

  it('验证失败分类:密钥类 / 机器人能力', () => {
    expect(classifyVerifyError({ ok: false, error: 'The client secret is invalid.', errorType: 'config/invalid_client' })).toBe('secret');
    expect(classifyVerifyError({ ok: false, error: 'The specified app does not exist.' })).toBe('secret');
    expect(classifyVerifyError({ ok: false, error: 'bot ability is not activated' })).toBe('nobot');
    expect(classifyVerifyError({ ok: false, error: 'network down' })).toBe('other');
  });
});

describe('NotifyBotService:列表与 meta 存储', () => {
  it('璇玑永远在列表里,接收人取飞书中控 owner;默认即璇玑', async () => {
    const { svc } = setup();
    const l = await svc.list();
    expect(l.defaultId).toBe(CENTER_BOT_ID);
    expect(l.bots).toHaveLength(1);
    expect(l.bots[0]).toMatchObject({ id: 'xuanji', name: '璇玑', appId: 'cli_center', center: true, isDefault: true, ready: true, avatar: 'https://img/xuanji' });
    expect(l.bots[0]!.recipient).toEqual({ openId: 'ou_owner', source: 'center' });
  });

  it('飞书中控未绑定时璇玑未就绪', async () => {
    const { svc } = setup({}, false);
    expect((await svc.list()).bots[0]!.ready).toBe(false);
  });

  it('添加:复用 lark-cli 已有配置档(不需要密钥、不新建),接收人取登录身份;落在 meta 独立键', async () => {
    const { svc, deps, storage } = setup();
    const v = await svc.verify('cli_shali');
    expect(v).toMatchObject({ ok: true, name: '傻梨', reused: true, profile: 'cli_shali' });
    expect(deps.addProfile).not.toHaveBeenCalled();
    const bot = await svc.add('cli_shali');
    expect(bot).toMatchObject({ id: 'cli_shali', ready: true, recipient: { openId: 'ou_cli_user', source: 'cli' } });
    const raw = JSON.parse(storage.getMeta('lark.notifyBots')!) as Record<string, unknown>[];
    expect(raw).toHaveLength(1);
    expect(raw[0]).toMatchObject({ id: 'cli_shali', profile: 'cli_shali', ownsProfile: false });
    expect(JSON.stringify(raw)).not.toMatch(/secret/i);
    // 重启(新实例)后仍在
    expect(new NotifyBotService(storage, deps as unknown as NotifyDeps).snapshot().bots.map((b) => b.id)).toEqual(['xuanji', 'cli_shali']);
  });

  it('添加:新应用要密钥,经 addProfile 交给 lark-cli;没登录身份 → 未绑定', async () => {
    const { svc, deps, storage } = setup();
    expect(await svc.verify('cli_new')).toMatchObject({ ok: false, code: 'needSecret' });
    const v = await svc.verify('cli_new', 's3cret');
    expect(v).toMatchObject({ ok: true, reused: false });
    expect(deps.addProfile).toHaveBeenCalledWith('cli_new', 'cli_new', 's3cret');
    const bot = await svc.add('cli_new');
    expect(bot.ready).toBe(false);
    expect(storage.getMeta('lark.notifyBots')).not.toContain('s3cret');
  });

  it('验证失败:密钥错误时删掉刚建的配置档;重复添加报 dup', async () => {
    const { svc, deps } = setup({
      botInfo: vi.fn(async (p?: string) =>
        p === 'cli_bad' ? { ok: false, error: 'The client secret is invalid.', errorType: 'config/invalid_client' } : { ok: true, data: { app_name: '璇玑', open_id: 'o', activate_status: 2 } },
      ) as never,
    });
    expect(await svc.verify('cli_bad', 'x')).toMatchObject({ ok: false, code: 'secret' });
    expect(deps.removeProfile).toHaveBeenCalledWith('cli_bad');
    expect(await svc.verify('cli_center', 'x')).toMatchObject({ ok: false, code: 'dup' });
    await expect(svc.add('cli_bad')).rejects.toThrow('请先验证');
  });

  it('取消验证:只删璇玑自己建的配置档', async () => {
    const { svc, deps } = setup();
    await svc.verify('cli_shali');
    await svc.discard('cli_shali');
    expect(deps.removeProfile).not.toHaveBeenCalled();
    await svc.verify('cli_new', 's');
    await svc.discard('cli_new');
    expect(deps.removeProfile).toHaveBeenCalledWith('cli_new');
  });
});

describe('NotifyBotService:默认、移除与解析回落', () => {
  async function withShali() {
    const ctx = setup();
    await ctx.svc.verify('cli_shali');
    await ctx.svc.add('cli_shali');
    return ctx;
  }

  it("resolve:'none' 不发;已知机器人直发", async () => {
    const { svc } = await withShali();
    expect(svc.resolve('none')).toEqual({ kind: 'none' });
    expect(svc.resolve(undefined)).toEqual({ kind: 'none' });
    expect(svc.resolve('cli_shali')).toMatchObject({ kind: 'bot', target: { id: 'cli_shali', profile: 'cli_shali', recipient: { openId: 'ou_cli_user' } } });
    expect(svc.resolve('xuanji')).toMatchObject({ kind: 'bot', target: { id: 'xuanji', recipient: { chatId: 'oc_owner', openId: 'ou_owner' } } });
  });

  it('设默认;未绑定的不能设;璇玑不能移除', async () => {
    const { svc } = await withShali();
    svc.setDefault('cli_shali');
    expect(svc.defaultId()).toBe('cli_shali');
    await svc.verify('cli_new', 's');
    await svc.add('cli_new');
    expect(() => svc.setDefault('cli_new')).toThrow('绑定');
    await expect(svc.remove('xuanji')).rejects.toThrow('不能移除');
  });

  it('移除默认机器人 → 默认回落璇玑;引用它的任务解析为回落默认并带上原名', async () => {
    const { svc, deps } = await withShali();
    svc.setDefault('cli_shali');
    await svc.remove('cli_shali');
    expect(svc.defaultId()).toBe('xuanji');
    expect(deps.removeProfile).not.toHaveBeenCalled(); // 复用的配置档不删
    const r = svc.resolve('cli_shali');
    expect(r).toMatchObject({ kind: 'bot', target: { id: 'xuanji' }, fallbackFrom: { id: 'cli_shali', name: '傻梨' } });
    expect(svc.snapshot().gone).toEqual({ cli_shali: '傻梨' });
  });

  it('移除璇玑建的配置档的机器人时一并删除配置档', async () => {
    const { svc, deps } = setup();
    await svc.verify('cli_new', 's');
    await svc.add('cli_new');
    await svc.remove('cli_new');
    expect(deps.removeProfile).toHaveBeenCalledWith('cli_new');
  });

  it('已移除的机器人回落到「当前默认」而不是固定璇玑', async () => {
    const { svc } = await withShali();
    svc.setDefault('cli_shali');
    expect(svc.resolve('cli_gone')).toMatchObject({ kind: 'bot', target: { id: 'cli_shali' }, fallbackFrom: { id: 'cli_gone' } });
  });

  it('测试发送:blue 卡、标题「璇玑测试消息」;失败记在行上', async () => {
    const { svc, deps } = await withShali();
    expect(await svc.test('xuanji')).toEqual({ ok: true, messageId: 'om_1' });
    const [profile, to, card] = deps.sendCardAs.mock.calls[0] as unknown as [string, object, { header: { title: { content: string }; template: string } }];
    expect(profile).toBe('xuanji');
    expect(to).toEqual({ chatId: 'oc_owner', openId: 'ou_owner' });
    expect(card.header).toEqual({ title: { tag: 'plain_text', content: '璇玑测试消息' }, template: 'blue' });
    deps.sendCardAs.mockResolvedValueOnce({ ok: false, error: '不在可用范围' } as never);
    expect(await svc.test('cli_shali')).toEqual({ ok: false, error: '不在可用范围' });
    expect(svc.snapshot().bots.find((b) => b.id === 'cli_shali')!.testError).toBe('不在可用范围');
  });
});

describe('NotifyBotService:绑定码', () => {
  it('收到单聊 /bind 码 → 记下接收人并回执;码不对 / 群聊不认', async () => {
    let onEvent: (e: Record<string, unknown>) => void = () => {};
    const stop = vi.fn();
    const { svc, deps } = setup({
      consumeFor: vi.fn((_p: string, _k: string, _t: number, ev: (e: Record<string, unknown>) => void) => {
        onEvent = ev;
        return { stop };
      }) as never,
    });
    await svc.verify('cli_new', 's');
    await svc.add('cli_new');
    const { code } = svc.startBind('cli_new');
    expect(code).toMatch(/^\d{6}$/);
    expect(deps.consumeFor.mock.calls[0]!.slice(0, 3)).toEqual(['cli_new', 'im.message.receive_v1', 600]);
    expect(svc.bindState('cli_new')).toMatchObject({ ready: false, binding: { code } });
    onEvent({ chat_type: 'group', content: `/bind ${code}`, sender_id: 'ou_x', chat_id: 'oc_g' });
    onEvent({ chat_type: 'p2p', content: '/bind 000000', sender_id: 'ou_x', chat_id: 'oc_x' });
    expect(svc.bindState('cli_new').ready).toBe(false);
    onEvent({ chat_type: 'p2p', content: `/bind ${code}`, sender_id: 'ou_me', chat_id: 'oc_me' });
    expect(svc.bindState('cli_new')).toEqual({ ready: true });
    expect(stop).toHaveBeenCalled();
    expect(deps.sendMarkdownAs).toHaveBeenCalledWith('cli_new', 'oc_me', expect.stringContaining('绑定成功'));
    expect(svc.resolve('cli_new')).toMatchObject({ target: { recipient: { chatId: 'oc_me', openId: 'ou_me' } } });
  });

  it('消费进程带错结束 → 行上留原因', async () => {
    let onEnd: (err?: string) => void = () => {};
    const { svc } = setup({
      consumeFor: vi.fn((_p: string, _k: string, _t: number, _ev: unknown, end: (err?: string) => void) => {
        onEnd = end;
        return { stop: vi.fn() };
      }) as never,
    });
    await svc.verify('cli_new', 's');
    await svc.add('cli_new');
    svc.startBind('cli_new');
    onEnd('another consumer is already running');
    expect(svc.bindState('cli_new')).toEqual({ ready: false, error: '绑定失败:another consumer is already running' });
  });
});

describe('notify_user 工具', () => {
  it('handler:成功回 message_id;失败 / 空正文回 isError', async () => {
    const send = vi.fn(async () => ({ ok: true, data: { message_id: 'om_9' } }));
    const h = notifyHandler('璇玑', send);
    const ok = await h({ level: 'warn', markdown: ' 不足 5 条 ' });
    expect(send).toHaveBeenCalledWith('warn', '不足 5 条');
    expect(ok.isError).toBeUndefined();
    expect(ok.content[0]!.text).toContain('om_9');
    expect((await h({ level: 'info', markdown: '  ' })).isError).toBe(true);
    send.mockResolvedValueOnce({ ok: false, error: '权限不足' } as never);
    const bad = await h({ level: 'info', markdown: 'x' });
    expect(bad).toMatchObject({ isError: true, content: [{ text: '发送失败:权限不足' }] });
  });

  it("任务选 'none':不注入工具,只追加「未配置」提示", () => {
    const { svc } = setup();
    const o = notifyDispatchOpts(svc, { name: 't', notifyBot: 'none' });
    expect(o.mcpServers).toBeUndefined();
    expect(o.allowedTools).toBeUndefined();
    expect(o.appendSystemPrompt).toContain('未配置飞书通知');
  });

  it('选了机器人:注入 xuanji-notify MCP 服务、免审批、提示里写明机器人名;每次取到新的服务实例', () => {
    const { svc } = setup();
    const o = notifyDispatchOpts(svc, { name: '晨报', notifyBot: 'xuanji' });
    expect(o.allowedTools).toEqual([NOTIFY_TOOL_FQN]);
    expect(NOTIFY_TOOL_FQN).toBe('mcp__xuanji-notify__notify_user');
    expect(o.appendSystemPrompt).toContain('notify_user');
    expect(o.appendSystemPrompt).toContain('「璇玑」');
    const a = o.mcpServers!();
    const b = o.mcpServers!();
    expect(Object.keys(a)).toEqual(['xuanji-notify']);
    expect(a['xuanji-notify']).toMatchObject({ type: 'sdk', name: 'xuanji-notify' });
    expect((a['xuanji-notify'] as { instance: unknown }).instance).not.toBe((b['xuanji-notify'] as { instance: unknown }).instance);
  });
});

describe('定时任务的 notify_bot', () => {
  it('存量库迁移:老表加列后既有任务为 none', () => {
    const dir = tmpDir();
    const db = new Database(path.join(dir, 'xuanji.db'));
    db.exec(`CREATE TABLE scheduled_jobs (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, prompt TEXT NOT NULL,
      cwd TEXT NOT NULL, model TEXT, permission_mode TEXT NOT NULL, max_budget_usd REAL,
      run_at INTEGER, cron_expr TEXT, status TEXT NOT NULL,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      result_session_id TEXT, last_error TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, next_run_at INTEGER
    );
    INSERT INTO scheduled_jobs (id, kind, name, prompt, cwd, permission_mode, cron_expr, status, created_at, updated_at)
    VALUES ('old', 'cron', '每日晨报', 'p', '/tmp', 'default', '0 10 * * *', 'paused', 1, 1);`);
    db.close();
    const storage = new Storage(dir);
    expect(storage.getScheduledJob('old')!.notifyBot).toBe('none');
    // 再开一次(列已存在)不报错
    expect(new Storage(dir).listScheduledJobs()).toHaveLength(1);
  });

  it('新建默认 none;可指定并更新', () => {
    const sched = new SchedulerService(new Storage(tmpDir()));
    const base = { kind: 'once' as const, prompt: 'p', cwd: '/tmp', permissionMode: 'default', runAt: Date.now() + 3_600_000 };
    expect(sched.create({ ...base, name: 'a' }).notifyBot).toBe('none');
    const j = sched.create({ ...base, name: 'b', notifyBot: 'xuanji' });
    expect(j.notifyBot).toBe('xuanji');
    expect(sched.update(j.id, { name: 'b2' }).notifyBot).toBe('xuanji');
    expect(sched.update(j.id, { notifyBot: 'none' }).notifyBot).toBe('none');
    sched.shutdown();
  });

  it('到点派发:按任务所选机器人注入工具;已移除则回落默认;none 不注入', async () => {
    const { svc, storage } = setup();
    const sched = new SchedulerService(storage, svc);
    const base = { kind: 'once' as const, prompt: 'p', cwd: '/tmp', permissionMode: 'default', runAt: Date.now() + 3_600_000 };
    const a = sched.create({ ...base, name: 'A', notifyBot: 'xuanji' });
    const b = sched.create({ ...base, name: 'B', notifyBot: 'cli_removed' });
    const c = sched.create({ ...base, name: 'C' });
    for (const j of [a, b, c]) sched.runNow(j.id);
    await new Promise((r) => setTimeout(r, 0));
    const by = (n: string) => created.find((o) => o.name === n)!;
    expect(by('A').allowedTools).toEqual(['mcp__xuanji-notify__notify_user']);
    expect(typeof by('A').mcpServers).toBe('function');
    expect(by('B').allowedTools).toEqual(['mcp__xuanji-notify__notify_user']);
    expect(String(by('B').appendSystemPrompt)).toContain('「璇玑」');
    expect(by('C').mcpServers).toBeUndefined();
    expect(String(by('C').appendSystemPrompt)).toContain('未配置飞书通知');
    sched.shutdown();
  });
});
