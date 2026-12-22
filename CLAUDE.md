# 璇玑(xuanji)项目 Agent 规则

> 本文件仅在本项目目录及其子目录内生效。

## 项目规则

### 第一输入源
- 动手做任何设计/开发前,先读 `.planning/xuanji/product-plan.md`(产品定位、架构、选型、风险、M0-M4 路线图)与 `.planning/xuanji/findings.md`(技术决策表)。规划文件是本项目的 source of truth。

### 技术栈(已定,勿改)
- **后端:Node.js + TypeScript + Hono + WebSocket(ws)。禁止使用 Python 搭建本项目后端。**
- 包管理:pnpm(pnpm-lock.yaml 必须提交);测试:vitest;lint:eslint + `tsc --noEmit`
- 存储:SQLite(better-sqlite3 + Drizzle),只存自有数据与可重建索引,`~/.claude` 永远是 source of truth,不做双写
- 前端:React + Vite + Tailwind + shadcn/ui
- Claude 集成:Agent SDK(`@anthropic-ai/claude-agent-sdk`)为主,`claude agents --json` / `--bg` / `-p` 子进程为辅

### 架构铁律(详见 product-plan.md §3)
1. 所有非公开格式(session jsonl、jobs/state.json、history.jsonl)的解析只允许存在于 Adapter 层
2. 只读优先:能只读实现的功能绝不写 `~/.claude`;例外仅六(①② 2026-07-08、③④ 2026-11-27、⑤ 2026-12-16、⑥ 2026-12-22 用户批准):① 经验沉淀模块写 memory md;② 用户在界面显式触发、带二次确认的管理操作(如技能启停 = 在 `skills/` 与 `skills-disabled/` 间移动技能目录,可逆且不改文件内容);③ 插件启停(2026-11-27 用户批准)= 调用 `claude plugin enable/disable` 改 `settings.json` 的 `enabledPlugins`,可逆;④ 经验的编辑与删除(2026-11-27 用户批准)= 用户在经验页显式触发:编辑改写 memory md 并同步 `MEMORY.md` 索引行,保存前校验文件未被别处改动;删除带二次确认,把文件移入 `~/.xuanji/trash/memory/` 并移除索引行,可从回收站恢复;共享经验(指向 `memory-shared/` 的软链)编辑前提示波及的项目,删除默认只卸载本项目的软链;⑤ launchd 任务管理(2026-12-16 用户批准,写的是 `~/Library/LaunchAgents` 而非 `~/.claude`,同列于此):只管 label 含 `lilith` 的 LaunchAgent,永远排除 `com.xuanji.backend`;开关 = `launchctl enable/disable` + `bootstrap/bootout`,改执行时间 = 先备份 plist 到 `~/.xuanji/launchd-backup/` 再改写 `StartCalendarInterval` 并重新加载;关闭与改时间都带二次确认;显示名只存璇玑库、不写 plist;⑥ 新模型的自动压缩窗口(2026-12-22 用户批准)= 用户执行 `/update` 且发现新模型时,把 `settings.json` 的 `modelSettings.<模型>.autoCompactWindow` 设为该模型的上下文上限:只补缺、不覆盖已有值,写前备份到 `~/.xuanji/settings-backup/`,原子替换
3. 会话所有权:终端存活的 interactive 会话只读不接管;web 只 resume 自己派发的/已退出的/blocked 的会话

### 流程
- 前端未过原型关卡(prototype.html 获批 → `/impeccable document` 出 DESIGN.md)前,不写任何前端代码(全局 R2)
- 开发在 `feature/` 分支进行,不直接提交 main(全局 R7;仅文档类改动例外,遵循既有惯例)

### 交付前起验收环境(worktree 开发的收尾动作)
在 worktree 里完成开发、过完质量门(lint + `tsc --noEmit` + vitest + `pnpm build`)、准备交给用户验收时,**自动执行 `./preview.sh`**,并在交付说明里给出脚本打印的验收地址——用户点开浏览器即可验收,不必自己拼端口、起服务、想办法避开生产实例。

- 脚本起一套与生产完全隔离的环境:高位端口(默认 37777/35173,占用自动顺延、**永不绑 7777**)+ 宿主库的 sqlite 快照副本 + vite dev server。验收里的归档/挂起/改名等写操作落在快照上,**不回流生产库**,常驻后端也不受影响。
- 多个 worktree 可同时验收:端口各自顺延、临时数据按 worktree 目录名隔离,互不打架。
- 交付说明里一并给出收尾命令 `./preview.sh --stop`;`--keep-db` 可复用上轮快照(保留上次验收里的归档/挂起状态)。
- 访问用 `localhost` 而非 `127.0.0.1`——vite 可能只绑 IPv6。
- **验收环境默认不连飞书**(快照里带着生产的飞书启用状态与绑定人,连上就会和 7777 同时收到每条飞书消息、各回一遍)。要验飞书中控时用 `XUANJI_PREVIEW_LARK=1 ./preview.sh`,验完立刻 `--stop`。
- 本脚本对派发会话安全:只起新进程,不碰 7777 宿主后端,与下方「防自斩铁律」不冲突。但**部署生效仍靠 `restart.sh`,派发会话不得执行**。
- 纯后端/纯文档改动没有可看界面时可跳过本步,但要在交付说明里写明跳过原因。

### 派发会话防自斩铁律(2026-07-09 事故后新增,最高优先级)
- **环境变量 `XUANJI_DISPATCH=1` 的会话是璇玑后端的子进程**。此类会话**严禁**重启或杀死璇玑后端:不得执行 `launchctl kickstart/bootout … com.xuanji.backend`、不得 kill 7777 端口监听进程、不得跑 `pnpm launchd:install/uninstall`——后端是你的宿主,重启它 = 当场杀死你自己,任务中断且用户看到的会话凭空消失(2026-07-09 已实际发生两次)。
- 派发会话对后端改动的验证以 `tsc --noEmit` + eslint + vitest + `pnpm build` 为准;「重启后端使改动生效」这一步写进交付说明,**留给用户或非派发会话执行**。
- 在本仓库做代码修改的派发任务,开工前先建独立 git worktree(`git worktree add`)再切分支:多个会话共用同一工作树时,互相 checkout 会踩掉对方的未提交修改。

---

## 经验教训

<!-- 按日期累积本项目的关键教训:学到了什么、为什么重要。 -->
