import { Hono, type Context } from 'hono';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { listLive2dModels } from '../services/live2d.js';
import { cliVersion, listAgents, readCrontab, summarizeForHandoff } from '../adapters/agents-cli.js';
import { moveSkill, readHistory, scanInstalledPlugins, scanProjectDirs } from '../adapters/claude-dir.js';
import { setPluginEnabled } from '../adapters/plugins-cli.js';
import { dashboard } from '../services/dashboard.js';
import { canResume, endDispatchBySessionId, findDispatchBySessionId, sweepIdleDispatches, delegationDeps } from '../services/dispatch.js';
import { resolveWorkdir } from '../services/paths.js';
import { resolveLocalHtml } from '../services/local-html.js';
import { readPrefs, writePrefs } from '../services/prefs.js';
import { listViews } from '../services/delegate/delegate.js';
import { delegateOverview, readDraft, runSelfTest } from '../services/delegate/admin.js';
import { appendJank, readJank, sanitizeJank } from '../services/client-jank.js';
import { listProjects } from '../services/projects.js';
import { closedSessions, sessionsBoard, sessionReplay, usageNameResolver } from '../services/sessions.js';
import { listSkills, syncSlashCatalogWithSkills } from '../services/skills.js';
import { DAILY_SPAN, lastScanTime, skillDailySeries, USAGE_CALIBER } from '../services/skill-usage.js';
import { listMemories, searchMemories, writeMemory } from '../services/memories.js';
import { MemoryEditError, deleteMemory, listTrash, memoryDetail, restoreMemory, updateMemory } from '../services/memory-edit.js';
import { queryWorklog } from '../services/worklog.js';
import { cachedSlashCatalog, withUsage } from '../services/slash-commands.js';
import { cachedModelCatalog, markModelUsed, modelBadges } from '../services/models.js';
import { getUpdateJob, startUpdate } from '../services/updater.js';
import { isTodoStatus, resolveProject, statusPatch, validateTitle } from '../services/todos.js';
import { normalizePrompt, pinOverLimit, PIN_MAX, trigTaken } from '../services/prompts.js';
import { isUsageRange, usageReport, type UsageRange } from '../services/usage.js';
import { loginStatus } from '../services/login-status.js';
import { LyricsService } from '../services/lyrics.js';
import { nowPlaying } from '../services/now-playing.js';
import { SongLikeService } from '../services/song-like.js';
import { activeWeeklySampler, weeklyUsageReport } from '../services/weekly-usage.js';
import { weeklyReview } from '../services/weekly-review.js';
import { startWeeklyDraft } from '../services/weekly-draft.js';
import { liveEnvironments, resolveRunbook, resolveSessionCleanup, runRequest } from '../services/runbook.js';
import type { SchedulerService, UpdateJobInput } from '../services/scheduler.js';
import { previewCron, type LaunchdService } from '../services/launchd.js';
import type { RunbookItem, RunbookTemplate, SessionState, WorklogCard } from '../types.js';
import type { Storage } from '../storage/db.js';
import type { SysmonSampler } from '../services/sysmon/sampler.js';
import { isLocalRequest, type TerminalManager } from '../services/terminal.js';
import { readGhostty, readSystemHotkeys } from '../adapters/ghostty.js';
import type { LarkBridge } from '../services/lark/bridge.js';
import type { NotifyBotService } from '../services/lark/notify-bots.js';

const DAY = 86_400_000;
const execFileP = promisify(execFile);

/** query/body 数值参数:仅接受有限正数 */
function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export function createApi(
  storage: Storage,
  scheduler: SchedulerService,
  sysmon?: SysmonSampler,
  terminals?: TerminalManager,
  lark?: LarkBridge,
  notifyBots?: NotifyBotService,
  launchd?: LaunchdService,
) {
  const api = new Hono();

  /* ---------- 全局终端(本机直连才放行,见 services/terminal.ts isLocalRequest) ---------- */
  const localOnly = (c: Context) => {
    const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
    return isLocalRequest(incoming?.socket?.remoteAddress, (n) => c.req.header(n));
  };

  api.get('/terminal/info', async (c) => {
    const local = !!terminals && localOnly(c);
    if (!local) return c.json({ local: false, ghostty: null, systemHotkeys: [], sessions: [] });
    const [ghostty, systemHotkeys] = await Promise.all([readGhostty(), readSystemHotkeys()]);
    return c.json({ local, ghostty, systemHotkeys, sessions: terminals!.list() });
  });

  api.post('/terminal/sessions', async (c) => {
    if (!terminals || !localOnly(c)) return c.json({ error: '终端只对本机开放' }, 403);
    const body = (await c.req.json().catch(() => ({}))) as { cwd?: unknown; cols?: unknown; rows?: unknown };
    try {
      return c.json({ session: terminals.create(body) });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  api.delete('/terminal/sessions/:id', (c) => {
    if (!terminals || !localOnly(c)) return c.json({ error: '终端只对本机开放' }, 403);
    return c.json({ ok: terminals.kill(c.req.param('id')) });
  });

  api.get('/health', async (c) => {
    const cli = await cliVersion();
    return c.json({
      ok: true,
      cli,
      claudeDir: config.claudeDir,
      claudeDirExists: fs.existsSync(config.claudeDir),
      now: Date.now(),
    });
  });

  api.get('/login-status', async (c) => c.json(await loginStatus.status()));

  api.get('/now-playing', (c) => c.json(nowPlaying.report()));

  // 不收参数:只查正在播放的这一首,避免变成任意查询的入口
  const lyrics = new LyricsService(storage);
  api.get('/now-playing/lyrics', async (c) => {
    const { song } = nowPlaying.report();
    const r = song ? await lyrics.find(song) : { status: 'none' as const, synced: false, clip: false, lines: [] };
    return c.json({ title: song?.title ?? null, artist: song?.artist ?? null, ...r });
  });
  // 红心:同样只认正在播放的这一首。改动要带上页面上看到的歌名歌手,换歌后才到的点击一律拒绝,免得改到下一首
  const likes = new SongLikeService();
  api.get('/now-playing/like', async (c) => {
    const { song } = nowPlaying.report();
    return c.json({ title: song?.title ?? null, artist: song?.artist ?? null, liked: song && (await likes.get(song)) });
  });
  api.put('/now-playing/like', async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { title?: unknown; artist?: unknown; liked?: unknown };
    const { song } = nowPlaying.report();
    if (typeof b.liked !== 'boolean') return c.json({ error: '缺少 liked' }, 400);
    if (!song || b.title !== song.title || (b.artist ?? null) !== song.artist) return c.json({ error: '已经换歌了' }, 409);
    try {
      const liked = await likes.set(song, b.liked);
      return liked === b.liked ? c.json({ liked }) : c.json({ error: '网易云没有确认这次操作' }, 502);
    } catch {
      return c.json({ error: '网易云没有响应' }, 502);
    }
  });
  api.get('/now-playing/login', async (c) => c.json({ state: await lyrics.login() }));

  api.get('/dashboard', async (c) => c.json(await dashboard(storage)));

  api.get('/projects', async (c) => {
    const history = await readHistory(config.claudeDir, { sinceMs: Date.now() - 90 * DAY });
    return c.json(await listProjects(history));
  });

  /** /wd 手输路径的解析与校验:展开 `~`、归一为绝对路径,并回报是否真是一个目录 */
  /**
   * 斜杠命令目录兜底:派发页在 SDK 会话建立之前(新会话还没发第一条消息)也要能弹联想面板,
   * 这里交出最近一次某个会话报告过的那份。`fresh:false` 恒成立 —— 属于本会话的权威列表
   * 走 ws 的 commands 事件,到了就整份替换。
   */
  api.get('/slash-commands', async (c) => {
    const cached = cachedSlashCatalog();
    // 缓存里的目录可能是会话「第一段」下发的、还没贴频率的版本,这里补上
    const { cmds, uses } = await withUsage(storage, cached.cmds);
    return c.json({ ...cached, cmds, uses });
  });

  /** 模型目录(CLI /model 面板那份,见 services/models.ts);空目录时前端用写死的兜底清单 */
  api.get('/models', (c) => {
    const cat = cachedModelCatalog(storage);
    const badges = modelBadges(storage);
    return c.json(cat ? { models: cat.models, cliVersion: cat.cliVersion, at: cat.at, badges } : { models: [], cliVersion: null, at: 0, badges });
  });

  /** 用户选用了某模型(真实 id):挂着 new 的转 latest */
  api.post('/models/used', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { model?: unknown };
    if (typeof body.model !== 'string' || !body.model.trim()) return c.json({ error: 'model required' }, 400);
    return c.json({ badges: markModelUsed(storage, body.model) });
  });

  /**
   * /update:升级终端 CLI + Agent SDK(worktree → 质量门 → PR → 自动 squash 合并),见 services/updater.ts。
   * 不重启后端;任务在后台跑,前端按 id 轮询。已有任务在跑时返回那一个。
   */
  api.post('/update', (c) => c.json(startUpdate({ storage, repoRoot: config.repoRoot, claudeDir: config.claudeDir, settingsBackupDir: config.settingsBackupDir })));
  api.get('/update/:id', (c) => {
    const job = getUpdateJob(Number(c.req.param('id')));
    return job ? c.json(job) : c.json({ error: 'not found' }, 404);
  });

  api.get('/resolve-path', (c) => {
    const raw = c.req.query('path');
    if (!raw?.trim()) return c.json({ error: 'path required' }, 400);
    return c.json(resolveWorkdir(raw));
  });

  api.get('/sessions', async (c) => c.json(await sessionsBoard(storage)));

  /** 项目分类色调色板:name → 序号(首次出现顺序,SQLite 固定;色相映射在前端色环) */
  /** 账户级偏好:跨设备共享的设置(派发默认值 / 通知范围)。外观与快捷键跟着设备走,存前端不进这里 */
  api.get('/live2d/models', (c) => c.json({ models: listLive2dModels(config.live2dDir), dir: config.live2dDir }));

  api.get('/prefs', (c) => c.json({ prefs: readPrefs(storage) }));

  // ---------- 前端卡顿记录(取证用,见 frontend lib/jank.ts) ----------
  api.post('/client-jank', async (c) => {
    const rec = sanitizeJank(await c.req.json().catch(() => null));
    if (!rec) return c.json({ error: 'bad record' }, 400);
    await appendJank(rec);
    return c.json({ ok: true });
  });
  api.get('/client-jank', async (c) => c.json({ records: await readJank(num(c.req.query('limit')) ?? 50) }));

  api.put('/prefs', async (c) => {
    const patch = await c.req.json().catch(() => ({}));
    const prefs = writePrefs(storage, patch);
    // 监控设置(间隔/开关/阈值)即时生效:丢掉在途定时,按新设置马上采一次
    if (patch && typeof patch === 'object' && 'monitor' in patch) {
      sysmon?.prefsChanged();
      // 调短空闲退出阈值时立即生效,不等下一分钟的巡检
      void sweepIdleDispatches(prefs.monitor.idleExit).catch(() => {});
    }
    // 飞书中控启停即时生效:连 / 断长连接
    if (patch && typeof patch === 'object' && 'lark' in patch) lark?.applyPrefs();
    return c.json({ prefs });
  });

  /* ---------- 委派外部 agent(对话里的委派卡、草稿抽屉、设置 › 委派) ---------- */
  /** 某个 Claude 会话的全部委派(历史回看与接回会话时用;实时更新走派发通道的 delegate 事件) */
  api.get('/delegations', (c) => {
    const deps = delegationDeps();
    const sessionId = c.req.query('sessionId')?.trim();
    if (!deps || !sessionId) return c.json({ delegations: [] });
    return c.json({ delegations: listViews(deps, sessionId) });
  });
  api.get('/delegations/:id/draft', (c) => {
    const deps = delegationDeps();
    const draft = deps ? readDraft(deps, c.req.param('id')) : null;
    return draft ? c.json(draft) : c.json({ error: '没有这份草稿' }, 404);
  });
  api.get('/delegate/overview', async (c) => {
    const deps = delegationDeps();
    if (!deps) return c.json({ agents: [], pending: [], stats: null, off: true });
    return c.json(await delegateOverview(deps));
  });
  /** 连通与只读测试的一步(access / probe)。要真的起一次外部 agent,单步十几秒 */
  api.post('/delegate/agents/:id/test', async (c) => {
    const deps = delegationDeps();
    if (!deps) return c.json({ error: '委派功能未开启' }, 503);
    const body = (await c.req.json().catch(() => ({}))) as { step?: string };
    if (body.step !== 'access' && body.step !== 'probe') return c.json({ error: 'step 只能是 access 或 probe' }, 400);
    const r = await runSelfTest(deps, c.req.param('id'), body.step);
    return r ? c.json(r) : c.json({ error: '没有这个 agent' }, 404);
  });

  /* ---------- 飞书中控(设置 › 飞书) ---------- */
  api.get('/lark/status', async (c) => {
    if (!lark) return c.json({ error: 'lark bridge unavailable' }, 503);
    return c.json(await lark.status());
  });
  api.post('/lark/reconnect', async (c) => {
    if (!lark) return c.json({ error: 'lark bridge unavailable' }, 503);
    await lark.reconnect();
    return c.json(await lark.status());
  });
  /** 绑定码与解绑决定「谁能远程操作这台 Mac」:只接受本机直连,经反向代理进来的请求一律拒绝 */
  api.post('/lark/bind-code', (c) => {
    if (!lark) return c.json({ error: 'lark bridge unavailable' }, 503);
    if (!localOnly(c)) return c.json({ error: '只能在本机操作' }, 403);
    return c.json(lark.createBindCode());
  });
  api.delete('/lark/owner', (c) => {
    if (!lark) return c.json({ error: 'lark bridge unavailable' }, 503);
    if (!localOnly(c)) return c.json({ error: '只能在本机操作' }, 403);
    lark.unbind();
    return c.json({ ok: true });
  });
  api.post('/lark/test', async (c) => {
    if (!lark) return c.json({ error: 'lark bridge unavailable' }, 503);
    return c.json(await lark.sendTest());
  });

  /* ---------- 通知机器人(设置 › 飞书 › 通知机器人;定时任务的飞书通知通道) ---------- */
  const nb = async (c: Context, fn: (svc: NotifyBotService) => unknown | Promise<unknown>, opts: { local?: boolean } = {}) => {
    if (!notifyBots) return c.json({ error: 'notify bots unavailable' }, 503);
    // 增删机器人、改接收人决定「谁的凭证、发给谁」:只接受本机直连
    if (opts.local && !localOnly(c)) return c.json({ error: '只能在本机操作' }, 403);
    try {
      return c.json((await fn(notifyBots)) as object);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  };
  api.get('/lark/notify-bots', (c) => nb(c, (s) => s.list()));
  /** 验证凭证并读出名称头像。app_secret 只在这一跳经 stdin 交给 lark-cli,不落库、不回显 */
  api.post('/lark/notify-bots/verify', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return nb(c, (s) => s.verify(String(body.appId ?? ''), typeof body.appSecret === 'string' ? body.appSecret : undefined), { local: true });
  });
  api.post('/lark/notify-bots/discard', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return nb(c, async (s) => (await s.discard(String(body.appId ?? '')), { ok: true }), { local: true });
  });
  api.post('/lark/notify-bots', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return nb(c, async (s) => ({ bot: await s.add(String(body.appId ?? '')) }), { local: true });
  });
  api.delete('/lark/notify-bots/:id', (c) => nb(c, async (s) => (await s.remove(c.req.param('id')), s.snapshot()), { local: true }));
  api.post('/lark/notify-bots/:id/default', (c) => nb(c, (s) => (s.setDefault(c.req.param('id')), s.snapshot())));
  api.post('/lark/notify-bots/:id/test', (c) => nb(c, (s) => s.test(c.req.param('id'))));
  api.post('/lark/notify-bots/:id/bind', (c) => nb(c, (s) => s.startBind(c.req.param('id')), { local: true }));
  api.get('/lark/notify-bots/:id/bind', (c) => nb(c, (s) => s.bindState(c.req.param('id'))));

  /** 系统监控最新快照(实时推送走 /ws/sysmon;这里给调试与首屏兜底,无缓存时现采一次) */
  api.get('/sysmon', async (c) => {
    if (!sysmon) return c.json({ error: 'sysmon disabled' }, 503);
    return c.json(sysmon.latest() ?? (await sysmon.sampleOnce()));
  });

  api.get('/palette', async (c) => {
    const [dirs, agents] = await Promise.all([scanProjectDirs(config.claudeDir), listAgents()]);
    const names: string[] = [];
    for (const p of dirs) {
      if (config.projectNoisePatterns.some((re) => re.test(p.path) || re.test(p.encodedDir))) continue;
      if (!p.exists) continue;
      names.push(p.path.split('/').filter(Boolean).pop() ?? '');
    }
    for (const s of agents.sessions) names.push(s.project);
    for (const d of storage.allDispatches()) names.push(d.cwd.split('/').filter(Boolean).pop() ?? '');
    const map = storage.assignPalette(names.filter(Boolean));
    return c.json({ idx: Object.fromEntries(map) });
  });

  api.get('/sessions/:sessionId/replay', async (c) => {
    const replay = await sessionReplay(c.req.param('sessionId'));
    if (!replay) return c.json({ error: 'session not found' }, 404);
    return c.json(replay);
  });

  api.get('/skills', async (c) =>
    c.json({
      skills: await listSkills(storage),
      usageCaliber: USAGE_CALIBER,
      usageComputedAt: lastScanTime(),
    }),
  );

  /** 单技能近 30 天逐日触发次数(抽屉迷你柱);只读索引,不触发扫描 */
  api.get('/skills/:name/usage-daily', (c) =>
    c.json({ days: skillDailySeries(storage, c.req.param('name')), span: DAILY_SPAN }),
  );

  api.get('/memories', async (c) => c.json({ memories: await listMemories(storage) }));

  // ---------- 旁路提问记录 ----------
  api.get('/sessions/:id/side-questions', (c) =>
    c.json({ records: storage.listSideQuestions(c.req.param('id')) }),
  );
  /** 「存为经验」:把一问一答沉成 reference 类 memory(铁律 2 例外①),文件路径回填到记录 */
  api.post('/side-questions/:id/memory', async (c) => {
    const id = Number(c.req.param('id'));
    const rec = Number.isFinite(id) ? storage.getSideQuestion(id) : null;
    if (!rec) return c.json({ error: '旁路记录不存在' }, 404);
    if (rec.memoryFile) return c.json({ ok: true, file: rec.memoryFile, existed: true });
    const body = (await c.req.json().catch(() => ({}))) as { cwd?: string; confirm?: boolean };
    if (!body.confirm) return c.json({ error: '写 memory 需要二次确认(confirm: true)' }, 400);
    if (!body.cwd) return c.json({ error: '缺少 cwd' }, 400);
    const file = await writeMemory({
      cwd: body.cwd,
      name: rec.question,
      description: rec.question,
      type: 'reference',
      body: `**问**:${rec.question}\n\n**答**:${rec.answer}\n\n来源:璇玑旁路提问(/btw),会话 ${rec.sessionId}`,
    });
    storage.markSideQuestionMemory(id, file);
    return c.json({ ok: true, file });
  });

  // ---------- 经验的编辑 / 删除 / 恢复(铁律 2 例外④:用户在经验页显式触发) ----------
  const memErr = (e: unknown) => {
    if (e instanceof MemoryEditError) return { body: { error: e.message, ...e.extra }, status: e.status };
    throw e;
  };
  api.get('/memories/detail', async (c) => {
    try {
      return c.json({ memory: await memoryDetail(c.req.query('file')) });
    } catch (e) {
      const r = memErr(e);
      return c.json(r.body, r.status);
    }
  });
  api.put('/memories', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    try {
      return c.json({ memory: await updateMemory({ file: body.file, ...body }) });
    } catch (e) {
      const r = memErr(e);
      return c.json(r.body, r.status);
    }
  });
  api.post('/memories/delete', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { file?: unknown; mode?: unknown; confirm?: boolean };
    if (!body.confirm) return c.json({ error: '删除经验需要二次确认(confirm: true)' }, 400);
    try {
      return c.json({ trashed: await deleteMemory({ file: body.file, mode: body.mode }) });
    } catch (e) {
      const r = memErr(e);
      return c.json(r.body, r.status);
    }
  });
  api.get('/memories/trash', async (c) => c.json({ trash: await listTrash() }));
  api.post('/memories/trash/:id/restore', async (c) => {
    try {
      return c.json({ ok: true, ...(await restoreMemory(c.req.param('id'))) });
    } catch (e) {
      const r = memErr(e);
      return c.json(r.body, r.status);
    }
  });

  api.get('/memories/search', async (c) => {
    const q = c.req.query('q')?.trim() ?? '';
    if (!q) return c.json({ memories: [] });
    return c.json({ memories: await searchMemories(storage, q) });
  });

  /** 任务总结(wrapup 卡):只读扫 ~/.claude/worklog,支持窗口/项目/状态/关键词过滤 */
  api.get('/worklog', async (c) => {
    const status = c.req.query('status');
    const cards = await queryWorklog({
      start: num(c.req.query('start')),
      end: num(c.req.query('end')),
      project: c.req.query('project')?.trim() || undefined,
      status: status && status !== 'all' ? (status as WorklogCard['status']) : undefined,
      q: c.req.query('q')?.trim() || undefined,
    });
    return c.json({ cards });
  });

  // ---------- 待办(自有数据) ----------

  api.get('/todos', async (c) => c.json({ todos: storage.listTodos() }));

  /**
   * 新建待办。project 宽松匹配(见 services/todos.resolveProject):
   * web 传绝对路径,Raycast 等外部脚本传手打短名,匹配不上就存「未指定」而不是报错。
   */
  api.post('/todos', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const invalid = validateTitle(body.title);
    if (invalid) return c.json(invalid, 400);
    const { cwd, project } = await resolveProject(
      typeof body.cwd === 'string' && body.cwd ? body.cwd : typeof body.project === 'string' ? body.project : null,
    );
    const todo = storage.createTodo({
      title: String(body.title).trim(),
      cwd,
      project,
      source: body.source === 'external' ? 'external' : 'web',
    });
    return c.json({ todo }, 201);
  });

  api.patch('/todos/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!storage.getTodo(id)) return c.json({ error: 'not found' }, 404);
    const body = await c.req.json().catch(() => ({}));
    const patch: Record<string, unknown> = {};
    if (body.title !== undefined) {
      const invalid = validateTitle(body.title);
      if (invalid) return c.json(invalid, 400);
      patch.title = String(body.title).trim();
    }
    if (body.status !== undefined) {
      if (!isTodoStatus(body.status)) return c.json({ error: 'status 需为 open/doing/done' }, 400);
      Object.assign(patch, statusPatch(body.status));
    }
    // cwd 显式传 null = 清空归属;传字符串走同一套宽松匹配
    if (body.cwd !== undefined || body.project !== undefined) {
      const { cwd, project } = await resolveProject(
        typeof body.cwd === 'string' ? body.cwd : typeof body.project === 'string' ? body.project : null,
      );
      patch.cwd = cwd;
      patch.project = project;
    }
    if (body.sessionId !== undefined) {
      patch.sessionId = typeof body.sessionId === 'string' && body.sessionId ? body.sessionId : null;
    }
    if (Object.keys(patch).length === 0) return c.json({ error: '没有可更新的字段' }, 400);
    storage.updateTodo(id, patch);
    return c.json({ todo: storage.getTodo(id) });
  });

  api.delete('/todos/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!storage.getTodo(id)) return c.json({ error: 'not found' }, 404);
    storage.deleteTodo(id);
    return c.json({ ok: true });
  });

  /* ---------- 提示词库(自有 SQLite,跨设备) ---------- */
  api.get('/prompts', async (c) => c.json({ prompts: storage.listPrompts(), pinMax: PIN_MAX }));

  api.post('/prompts', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const r = normalizePrompt(body);
    if ('error' in r) return c.json({ error: r.error }, 400);
    const all = storage.listPrompts();
    const dup = trigTaken(all, r.ok.trig);
    if (dup) return c.json({ error: `触发词 /p ${r.ok.trig} 已被「${dup.name}」占用` }, 409);
    if (pinOverLimit(all, r.ok)) return c.json({ error: `最多钉选 ${PIN_MAX} 条,先取消一条` }, 400);
    return c.json({ prompt: storage.createPrompt(r.ok) }, 201);
  });

  api.patch('/prompts/:id', async (c) => {
    const id = Number(c.req.param('id'));
    const cur = storage.getPrompt(id);
    if (!cur) return c.json({ error: 'not found' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const r = normalizePrompt(body, cur);
    if ('error' in r) return c.json({ error: r.error }, 400);
    const all = storage.listPrompts();
    const dup = trigTaken(all, r.ok.trig, id);
    if (dup) return c.json({ error: `触发词 /p ${r.ok.trig} 已被「${dup.name}」占用` }, 409);
    if (pinOverLimit(all, r.ok, id)) return c.json({ error: `最多钉选 ${PIN_MAX} 条,先取消一条` }, 400);
    storage.updatePrompt(id, r.ok);
    return c.json({ prompt: storage.getPrompt(id) });
  });

  /** 插入一次:前端解析完变量填进输入框后上报,只做计数 */
  api.post('/prompts/:id/use', async (c) => {
    const id = Number(c.req.param('id'));
    if (!storage.getPrompt(id)) return c.json({ error: 'not found' }, 404);
    storage.bumpPromptUse(id);
    return c.json({ prompt: storage.getPrompt(id) });
  });

  api.delete('/prompts/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!storage.getPrompt(id)) return c.json({ error: 'not found' }, 404);
    storage.deletePrompt(id);
    return c.json({ ok: true });
  });

  /** ?range=today|7d(非法值退回 today)。/usage/today 是既有路径,固定 today 口径 */
  const usageHandler = (fixed?: UsageRange) => async (c: Context) => {
    const q = c.req.query('range');
    const range: UsageRange = fixed ?? (isUsageRange(q) ? q : 'today');
    const board = await sessionsBoard(storage);
    return c.json(await usageReport(range, usageNameResolver(board, storage)));
  };
  api.get('/usage', usageHandler());
  api.get('/usage/today', usageHandler('today'));
  /** Weekly 用量曲线:近 7 天官方周额度读数 + 小时级会话成本构成 */
  api.get('/weekly-usage', async (c) => c.json(await weeklyUsageReport(storage, activeWeeklySampler())));

  // ---------- M2 写操作与派发辅助 ----------

  /** 桌面壳外链兜底:Pake/Tauri 壳内 Tauri IPC 未注入时,target=_blank 的新窗口请求会被
   *  WKWebView 吞掉(点了没反应)。后端与壳同机,由后端 `open <url>` 唤起系统默认浏览器。
   *  仅放行 http/https;execFile 参数数组传参,无 shell 注入面。不触碰 ~/.claude,只读铁律不涉及。 */
  api.post('/open-url', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    let url: URL;
    try {
      url = new URL(String(body.url ?? ''));
    } catch {
      return c.json({ error: 'url 非法' }, 400);
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return c.json({ error: '仅允许 http/https 链接' }, 400);
    }
    try {
      await execFileP('open', [url.href], { timeout: 10_000 });
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: `唤起系统浏览器失败: ${e instanceof Error ? e.message : String(e)}` }, 500);
    }
  });

  /** 回答里的本地 HTML 路径(有无 file:// 前缀)点击兜底:浏览器不许 http 页面打开 file://,
   *  由后端 `open <路径>` 交系统默认浏览器。只放行存在的 .html/.htm(见 services/local-html)。 */
  api.post('/open-local-html', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const r = resolveLocalHtml(body.path);
    if (!r.ok) return c.json({ error: r.error }, r.status);
    try {
      await execFileP('open', [r.path], { timeout: 10_000 });
      return c.json({ ok: true, path: r.path });
    } catch (e) {
      return c.json({ error: `打开失败: ${e instanceof Error ? e.message : String(e)}` }, 500);
    }
  });

  /** 技能启停:铁律例外②——显式触发 + confirm 双确认,目录移动可逆 */
  api.post('/skills/:name/toggle', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (body.confirm !== true) return c.json({ error: '需要 confirm: true(二次确认)' }, 400);
    if (typeof body.enable !== 'boolean') return c.json({ error: '需要 enable: boolean' }, 400);
    const r = await moveSkill(config.claudeDir, c.req.param('name'), body.enable);
    if (!r.ok) return c.json({ error: r.error }, 409);
    // 同步修正斜杠命令兜底目录,接口返回时新派发页重拉即可见(不等 watcher 的 500ms 防抖)
    await syncSlashCatalogWithSkills().catch(() => {});
    return c.json({ ok: true });
  });

  /** 插件启停:铁律例外②(2026-11-27 批准)——显式触发 + confirm,走 claude plugin enable/disable,可逆 */
  api.post('/plugins/:id/toggle', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (body.confirm !== true) return c.json({ error: '需要 confirm: true(二次确认)' }, 400);
    if (typeof body.enable !== 'boolean') return c.json({ error: '需要 enable: boolean' }, 400);
    const id = c.req.param('id');
    // 只允许操作已安装的 user 级插件,不把任意字符串交给 CLI
    const installed = await scanInstalledPlugins(config.claudeDir);
    if (!installed.some((p) => p.info.id === id)) return c.json({ error: `未安装的插件:${id}` }, 404);
    const r = await setPluginEnabled(config.claudeDir, id, body.enable);
    if (!r.ok) return c.json({ error: r.error }, 409);
    // 同步修正斜杠命令兜底目录,接口返回时新派发页重拉即可见(不等 watcher 的 500ms 防抖)
    await syncSlashCatalogWithSkills().catch(() => {});
    return c.json({ ok: true });
  });

  /** web 会话重命名:display-name 覆盖存自有 SQLite,终端存活会话拒绝 */
  api.put('/sessions/:sessionId/name', async (c) => {
    const sessionId = c.req.param('sessionId');
    const body = await c.req.json().catch(() => ({}));
    const name = String(body.name ?? '').trim();
    if (!name || name.length > 80) return c.json({ error: 'name 需为 1-80 字符' }, 400);
    const check = await canResume(sessionId);
    if (!check.ok) return c.json({ error: check.reason }, 403);
    storage.setSessionName(sessionId, name);
    return c.json({ ok: true });
  });

  /** 跨目录交接(方案二):生成上一会话的结构化摘要,由前端注入新会话首条消息 */
  api.post('/dispatch/handoff', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const sessionId = String(body.sessionId ?? '');
    const replay = await sessionReplay(sessionId);
    if (!replay) return c.json({ error: '找不到会话记录' }, 404);
    const transcript = replay.events
      .filter((e) => e.kind === 'user' || e.kind === 'assistant')
      .slice(-40)
      .map((e) => `${e.kind === 'user' ? '用户' : 'Claude'}: ${(e as { text: string }).text}`)
      .join('\n');
    try {
      const summary = await summarizeForHandoff(transcript);
      return c.json({ summary, from: replay.title ?? sessionId.slice(0, 8) });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  /**
   * 看板「关闭」会话:自有隐藏列表(不写 ~/.claude,可逆);
   * 进程内存活的派发会话额外真正结束其子进程;终端存活/运行中的 bg 任务拒绝。
   */
  api.post('/sessions/:sessionId/close', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    const body = await c.req.json().catch(() => ({}));
    if (body.confirm !== true) return c.json({ error: '需要 confirm: true(二次确认)' }, 400);
    // 自家存活的派发会话:结束子进程 + 隐藏
    if (await endDispatchBySessionId(sessionId)) {
      storage.hideSession(sessionId);
      return c.json({ ok: true, ended: true });
    }
    const agents = await listAgents();
    const live = agents.sessions.find((s) => s.sessionId === sessionId);
    if (live?.readonly) return c.json({ error: '终端存活的交互会话只读,请在终端里退出' }, 403);
    if (live?.kind === 'background' && live.state === 'running') {
      return c.json({ error: '运行中的后台任务不能从璇玑关闭,等它完成或在终端 claude agents 处理' }, 409);
    }
    storage.hideSession(sessionId);
    return c.json({ ok: true, ended: false });
  });

  /**
   * 手动归档(看板拖到「已完成」):自有覆盖表,~/.claude 不动。
   * 运行中/等待输入的会话拒绝——那是真实进行态,归档没有意义。
   */
  api.put('/sessions/:sessionId/archive', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    const board = await sessionsBoard(storage);
    const found = (Object.keys(board.columns) as SessionState[])
      .flatMap((k) => board.columns[k])
      .find((s) => s.sessionId === sessionId);
    if (!found) return c.json({ error: '会话不在看板上' }, 404);
    if (found.state === 'running' || found.state === 'blocked') {
      return c.json({ error: '运行中/等待输入的会话不能归档' }, 409);
    }
    storage.archiveSession(sessionId, found.lastOutputAt);
    // 验收通过 = 归档:先跑清单里的 cleanup 项,再兜底停掉本会话名下仍活着的验收环境。
    // 放在这里而不是前端,是因为归档有多个入口(拖拽/按钮/快捷键),收尾必须在唯一的消费侧生效
    // ——与「角标 markSeen 写在消费侧」同一教训(memory: unread-badge-multi-entry-paths)。
    let cleaned: string[] = [];
    if (found.cwd) {
      try {
        cleaned = await resolveSessionCleanup(storage, sessionId, found.cwd);
      } catch (e) {
        console.warn(`[runbook] 归档收尾失败 ${sessionId}:`, e);
      }
    }
    return c.json({ ok: true, cleaned });
  });

  /** 撤销归档:卡片回归推导态(会话重新活跃时后端也会自动撤销) */
  api.delete('/sessions/:sessionId/archive', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    storage.unarchiveSession(sessionId);
    return c.json({ ok: true });
  });

  /**
   * 挂起(验收中 →「挂起」):看过了、暂时不处理,卡片放回空闲停车场。
   * 与归档同样拒绝进行态——运行中/等待输入的会话没有「暂时不处理」这一说。
   */
  api.put('/sessions/:sessionId/suspend', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    const board = await sessionsBoard(storage);
    const found = (Object.keys(board.columns) as SessionState[])
      .flatMap((k) => board.columns[k])
      .find((s) => s.sessionId === sessionId);
    if (!found) return c.json({ error: '会话不在看板上' }, 404);
    if (found.state === 'running' || found.state === 'blocked') {
      return c.json({ error: '运行中/等待输入的会话不能挂起' }, 409);
    }
    storage.suspendSession(sessionId, found.lastOutputAt);
    return c.json({ ok: true });
  });

  /** 撤销挂起:卡片回验收中(会话重新产出时后端也会自动撤销) */
  api.delete('/sessions/:sessionId/suspend', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    storage.unsuspendSession(sessionId);
    return c.json({ ok: true });
  });

  /** resume 前的所有权预检(前端在跳转派发页前调用) */
  api.get('/sessions/:sessionId/can-resume', async (c) => {
    return c.json(await canResume(c.req.param('sessionId')));
  });

  /** 已关闭(隐藏)会话清单:/resume 弹窗数据源;cwd 过滤当前项目 */
  api.get('/sessions/closed', async (c) => {
    const cwd = c.req.query('cwd')?.trim() || undefined;
    return c.json({ sessions: await closedSessions(storage, cwd) });
  });

  /** 恢复已关闭会话:hide 的逆操作(自有隐藏列表删行,~/.claude 不涉及),卡片回看板 */
  api.post('/sessions/:sessionId/unhide', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    storage.unhideSession(sessionId);
    return c.json({ ok: true });
  });

  // ---------- 周回顾 ----------

  /** 周活动聚合:默认最近 7 天;start/end 为 epoch ms,窗口封顶 32 天 */
  api.get('/weekly-review', async (c) => {
    const now = Date.now();
    const end = num(c.req.query('end')) ?? now;
    const start = num(c.req.query('start')) ?? end - 7 * DAY;
    if (!(start < end) || end - start > 32 * DAY) {
      return c.json({ error: 'start/end 需为 ms 且 0 < end - start ≤ 32 天' }, 400);
    }
    return c.json(await weeklyReview(storage, start, end));
  });

  /** 手动生成周报草稿:走派发通道(看板可跟踪),立即返回草稿 id,前端轮询 drafts */
  api.post('/weekly-review/draft', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const end = num(body.end) ?? Date.now();
    const start = num(body.start) ?? end - 7 * DAY;
    if (!(start < end) || end - start > 32 * DAY) {
      return c.json({ error: 'start/end 需为 ms 且 0 < end - start ≤ 32 天' }, 400);
    }
    const model = typeof body.model === 'string' && body.model ? body.model : undefined;
    try {
      return c.json(await startWeeklyDraft(storage, { start, end, model }));
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
    }
  });

  /** 草稿列表(倒序,含 running/done/error),前端按窗口过滤与轮询 */
  api.get('/weekly-review/drafts', async (c) => {
    return c.json({ drafts: storage.listDrafts() });
  });

  api.get('/crons', async (c) => {
    const system = await readCrontab();
    return c.json({
      app: scheduler.list(),
      system,
      caliber: 'app 为璇玑应用内调度器(croner);system 来自 crontab -l 只读输出(过滤注释与空行),仅展示不接管',
    });
  });

  // ---------- 定时任务(M3) ----------

  const PERMISSION_MODES = new Set(['default', 'acceptEdits', 'plan', 'bypassPermissions']);

  function validateJobBody(body: Record<string, unknown>): { error: string } | null {
    if (body.kind !== 'once' && body.kind !== 'cron') return { error: 'kind 需为 once 或 cron' };
    if (typeof body.name !== 'string' || !body.name.trim()) return { error: 'name 不能为空' };
    if (typeof body.prompt !== 'string' || !body.prompt.trim()) return { error: 'prompt 不能为空' };
    if (typeof body.cwd !== 'string' || !body.cwd.trim()) return { error: 'cwd 不能为空' };
    if (body.permissionMode !== undefined && !PERMISSION_MODES.has(String(body.permissionMode))) {
      return { error: `permissionMode 需为 ${[...PERMISSION_MODES].join('/')}` };
    }
    if (body.kind === 'once' && !num(body.runAt)) return { error: 'once 任务需要 runAt(未来时间,epoch ms)' };
    if (body.kind === 'cron' && (typeof body.cronExpr !== 'string' || !body.cronExpr.trim())) {
      return { error: 'cron 任务需要 cronExpr' };
    }
    if (body.maxBudgetUsd !== undefined && body.maxBudgetUsd !== null && !num(body.maxBudgetUsd)) {
      return { error: 'maxBudgetUsd 需为正数或省略(不限)' };
    }
    return null;
  }

  /**
   * 定时会话不进看板,「定时」页是它们唯一的入口:附上本进程内仍在的派发会话 id,
   * 前端据此 attach 接回原事件流(审批/续接),而不是对一个活着的会话再 --resume 起第二个 CLI 进程。
   */
  const liveDispatchIdOf = (sessionId: string | null) =>
    (sessionId ? findDispatchBySessionId(sessionId)?.id : undefined) ?? null;

  /** 任务的飞书通知机器人:'none' / 'xuanji' / app_id;其它形状一律当未提供 */
  const notifyBotOf = (v: unknown): string | undefined =>
    typeof v === 'string' && /^(none|xuanji|cli_[A-Za-z0-9]+)$/.test(v) ? v : undefined;

  api.get('/schedules', async (c) =>
    c.json({ jobs: scheduler.list().map((j) => ({ ...j, liveDispatchId: liveDispatchIdOf(j.resultSessionId) })) }),
  );

  api.post('/schedules', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const invalid = validateJobBody(body);
    if (invalid) return c.json(invalid, 400);
    try {
      const job = scheduler.create({
        kind: body.kind,
        name: String(body.name).trim(),
        prompt: String(body.prompt).trim(),
        cwd: String(body.cwd).trim(),
        model: typeof body.model === 'string' && body.model ? body.model : undefined,
        permissionMode: body.permissionMode ? String(body.permissionMode) : 'default',
        maxBudgetUsd: num(body.maxBudgetUsd),
        runAt: num(body.runAt),
        cronExpr: typeof body.cronExpr === 'string' ? body.cronExpr : undefined,
        notifyBot: notifyBotOf(body.notifyBot),
      });
      return c.json({ job }, 201);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  api.get('/schedules/:id', async (c) => {
    const job = scheduler.get(c.req.param('id'));
    if (!job) return c.json({ error: 'not found' }, 404);
    return c.json({ job });
  });

  api.patch('/schedules/:id', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (body.permissionMode !== undefined && !PERMISSION_MODES.has(String(body.permissionMode))) {
      return c.json({ error: `permissionMode 需为 ${[...PERMISSION_MODES].join('/')}` }, 400);
    }
    const patch: UpdateJobInput = {
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
      prompt: typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt.trim() : undefined,
      cwd: typeof body.cwd === 'string' && body.cwd.trim() ? body.cwd.trim() : undefined,
      model: body.model !== undefined ? (typeof body.model === 'string' && body.model ? body.model : null) : undefined,
      permissionMode: typeof body.permissionMode === 'string' ? body.permissionMode : undefined,
      maxBudgetUsd: body.maxBudgetUsd !== undefined ? (num(body.maxBudgetUsd) ?? null) : undefined,
      runAt: body.runAt !== undefined ? (num(body.runAt) ?? null) : undefined,
      cronExpr: typeof body.cronExpr === 'string' ? body.cronExpr : undefined,
      notifyBot: notifyBotOf(body.notifyBot),
    };
    try {
      const job = scheduler.update(c.req.param('id'), patch);
      return c.json({ job });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  api.delete('/schedules/:id', async (c) => {
    if (!scheduler.get(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    scheduler.remove(c.req.param('id'));
    return c.json({ ok: true });
  });

  /** 运行历史:逐期一行,倒序;limit 默认 7(折叠态摘要),?limit=all 或大数字取完整历史(「查看全部」) */
  api.get('/schedules/:id/runs', async (c) => {
    if (!scheduler.get(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    const limitParam = c.req.query('limit');
    const limit = limitParam === 'all' ? 100_000 : (num(limitParam) ?? 7);
    const { runs, total } = scheduler.runs(c.req.param('id'), limit);
    return c.json({ runs: runs.map((r) => ({ ...r, liveDispatchId: liveDispatchIdOf(r.sessionId) })), total });
  });

  api.post('/schedules/:id/run-now', async (c) => {
    if (!scheduler.runNow(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    return c.json({ ok: true });
  });

  api.post('/schedules/:id/pause', async (c) => {
    if (!scheduler.pause(c.req.param('id'))) return c.json({ error: '任务不存在,或一次性任务已结束' }, 400);
    return c.json({ ok: true });
  });

  api.post('/schedules/:id/resume', async (c) => {
    if (!scheduler.resume(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    return c.json({ ok: true });
  });

  /** 一次性任务取消(尚未触发时);周期任务用 /pause */
  api.post('/schedules/:id/cancel', async (c) => {
    if (!scheduler.cancel(c.req.param('id'))) return c.json({ error: 'not found' }, 404);
    return c.json({ ok: true });
  });

  // ---------- launchd 任务(铁律 2 例外⑤)----------
  // 范围外 / com.xuanji.backend 在 service 层一律当作不存在,写操作到不了别的任务

  const launchdErr = (c: Context, e: unknown) => c.json({ error: e instanceof Error ? e.message : String(e) }, 400);

  api.get('/launchd/jobs', async (c) => {
    if (!launchd) return c.json({ jobs: [], match: '', error: 'launchd 管理未启用' });
    try {
      return c.json({ jobs: await launchd.list(), match: launchd.match });
    } catch (e) {
      // launchctl 不可用时整页不挂:璇玑任务照常显示,launchd 部分给出原因
      return c.json({ jobs: [], match: launchd.match, error: e instanceof Error ? e.message : String(e) });
    }
  });

  api.get('/launchd/jobs/:label/logs', async (c) => {
    if (!launchd) return c.json({ error: 'not found' }, 404);
    try {
      return c.json(await launchd.logs(c.req.param('label')));
    } catch (e) {
      return launchdErr(c, e);
    }
  });

  api.post('/launchd/jobs/:label/:op{enable|disable|kickstart|restart}', async (c) => {
    if (!launchd) return c.json({ error: 'not found' }, 404);
    const label = c.req.param('label');
    const op = c.req.param('op');
    try {
      if (op === 'enable' || op === 'disable') await launchd.setEnabled(label, op === 'enable');
      else await launchd.kickstart(label, op === 'restart');
      return c.json({ ok: true });
    } catch (e) {
      return launchdErr(c, e);
    }
  });

  /** 改显示名(只写璇玑库)与 / 或 执行时间(备份后改写 plist 并重新加载) */
  api.patch('/launchd/jobs/:label', async (c) => {
    if (!launchd) return c.json({ error: 'not found' }, 404);
    const body = await c.req.json().catch(() => ({}));
    const label = c.req.param('label');
    try {
      let backup: string | undefined;
      if (typeof body.cron === 'string') backup = (await launchd.setSchedule(label, body.cron)).backup;
      if (body.alias !== undefined) await launchd.setAlias(label, typeof body.alias === 'string' ? body.alias : null);
      return c.json({ ok: true, backup });
    } catch (e) {
      return launchdErr(c, e);
    }
  });

  /** 执行时间输入框的实时预览;target=launchd 附加 launchd 的编辑约束 */
  api.get('/cron/preview', async (c) => {
    const expr = c.req.query('expr') ?? '';
    const target = c.req.query('target') === 'launchd' ? 'launchd' : 'xuanji';
    return c.json(previewCron(expr, target));
  });

  // ---------- 验收面板(Acceptance Runbook)----------

  /** 会话在看板上的记录:面板所有操作都要先拿到它的 cwd(清单文件与执行目录都由它定) */
  const findOnBoard = async (sessionId: string) => {
    const board = await sessionsBoard(storage);
    return (Object.keys(board.columns) as SessionState[])
      .flatMap((k) => board.columns[k])
      .find((s) => s.sessionId === sessionId);
  };

  /**
   * 某会话的验收面板数据。404 与「没有清单」是两回事:
   * 会话不在看板上才 404;有会话但没清单返回 {runbook:null},前端据此不渲染面板(退化路径)。
   */
  api.get('/sessions/:sessionId/runbook', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    const found = await findOnBoard(sessionId);
    if (!found?.cwd) return c.json({ error: '会话不在看板上' }, 404);
    return c.json({ runbook: resolveRunbook(storage, sessionId, found.cwd) });
  });

  /** 执行预置 HTTP 请求。不走 WS:它是一问一答,没有流式输出 */
  api.post('/sessions/:sessionId/runbook/request', async (c) => {
    const sessionId = c.req.param('sessionId');
    if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return c.json({ error: 'bad sessionId' }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { itemId?: string; confirmed?: boolean };
    const found = await findOnBoard(sessionId);
    if (!found?.cwd) return c.json({ error: '会话不在看板上' }, 404);
    const rb = resolveRunbook(storage, sessionId, found.cwd);
    const item = rb?.items.find((i) => i.id === body.itemId && i.type === 'request');
    if (!item) return c.json({ error: '请求项不存在' }, 404);
    const r = await runRequest(item, body.confirmed);
    return c.json(r, r.ok ? 200 : 400);
  });

  /** 仪表盘「运行中的验收环境」:跨会话列出仍活着的 service,防止攒僵尸进程占端口 */
  api.get('/runbook/live', (c) => c.json({ items: liveEnvironments() }));

  /** 项目级模板列表(?project=<真实路径>);不带 project 返回全部 */
  api.get('/runbook/templates', (c) => {
    const project = c.req.query('project');
    return c.json({ templates: storage.listRunbookTemplates(project || undefined) });
  });

  /**
   * 新建/更新模板。version 由后端递增而非调用方传:
   * 实例按 (id, version) 锁定引用,版本号是这套引用的锚,不能让调用方自己编。
   */
  api.put('/runbook/templates/:id', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as Partial<RunbookTemplate>;
    if (!body.project || !body.name || !Array.isArray(body.items)) {
      return c.json({ error: '需要 project / name / items' }, 400);
    }
    const prev = storage.getRunbookTemplate(id);
    const now = Date.now();
    const tpl: RunbookTemplate = {
      id,
      project: body.project,
      name: body.name,
      version: (prev?.version ?? 0) + 1,
      status: body.status ?? prev?.status ?? 'draft',
      source: body.source ?? prev?.source ?? 'user',
      items: (body.items as RunbookItem[]).map((i) => ({ ...i, origin: 'template' as const })),
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    storage.upsertRunbookTemplate(tpl);
    return c.json({ ok: true, template: tpl });
  });

  api.delete('/runbook/templates/:id', (c) => {
    storage.deleteRunbookTemplate(c.req.param('id'));
    return c.json({ ok: true });
  });

  return api;
}
