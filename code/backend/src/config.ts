import os from 'node:os';
import path from 'node:path';

const NOISE_CATEGORIES = [
  { key: 'scan', label: '扫描归因', patterns: [/multica[-/]workspaces/, /[-/.]narrate-cwd$/] },
  { key: 'biz-events', label: '业务事件', patterns: [/baize[-/]biz[-/]events$/] },
  {
    key: 'xiezhi',
    label: '黑产挖掘',
    patterns: [/state[-/]xiezhi[-/](llm-cwd|dig-cwd|replay)([-/]|$)/, /var[-/]folders[-/].*[-/]T[-/]tmp/],
  },
  { key: 'lark-bot', label: '飞书机器人', patterns: [/(feishu-claude|xiezhi-bot)[-/]sessions[-/]/] },
  { key: 'strategy-doc', label: '策略文档', patterns: [/tmp[-/]strategy[-_]wt[-_]/] },
] as const;

/** 全局配置。严格绑定 127.0.0.1(见 wiki/tech/stack.md 安全决策)。 */
export const config = {
  host: '127.0.0.1',
  port: Number(process.env.XUANJI_PORT ?? 7777),
  /** 测试用 fixture 目录可覆盖 */
  claudeDir: process.env.XUANJI_CLAUDE_DIR ?? path.join(os.homedir(), '.claude'),
  dataDir: process.env.XUANJI_DATA_DIR ?? path.join(import.meta.dirname, '..', 'data'),
  /** 璇玑仓库根(本文件在 code/backend/src 下);/update 在它旁边建 worktree 升级 SDK */
  repoRoot: process.env.XUANJI_REPO_ROOT ?? path.resolve(import.meta.dirname, '..', '..', '..'),
  /**
   * 看板娘模型库。用户自己下载/购买的资产,放用户目录而非 dataDir:
   * dataDir 的契约是「可重建」,且仓库内路径在各 worktree 之间不共享。
   */
  /**
   * 经验回收目录(铁律 2 例外④):删除 = 把 memory md 移到这里,可恢复。
   * 与 live2dDir 同理放用户目录:dataDir 的契约是「可重建」,回收文件不可重建。
   */
  trashDir: process.env.XUANJI_TRASH_DIR ?? path.join(os.homedir(), '.xuanji', 'trash'),
  live2dDir: process.env.XUANJI_LIVE2D_DIR ?? path.join(os.homedir(), '.xuanji', 'live2d'),
  /**
   * 委派产物目录:外部 agent(Gemini 等)交回的答复原文与文档草稿。草稿不可重建,故同样放用户目录;
   * 不放项目目录是为了不污染 git 状态、不被同目录的后续会话继承。验收环境用环境变量指到别处以免与生产混放。
   */
  delegationsDir: process.env.XUANJI_DELEGATIONS_DIR ?? path.join(os.homedir(), '.xuanji', 'delegations'),
  /**
   * launchd 管理(铁律 2 例外⑤):只管这个目录里 label 含 launchdMatch 的 LaunchAgent。
   * 测试 / 自测可把目录指到沙盒;备份放用户目录,dataDir 的契约是「可重建」而备份不可重建。
   */
  launchAgentsDir: process.env.XUANJI_LAUNCHAGENTS_DIR ?? path.join(os.homedir(), 'Library', 'LaunchAgents'),
  launchdBackupDir: process.env.XUANJI_LAUNCHD_BACKUP_DIR ?? path.join(os.homedir(), '.xuanji', 'launchd-backup'),
  /** /update 改 ~/.claude/settings.json 前的备份(铁律 2 例外⑥) */
  settingsBackupDir: process.env.XUANJI_SETTINGS_BACKUP_DIR ?? path.join(os.homedir(), '.xuanji', 'settings-backup'),
  launchdMatch: process.env.XUANJI_LAUNCHD_MATCH || 'lilith',
  /** 设为 off 可整体关闭委派(不注入工具、不识别点名) */
  delegateEnabled: process.env.XUANJI_DELEGATE !== 'off',
  /**
   * 噪音(非开发)目录分类。同时匹配编码目录名与解码路径,'-'/'/' 等价。
   * - scan(扫描归因):multica workspaces + narrate-cwd。narrate 是 baize multica 任务里
   *   `claude -p` 叙述会话的固定 cwd(如 ~/baize-runs/.narrate-cwd,历史上还有
   *   /private/tmp/narrate-out* 下的同名目录),与 workspaces 同属一次 daily-scan run,
   *   口径对齐 ~/antifraud_skills/baize/scripts/orchestrator/cost_report.py 的 Multica+Narrate 两行。
   * - biz-events(业务事件):baize-biz-events 夜间业务事件抽取(prompt 开头「业务事件抽取规则」),
   *   独立于 daily-scan run,单列一类。
   * - xiezhi(黑产挖掘):xiezhi 的 `claude -p` 研判 / 改写调用(固定 cwd ~/.local/state/xiezhi/llm-cwd)
   *   与深挖 / 回放快照(state/xiezhi/dig-cwd|replay/<run_id>/repo)。主规则带 `state` 前缀,
   *   避免误伤开发 worktree `~/xiezhi-replay-xxx`;`/var/folders/…/T/tmp*` 兜住 xiezhi 改固定 cwd
   *   之前的历史会话(TemporaryDirectory),也会收下其它脚本在系统临时目录跑的 `claude -p`。
   * - lark-bot(飞书机器人):feishu-claude / xiezhi-bot 每个飞书会话一个工作目录。
   * - strategy-doc(策略文档):lilith_offline_etl 本地 `.git/hooks/pre-push` 在
   *   `mktemp -d /tmp/strategy_wt_XXXXXX` 里跑的策略分析;钩子不在仓库里,改模板名要同步本规则。
   */
  noiseCategories: NOISE_CATEGORIES,
  /** 扁平噪音规则:项目列表过滤等只关心「是不是噪音」的场景用它 */
  projectNoisePatterns: NOISE_CATEGORIES.flatMap((c) => c.patterns),
} as const;
