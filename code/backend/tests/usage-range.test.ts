/**
 * 用量窗口(today / 7d)与 multica 对比桶的契约测试。
 * usageReport 读的是模块级 config.claudeDir,故本文件先设 env 再动态 import
 * (vitest 默认按文件隔离模块图,不会污染其它测试)。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-usage-'));
process.env.XUANJI_CLAUDE_DIR = TMP;

const DAY = 86_400_000;

/** 一条 assistant usage 记录。牌价 fable [5,25] USD/MTok */
function rec(ts: number, id: string, u: Partial<Record<'in' | 'out' | 'cw' | 'cr', number>>) {
  return JSON.stringify({
    type: 'assistant',
    timestamp: new Date(ts).toISOString(),
    message: {
      id,
      model: 'claude-fable-5',
      usage: {
        input_tokens: u.in ?? 0,
        output_tokens: u.out ?? 0,
        cache_creation_input_tokens: u.cw ?? 0,
        cache_read_input_tokens: u.cr ?? 0,
      },
    },
  });
}

function writeSession(dir: string, sessionId: string, lines: string[]) {
  const d = path.join(TMP, 'projects', dir);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${sessionId}.jsonl`), lines.join('\n') + '\n');
}

let usage: typeof import('../src/services/usage.js');

beforeAll(async () => {
  usage = await import('../src/services/usage.js');
  const now = Date.now();
  const noonToday = new Date();
  noonToday.setHours(12, 0, 0, 0);
  const today = Math.min(noonToday.getTime(), now);
  const threeDaysAgo = today - 3 * DAY;
  const tenDaysAgo = today - 10 * DAY;

  // 开发项目:今天 1M output,3 天前 1M output,10 天前 1M output(窗口外)
  writeSession('-Users-me-demoapp', 'aaaaaaaa-0000-0000-0000-000000000001', [
    rec(today, 'msg-today', { out: 1_000_000 }),
    rec(threeDaysAgo, 'msg-3d', { out: 1_000_000 }),
    rec(tenDaysAgo, 'msg-10d', { out: 1_000_000 }),
  ]);
  // 噪音目录(multica):今天 2M output —— 应只进 noise 桶,不进 projects
  writeSession('-Users-me--multica-workspaces-run-42', 'bbbbbbbb-0000-0000-0000-000000000002', [
    rec(today, 'msg-noise', { out: 2_000_000 }),
  ]);
});

afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

describe('rangeStart 窗口边界', () => {
  it('today = 当日零点;7d = 往前推 6 天的零点(含今日共 7 个自然日)', () => {
    const now = new Date('2026-08-28T21:47:00');
    const today = usage.rangeStart('today', now);
    const week = usage.rangeStart('7d', now);
    expect(new Date(today).getHours()).toBe(0);
    expect(new Date(today).getDate()).toBe(28);
    expect(new Date(week).getDate()).toBe(22);
    expect(Math.round((today - week) / DAY)).toBe(6);
  });
});

describe('isUsageRange 入参校验', () => {
  it('只认 today / 7d', () => {
    expect(usage.isUsageRange('today')).toBe(true);
    expect(usage.isUsageRange('7d')).toBe(true);
    expect(usage.isUsageRange('30d')).toBe(false);
    expect(usage.isUsageRange(undefined)).toBe(false);
  });
});

describe('usageReport 窗口与 multica 对比桶', () => {
  it('today 只计今日;7d 计入 3 天前但不计 10 天前', async () => {
    usage.invalidateUsageCache();
    const today = await usage.usageReport('today');
    const week = await usage.usageReport('7d');

    // fable output 25 USD/MTok:今日 1M = $25,近 7 日 2M = $50(10 天前那条落窗口外)
    expect(today.projects[0]!.totalCostUsd).toBeCloseTo(25);
    expect(week.projects[0]!.totalCostUsd).toBeCloseTo(50);
    expect(today.range).toBe('today');
    expect(week.range).toBe('7d');
    expect(week.since).toBeLessThan(today.since);
  });

  it('multica 目录不进项目明细,只计入 noise 汇总', async () => {
    usage.invalidateUsageCache();
    const r = await usage.usageReport('today');
    expect(r.projects.map((p) => p.project)).toEqual(['demoapp']);
    expect(r.projects.some((p) => /multica/.test(p.project))).toBe(false);
    // 噪音桶:2M output = $50,是开发侧($25)的两倍
    expect(r.noise.costUsd).toBeCloseTo(50);
    expect(r.noise.tokens.inOut).toBe(2_000_000);
    expect(r.totalCostUsd).toBeCloseTo(25);
  });

  it('token 量口径:inOut 含 cacheWrite 不含 cacheRead', async () => {
    usage.invalidateUsageCache();
    writeSession('-Users-me-cacheheavy', 'cccccccc-0000-0000-0000-000000000003', [
      rec(Date.now(), 'msg-cache', { in: 100, out: 200, cw: 300, cr: 999_999 }),
    ]);
    const r = await usage.usageReport('today');
    const p = r.projects.find((x) => x.project === 'cacheheavy')!;
    expect(p.totalTokens.inOut).toBe(600); // 100 + 200 + 300
    expect(p.totalTokens.cacheRead).toBe(999_999);
    expect(p.sessions[0]!.totalTokens.inOut).toBe(600);
  });

  it('narrate-cwd 与 baize-biz-events 都进 noise 桶且按类别分列', async () => {
    usage.invalidateUsageCache();
    // 真实形态:~/baize-runs/.narrate-cwd → 编码为 …-baize-runs--narrate-cwd(归 scan 类)
    writeSession('-Users-me-baize-runs--narrate-cwd', 'ffffffff-0000-0000-0000-000000000006', [
      rec(Date.now(), 'msg-narrate', { out: 500_000 }),
    ]);
    // 业务事件抽取:…-antifraud-skills-baize-biz-events(归 biz-events 类)
    writeSession('-Users-me-antifraud-skills-baize-biz-events', '99999999-0000-0000-0000-000000000007', [
      rec(Date.now(), 'msg-events', { out: 300_000 }),
    ]);
    const r = await usage.usageReport('today');
    expect(r.projects.some((p) => /narrate|biz-events/.test(p.dir))).toBe(false);
    // scan = multica 2M + narrate 0.5M;biz-events = 0.3M;总量 = 两类之和
    const scan = r.noise.categories.find((c) => c.key === 'scan')!;
    const events = r.noise.categories.find((c) => c.key === 'biz-events')!;
    expect(scan.tokens.inOut).toBe(2_500_000);
    expect(events.tokens.inOut).toBe(300_000);
    expect(r.noise.tokens.inOut).toBe(2_800_000);
    expect(r.noise.costUsd).toBeCloseTo(scan.costUsd + events.costUsd);
  });

  it('目录末段撞名的项目往前多带一段消歧,dir 始终唯一', async () => {
    usage.invalidateUsageCache();
    const now = Date.now();
    // 两个不同项目的目录末段都是 "skills" —— 近一周窗口里这是常态
    writeSession('-Users-me-yuiko-skills', 'dddddddd-0000-0000-0000-000000000004', [
      rec(now, 'msg-y', { out: 1000 }),
    ]);
    writeSession('-Users-me-antifraud-skills', 'eeeeeeee-0000-0000-0000-000000000005', [
      rec(now, 'msg-a', { out: 1000 }),
    ]);
    const r = await usage.usageReport('today');
    const names = r.projects.map((p) => p.project);
    expect(names).toContain('yuiko-skills');
    expect(names).toContain('antifraud-skills');
    expect(names.filter((n) => n === 'skills')).toHaveLength(0);
    // 展示名与 dir 都不许重复:前者影响可读,后者是 React key
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(r.projects.map((p) => p.dir)).size).toBe(r.projects.length);
    // 不撞名的项目保持短名,不受消歧波及
    expect(names).toContain('demoapp');
  });

  it('缓存按 range 分键,不会用今日结果冒充近一周', async () => {
    usage.invalidateUsageCache();
    const t1 = await usage.usageReport('today');
    const w1 = await usage.usageReport('7d');
    const t2 = await usage.usageReport('today'); // 命中缓存
    expect(t2.range).toBe('today');
    expect(t2.totalCostUsd).toBeCloseTo(t1.totalCostUsd);
    expect(w1.totalCostUsd).toBeGreaterThan(t1.totalCostUsd);
  });
});

describe('自动化分类:黑产挖掘 / 飞书机器人 / 策略文档', () => {
  // 编码目录名(~/.claude/projects 下)与解码后的真实路径都要能命中——项目列表等处拿解码路径匹配
  const CASES: { key: string; encoded: string; decoded: string }[] = [
    { key: 'xiezhi', encoded: '-private-var-folders-tx-kz78-yj95v7313zf76bkgrn40000gn-T-tmpavxn1sau', decoded: '/private/var/folders/tx/kz78_yj95v7313zf76bkgrn40000gn/T/tmpavxn1sau' },
    // 临时目录名含 '_',编码后末段只剩一截(仪表盘上显示成「6」)
    { key: 'xiezhi', encoded: '-private-var-folders-tx-kz78-yj95v7313zf76bkgrn40000gn-T-tmpf27q7f-6', decoded: '/private/var/folders/tx/kz78_yj95v7313zf76bkgrn40000gn/T/tmpf27q7f_6' },
    { key: 'xiezhi', encoded: '-Users-me--local-state-xiezhi-llm-cwd', decoded: '/Users/me/.local/state/xiezhi/llm-cwd' },
    { key: 'xiezhi', encoded: '-Users-me--local-state-xiezhi-dig-cwd-10043-2026-12-01-ab12-1217-repo', decoded: '/Users/me/.local/state/xiezhi/dig-cwd/10043_2026-12-01_ab12_1217/repo' },
    { key: 'xiezhi', encoded: '-Users-me--local-state-xiezhi-replay-10043-2026-11-01-9147d716-repo', decoded: '/Users/me/.local/state/xiezhi/replay/10043_2026-11-01_9147d716/repo' },
    { key: 'lark-bot', encoded: '-Users-me-Library-Application-Support-feishu-claude-sessions-chat-oc-ff8e-be12d13a', decoded: '/Users/me/Library/Application Support/feishu-claude/sessions/chat_oc_ff8e/be12d13a' },
    { key: 'lark-bot', encoded: '-Users-me-Library-Application-Support-xiezhi-bot-sessions-chat-oc-0eaf-d64215bc', decoded: '/Users/me/Library/Application Support/xiezhi-bot/sessions/chat_oc_0eaf/d64215bc' },
    { key: 'strategy-doc', encoded: '-private-tmp-strategy-wt-5aq5lD', decoded: '/private/tmp/strategy_wt_5aq5lD' },
  ];
  // 反例:真实开发目录,不能被误判成自动化
  const DEV = [
    '-Users-me-xiezhi', // xiezhi 仓库本体
    '-Users-me-xiezhi-replay-fix', // R6 命名的开发 worktree,末段像 replay
    '-Users-me-T-tmpfoo', // 含 -T-tmp 但不在 /var/folders 下
    '-Users-me-feishu-claude', // feishu-claude 项目本身(不是会话目录)
    '-Users-me-PycharmProjects-lilith-offline-etl',
  ];
  const keyOf = async (s: string) => {
    const { config } = await import('../src/config.js');
    return config.noiseCategories.find((c) => c.patterns.some((re) => re.test(s)))?.key;
  };

  it('编码目录名与解码路径都归到对应类别', async () => {
    for (const c of CASES) {
      expect(await keyOf(c.encoded), c.encoded).toBe(c.key);
      expect(await keyOf(c.decoded), c.decoded).toBe(c.key);
    }
  });

  it('开发目录不被误判', async () => {
    for (const d of DEV) expect(await keyOf(d), d).toBeUndefined();
  });

  it('自动化目录不进项目明细,金额计入各自类别', async () => {
    usage.invalidateUsageCache();
    const now = Date.now();
    CASES.forEach((c, i) =>
      writeSession(c.encoded, `aaaa000${i}-0000-0000-0000-00000000auto`, [rec(now, `msg-auto-${i}`, { out: 10_000 * (i + 1) })]),
    );
    writeSession('-Users-me-xiezhi-replay-fix', 'bbbb0000-0000-0000-0000-0000000000dev', [rec(now, 'msg-dev-wt', { out: 1000 })]);
    const r = await usage.usageReport('today');
    for (const c of CASES) expect(r.projects.some((p) => p.dir === c.encoded), c.encoded).toBe(false);
    expect(r.projects.some((p) => p.dir === '-Users-me-xiezhi-replay-fix')).toBe(true);
    const sum = (key: string) =>
      CASES.map((c, i) => (c.key === key ? 10_000 * (i + 1) : 0)).reduce((a, b) => a + b, 0);
    for (const key of ['xiezhi', 'lark-bot', 'strategy-doc']) {
      const cat = r.noise.categories.find((c) => c.key === key)!;
      expect(cat.tokens.inOut, key).toBe(sum(key));
    }
    expect(r.noise.categories.map((c) => c.label)).toEqual(['扫描归因', '业务事件', '黑产挖掘', '飞书机器人', '策略文档']);
  });
});
