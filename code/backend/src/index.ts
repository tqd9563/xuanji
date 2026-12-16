import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import { config } from './config.js';
import { createApi } from './api/routes.js';
import { attachWs } from './ws.js';
import { Storage } from './storage/db.js';
import { SchedulerService } from './services/scheduler.js';
import { LaunchdService } from './services/launchd.js';
import { LaunchdAdapter } from './adapters/launchd.js';
import { setNotifyGate } from './adapters/notify.js';
import { readPrefs } from './services/prefs.js';
import { refreshSkillUsage } from './services/skill-usage.js';
import { live2dContentType, resolveLive2dFile } from './services/live2d.js';
import { warmModelCatalog } from './services/models.js';
import { SysmonSampler } from './services/sysmon/sampler.js';
import { abortAllDelegations, configureDelegation, sweepIdleDispatches } from './services/dispatch.js';
import { GeminiCliAdapter } from './adapters/gemini-cli.js';
import { TerminalManager } from './services/terminal.js';
import { LarkBridge } from './services/lark/bridge.js';
import { NotifyBotService } from './services/lark/notify-bots.js';
import { WeeklyUsageSampler, installWeeklySampler } from './services/weekly-usage.js';

const storage = new Storage(config.dataDir);
// 通知机器人:定时任务会话经它私聊用户(凭证由 lark-cli 配置档保管)
const notifyBots = new NotifyBotService(storage);
// 委派:Claude 为主力,用户点名(@gemini)时可把审方案、写文档等只读的活交给外部 agent。
// 必须在任何派发会话创建之前注入——会话构造时就决定要不要带上委派工具。
if (config.delegateEnabled) {
  storage.sweepStaleDelegations();
  const gemini = new GeminiCliAdapter({ policyDir: path.join(config.delegationsDir, '.policy') });
  configureDelegation({
    storage,
    adapters: new Map([[gemini.id, gemini]]),
    rootDir: config.delegationsDir,
    // 每次委派现读设置:在 设置 › 委派 里改完,下一次委派即生效
    settings: () => {
      const d = readPrefs(storage).delegate;
      return { maxCalls: d.maxCalls, timeoutMs: d.timeoutMin * 60_000, agents: { gemini: d.gemini } };
    },
  });
  // 外部 agent 是独立进程组,后端被终止时不会跟着走:先把它们带走,再把同一个信号原样发回给自己。
  // 用 once + 重发而不是 exit(0),退出方式仍是「被信号终止」,不改变 launchd「非正常退出才重启」的语义。
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    process.once(sig, () => {
      abortAllDelegations();
      process.kill(process.pid, sig);
    });
  }
}
const scheduler = new SchedulerService(storage, notifyBots);
// launchd 管理(铁律 2 例外⑤):本机 LaunchAgent 与璇玑任务同列在「定时」页
const launchd = new LaunchdService(
  new LaunchdAdapter({ agentsDir: config.launchAgentsDir, backupDir: config.launchdBackupDir }),
  storage,
  config.launchdMatch,
);
// 系统监控:有页面订阅才采;「无人查看时暂停」关掉时常驻
const sysmon = new SysmonSampler(storage);
sysmon.start();
// 全局终端:shell 会话跟后端进程走,页面刷新/切视图不杀。后端退出时 pty 主端随之关闭,
// shell 收到 SIGHUP 自行退出——不另挂信号处理:exit(0) 会改变 launchd「非正常退出才重启」的语义
const terminals = new TerminalManager();
// 飞书中控:观察全部派发会话,启用时与飞书保持长连接(凭证由 lark-cli 配置档保管)
const lark = new LarkBridge(storage);
lark.start();
// 空闲自动退出:每分钟巡检一次,阈值每次现读偏好(设置改动下一次巡检即生效;PUT /prefs 时另会立即巡检)
setInterval(() => {
  void sweepIdleDispatches(readPrefs(storage).monitor.idleExit).catch(() => {});
}, 60_000).unref();
// 通知按「设置 › 通知」过滤:范围与事件取与,两者都开才发
setNotifyGate((scope, kind) => {
  const { notify } = readPrefs(storage);
  return notify[scope] && notify[kind];
});
// Weekly 用量曲线:整点探针(本小时无样本才起空会话拉 usage,0 token)+ 派发会话回合边界顺带落库
const weeklySampler = new WeeklyUsageSampler(storage);
installWeeklySampler(weeklySampler);
weeklySampler.start();
scheduler.init(); // 重启不丢任务:重新加载全部 pending/blocked 任务并注册 croner 触发器

// 技能触发索引预热:冷库首扫要读近百万行 jsonl(实测 ~5s),放后台跑,
// 让第一次打开技能页就有数;失败不影响启动,下次请求会再触发增量扫描。
void refreshSkillUsage(storage).catch((e) => console.error('[xuanji] skill usage scan failed:', e));
// 模型目录预热:CLI 版本变了才起空会话拉一次(~8s、0 token),否则直接用缓存;失败前端有兜底清单
void warmModelCatalog(storage)
  .then((r) => r !== 'hit' && console.log(`[xuanji] model catalog ${r}`))
  .catch(() => {});

const app = new Hono();

app.route('/api', createApi(storage, scheduler, sysmon, terminals, lark, notifyBots, launchd));

// 看板娘模型文件。必须注册在下面的 SPA 兜底(app.get('*'))之前,否则会被兜底吃掉,
// 前端拿到 200 + text/html 冒充 moc3,报错含糊难查(同 /assets/* 那条的教训)。
// 模型体积大且只在本机读,带 immutable 长缓存;文件变了目录指纹会变,前端换 URL 即绕开。
app.get('/live2d/*', (c) => {
  const rel = c.req.path.slice('/live2d/'.length);
  const abs = resolveLive2dFile(config.live2dDir, rel);
  if (!abs) return c.notFound();
  const body = fs.readFileSync(abs);
  c.header('Content-Type', live2dContentType(abs));
  c.header('Cache-Control', 'private, max-age=86400');
  return c.body(body);
});

// 生产模式:若前端已构建,由后端直接托管 SPA。
// HTML 入口(URL 固定但内容随构建变)必须 no-cache:否则 Pake 壳的 WKWebView 会一直用缓存里的
// 旧 HTML,而 vite 每次构建给 JS/CSS 换新 hash,旧 HTML 连同旧包一起从缓存跑起来——界面看着正常,
// 新改动却怎么都不生效(2026-08-11 实际踩到)。带 hash 的 assets 内容变则文件名变,可放心长缓存。
const frontendDist = path.join(import.meta.dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(frontendDist)) {
  const noCacheHtml = (p: string, c: { header: (k: string, v: string) => void }) => {
    if (p.endsWith('.html')) c.header('Cache-Control', 'no-cache, must-revalidate');
  };
  app.use('/*', serveStatic({ root: path.relative(process.cwd(), frontendDist), onFound: noCacheHtml }));
  // SPA 兜底只给前端路由,不给 /assets/:构建换 hash 后旧包路径若也回 index.html,
  // 客户端会拿到 200 + text/html 冒充 JS,报错含糊难查;直接 404 才能一眼看出是缓存过期。
  app.get('/assets/*', (c) => c.notFound());
  app.get(
    '*',
    serveStatic({ path: path.relative(process.cwd(), path.join(frontendDist, 'index.html')), onFound: noCacheHtml }),
  );
}

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  console.log(`[xuanji] listening on http://${config.host}:${info.port}  (claudeDir: ${config.claudeDir})`);
});

attachWs(server as Server, storage, sysmon, terminals);
