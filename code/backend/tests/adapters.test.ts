/** Adapter 契约测试:fixture 即契约,CLI 升级破坏格式时这里先红(T1)。 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  decodeProjectDir,
  extractUsage,
  findSessionFile,
  parseReplay,
  readHistory,
  readJobStates,
  scanMemories,
  scanProjectDirs,
  scanSkills,
} from '../src/adapters/claude-dir.js';
import { normalizeState, toAgentSession, type RawAgent } from '../src/adapters/agents-cli.js';

const FIX = path.join(import.meta.dirname, 'fixtures', 'claude');
const SID = '11111111-2222-3333-4444-555555555555';

describe('decodeProjectDir', () => {
  it('从 session jsonl 嗅探真实 cwd(路径含连字符也能还原)', async () => {
    const p = await decodeProjectDir(path.join(FIX, 'projects'), '-Users-me-demo-app');
    expect(p).toBe('/Users/me/demo-app');
  });
  it('无 jsonl 时退化为朴素替换', async () => {
    const p = await decodeProjectDir(path.join(FIX, 'projects'), '-Users-me-nothing');
    expect(p).toBe('/Users/me/nothing');
  });
  it('无 jsonl 时沿文件系统还原含 _ . - 的真实路径,同前缀兄弟目录不串', async () => {
    // macOS 的 tmpdir 经 /var → /private/var 软链,取真实路径才与编码串逐级对得上
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xj-decode-')));
    for (const d of ['baize', 'baize_web', 'baize-runs/.narrate-cwd', 'a.b/c-d']) {
      fs.mkdirSync(path.join(base, d), { recursive: true });
    }
    const enc = (p: string) => p.replace(/[^a-zA-Z0-9]/g, '-');
    const root = path.join(FIX, 'projects');
    try {
      for (const d of ['baize', 'baize_web', 'baize-runs/.narrate-cwd', 'a.b/c-d']) {
        const real = path.join(base, d);
        expect(await decodeProjectDir(root, enc(real))).toBe(real);
      }
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

describe('parseReplay', () => {
  it('model 取主对话最近一条真实回复的模型,忽略子代理与合成回复', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-model-'));
    const f = path.join(dir, 'a.jsonl');
    const row = (model: string, extra: object = {}) => JSON.stringify({ type: 'assistant', ...extra, message: { model, content: [{ type: 'text', text: 'x' }] } });
    try {
      fs.writeFileSync(f, [row('claude-opus-5-6'), row('claude-sonnet-5-6'), row('claude-haiku-5-5', { isSidechain: true }), row('<synthetic>')].join('\n'));
      expect((await parseReplay(f, SID)).model).toBe('claude-sonnet-5-6');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('effort 取主对话最近一条真实回复的档位,忽略子代理与合成回复', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xj-effort-'));
    const f = path.join(dir, 'a.jsonl');
    const row = (effort: string | undefined, extra: object = {}, model = 'claude-opus-5-6') =>
      JSON.stringify({ type: 'assistant', effort, ...extra, message: { id: Math.random(), model, content: [{ type: 'text', text: 'x' }] } });
    const parse = async (...rows: string[]) => {
      fs.writeFileSync(f, rows.join('\n'));
      return (await parseReplay(f, SID)).effort;
    };
    try {
      expect(await parse(row('high'), row('low'))).toBe('low');
      expect(await parse(row('high'), row('max', { isSidechain: true }), row('low', {}, '<synthetic>'))).toBe('high');
      expect(await parse(row(undefined))).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('归一化用户/助手/工具事件,回填 tool_result,未知类型降级 raw,坏行计数', async () => {
    const file = await findSessionFile(FIX, SID);
    expect(file).toBeTruthy();
    const replay = await parseReplay(file!, SID);

    // agent-name(改名事件)覆盖 custom-title;二者都不作为 raw 泄漏
    expect(replay.title).toBe('演示会话改名');
    expect(replay.skippedLines).toBe(1); // "this line is not json at all"

    const kinds = replay.events.map((e) => e.kind);
    expect(kinds).toEqual(['user', 'assistant', 'tool', 'assistant', 'assistant', 'pr', 'pr', 'raw', 'compact']);

    // compact_boundary 出卡,随后的 isCompactSummary 伪 user 消息回填摘要而非混入普通消息
    const compact = replay.events.find((e) => e.kind === 'compact');
    expect(compact).toMatchObject({ trigger: 'manual', preTokens: 526679, durationMs: 136678 });
    expect((compact as any).summary).toContain('扫描高风险 IP');

    const tool = replay.events.find((e) => e.kind === 'tool');
    expect(tool).toMatchObject({ name: 'Grep', input: 'SignalL3' });
    expect((tool as any).output).toContain('l3.go:24');

    const raw = replay.events.find((e) => e.kind === 'raw');
    expect((raw as any).type).toBe('x-future-event');

    // pr-link:同一个 MR 的 3 条事件(中间还夹着别家的 PR)合并成一张卡,只累加次数与最近时间
    const prs = replay.events.filter((e) => e.kind === 'pr') as any[];
    expect(prs[0]).toMatchObject({
      platform: 'gitlab',
      number: 8087,
      repo: 'team/etl',
      updates: 2,
      ts: '2026-07-08T10:00:10.000Z',
      lastTs: '2026-07-08T10:00:40.000Z',
    });
    // 平台由 host 判定,自建 GitLab 域名同样认得
    expect(prs[1]).toMatchObject({ platform: 'github', number: 12, repo: 'me/demo-app', updates: 0 });
    // 缺 prUrl 的坏记录直接丢弃:卡片的唯一价值是可点,没有 URL 就没有卡
    expect(prs).toHaveLength(2);
    // pr-link 不再降级成 raw 噪音
    expect(replay.events.filter((e) => e.kind === 'raw')).toHaveLength(1);

    // thinking 块不进回放
    expect(JSON.stringify(replay.events)).not.toContain('secret');
  });
});

describe('extractUsage', () => {
  it('按 message.id 去重,同 id 流式重复只算一次', async () => {
    const file = await findSessionFile(FIX, SID);
    const records = await extractUsage(file!);
    expect(records).toHaveLength(2); // msg_001 去重 + msg_002
    const fable = records.find((r) => r.model === 'claude-fable-5')!;
    expect(fable).toMatchObject({ input: 1000, cacheCreation: 2000, cacheRead: 50000, output: 300 });
  });

  it('sinceMs 按记录时间戳过滤:晚于所有记录 → 空,早于则全留(今日成本口径)', async () => {
    const file = await findSessionFile(FIX, SID);
    // fixture 用量记录都在 2026-07-08,给一个更晚的起点应过滤为空
    expect(await extractUsage(file!, Date.parse('2026-07-09T00:00:00Z'))).toHaveLength(0);
    // 更早的起点保留全部
    expect(await extractUsage(file!, Date.parse('2026-07-01T00:00:00Z'))).toHaveLength(2);
  });
});

describe('readHistory', () => {
  it('解析合法行,跳过坏时间戳与非 JSON 行', async () => {
    const entries = await readHistory(FIX);
    expect(entries).toHaveLength(3);
    expect(entries[0]!.display).toContain('高风险 IP');
  });
});

describe('scanProjectDirs / scanMemories', () => {
  it('统计会话与 memory 数,解析 frontmatter 与 [[链接]]', async () => {
    const dirs = await scanProjectDirs(FIX);
    expect(dirs).toHaveLength(1);
    expect(dirs[0]).toMatchObject({ sessionCount: 1, memoryCount: 2, path: '/Users/me/demo-app' });

    const mems = await scanMemories(FIX, new Map([['-Users-me-demo-app', '/Users/me/demo-app']]));
    expect(mems).toHaveLength(2);
    const fact = mems.find((m) => m.name === 'demo-fact')!;
    expect(fact).toMatchObject({ type: 'feedback', project: 'demo-app' });
    expect(fact.links).toEqual(['metric-caliber-first', 'offline-eval']);
  });

  it('共享库 memory 的 type: cross-project 不再落入 unknown(白名单已收编)', async () => {
    const mems = await scanMemories(FIX, new Map([['-Users-me-demo-app', '/Users/me/demo-app']]));
    const shared = mems.find((m) => m.name === 'shared-fact')!;
    expect(shared).toMatchObject({ type: 'cross-project', project: 'demo-app' });
  });
});

describe('scanSkills', () => {
  it('user/disabled 双目录扫描,frontmatter 完整解析', async () => {
    const skills = await scanSkills(FIX);
    const on = skills.find((s) => s.name === 'demo-skill')!;
    expect(on).toMatchObject({ enabled: true, source: 'user', version: '2.3.0', allowedTools: 'Bash, Read' });
    const off = skills.find((s) => s.name === 'off-skill')!;
    expect(off).toMatchObject({ enabled: false, userInvocable: false });
  });
  it('跟随 symlink 安装的技能目录', async () => {
    const skills = await scanSkills(FIX);
    expect(skills.find((s) => s.name === 'linked-skill')).toMatchObject({ enabled: true, source: 'user' });
  });
});

describe('scanSkills — 插件技能', () => {
  const mk = async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-plugins-'));
    const w = (rel: string, body: string) => {
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.writeFileSync(path.join(tmp, rel), body);
    };
    const skill = (n: string) => `---\nname: ${n}\ndescription: d\n---\nbody`;
    const on = path.join(tmp, 'plugins/cache/mk/on-plugin/1.0.0');
    const off = path.join(tmp, 'plugins/cache/mk/off-plugin/2.0.0');
    w('plugins/cache/mk/on-plugin/1.0.0/.claude-plugin/plugin.json', JSON.stringify({ name: 'on-plugin', version: '1.0.0', skills: './extra/' }));
    w('plugins/cache/mk/on-plugin/1.0.0/skills/alpha/SKILL.md', skill('alpha'));
    w('plugins/cache/mk/on-plugin/1.0.0/extra/beta/SKILL.md', skill('beta'));
    w('plugins/cache/mk/off-plugin/2.0.0/.claude-plugin/plugin.json', JSON.stringify({ name: 'off-plugin', version: '2.0.0' }));
    w('plugins/cache/mk/off-plugin/2.0.0/skills/review/SKILL.md', skill('review'));
    // 市场目录里的未安装插件:不得出现
    w('plugins/marketplaces/mk/not-installed/skills/ghost/SKILL.md', skill('ghost'));
    // 同名用户技能:不得被插件技能吞掉
    w('skills/review/SKILL.md', skill('review'));
    w('plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: {
      'on-plugin@mk': [{ scope: 'user', installPath: on, version: '1.0.0' }],
      'off-plugin@mk': [{ scope: 'user', installPath: off, version: '2.0.0' }],
      'proj-plugin@mk': [{ scope: 'project', installPath: on, version: '1.0.0' }],
    } }));
    w('settings.json', JSON.stringify({ enabledPlugins: { 'on-plugin@mk': true, 'off-plugin@mk': false } }));
    return tmp;
  };

  it('只列 installed_plugins.json 里 user 级安装的插件,市场目录不算', async () => {
    const skills = await scanSkills(await mk());
    const names = skills.filter((s) => s.source === 'plugin').map((s) => s.name).sort();
    expect(names).toEqual(['off-plugin:review', 'on-plugin:alpha', 'on-plugin:beta']);
  });

  it('启用态取自 settings.json enabledPlugins,并带上所属插件信息', async () => {
    const skills = await scanSkills(await mk());
    expect(skills.find((s) => s.name === 'on-plugin:alpha')).toMatchObject({
      enabled: true,
      plugin: { id: 'on-plugin@mk', name: 'on-plugin', version: '1.0.0', enabled: true },
    });
    expect(skills.find((s) => s.name === 'off-plugin:review')).toMatchObject({ enabled: false, plugin: { enabled: false } });
  });

  it('同名用户技能与插件技能并存', async () => {
    const skills = await scanSkills(await mk());
    expect(skills.find((s) => s.name === 'review')).toMatchObject({ source: 'user', enabled: true });
  });
});

describe('moveSkill(铁律例外②)', () => {
  it('启停 = 目录在 skills/ 与 skills-disabled/ 间往返,可逆且拒绝非法名', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-skill-'));
    fs.mkdirSync(path.join(tmp, 'skills', 'toggle-me'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'skills', 'toggle-me', 'SKILL.md'), '---\nname: toggle-me\n---\n');
    const { moveSkill } = await import('../src/adapters/claude-dir.js');

    expect((await moveSkill(tmp, '../evil', false)).ok).toBe(false);
    expect((await moveSkill(tmp, 'toggle-me', true)).ok).toBe(false); // 已在启用态,不能再启用

    const off = await moveSkill(tmp, 'toggle-me', false);
    expect(off.ok).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'skills-disabled', 'toggle-me', 'SKILL.md'))).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'skills', 'toggle-me'))).toBe(false);

    const on = await moveSkill(tmp, 'toggle-me', true);
    expect(on.ok).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'skills', 'toggle-me', 'SKILL.md'))).toBe(true);
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});

describe('readJobStates', () => {
  it('读取 detail/needs/tokens', async () => {
    const jobs = await readJobStates(FIX);
    expect(jobs.get('aaa11111')).toMatchObject({
      state: 'blocked',
      tokens: 131839,
      needs: expect.stringContaining('主推组'),
    });
  });
});

describe('agents-cli 归一化', () => {
  const base: RawAgent = {
    id: 'x',
    cwd: '/Users/me/demo-app',
    kind: 'background',
    startedAt: 1,
    sessionId: 's',
  };
  it('state 归一化覆盖已知值,未知值保守处理', () => {
    expect(normalizeState({ ...base, state: 'blocked' })).toBe('blocked');
    expect(normalizeState({ ...base, state: 'done' })).toBe('done');
    expect(normalizeState({ ...base, state: 'running' })).toBe('running');
    expect(normalizeState({ ...base, state: 'idle' })).toBe('idle');
    expect(normalizeState({ ...base, state: 'weird-new-state' })).toBe('idle');
  });
  it('终端存活的 interactive 会话标记只读', () => {
    const s = toAgentSession({ ...base, kind: 'interactive', pid: process.pid, state: 'running' });
    expect(s.readonly).toBe(true);
    const bg = toAgentSession({ ...base, state: 'running' });
    expect(bg.readonly).toBe(false);
    expect(bg.project).toBe('demo-app');
  });
});
