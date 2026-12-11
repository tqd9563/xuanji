# 璇玑 xuanji

> 「在璇玑玉衡，以齐七政」— Mission control for your AI production: watch every agent in orbit, and keep them aligned.

跑在本机的单用户 Web 应用，把散落在 `~/.claude/` 里的个人 AI 生产资料（项目、会话、技能、经验、任务总结、定时任务）聚合成一块常驻深色驾驶舱，支持从浏览器或移动端直接观测、派发、审批和调度 Claude 任务。

## 功能概览

### 11 个驾驶舱视图（支持 `⌘1`–`⌘9` 与 `⌥⌘←`/`→` 键盘切换）

- **仪表盘**：待处置（验收中）会话、运行中任务、未完成待办、跨项目最近活动时间线、7 日热力图、Token 与成本分解（支持「今天 / 近一周」切换，按项目下钻到会话）
- **项目**：自动发现 `~/.claude/projects/` 全部项目（自动过滤扫描等噪音目录），展示 git 分支与状态、会话数、经验数、7 日活跃度
- **会话**：四列生命周期看板（进行中 / 验收中 / 空闲 / 已完成；需输入或审批的 `blocked` 会话在「进行中」置顶高亮），支持按项目过滤、只读回放、拖拽或快捷键归档/挂起/恢复，以及带「待验收」未读角标的注意力流
- **派发**：基于 Agent SDK 的流式对话工作台，支持工具调用逐项审批与多选提问作答、四档权限模式、模型与思考深度（effort）切换、粘贴图片、旁路提问（`/btw`）、上下文压缩（`/compact`）、恢复已关闭会话（`/resume`）、切换目录（`/wd`）、斜杠命令联想、轮次导航（`⌘⇧O`）及结构化**验收面板（Acceptance Runbook）**
- **技能**：聚合用户与插件技能，支持 `SKILL.md` 预览、近 7/30/90 天触发次数统计与每日分布，支持带二次确认的技能与插件启停
- **经验**：聚合全部项目的 `memory/*.md`，支持按项目与类型筛选、SQLite FTS5（trigram）中文全文搜索、左右双栏阅读，以及带版本冲突校验的原地编辑与删除（移入 `~/.xuanji/trash/memory/` 回收站，可恢复）
- **提示词**：管理常用 Prompt 模板（支持 `{{cursor}}`、`{{cwd}}`、`{{branch}}`、`{{date}}`、`{{clipboard}}` 变量），在派发页通过 `/p` 或钉选 chip 一键插入
- **定时**：内置 `croner` 调度器管理一次性与周期任务（到点自动拉起派发会话，支持运行历史回放、任意一期续接、超时错过标记与连续失败 3 次自动熔断），同时只读展示系统 `crontab`
- **回顾**：按周聚合 Prompt 数、会话数、活跃项目、任务总结与成本热力，支持一键派发生成周报草稿
- **总结**：只读扫描 `~/.claude/worklog/` 下的 `wrapup` 任务收口卡，按日期分组，支持按状态（已合并 / 待合并 / 未解决）与关键词检索并直连原会话回放
- **待办**：收集临时想法（任意页面按 `⌘J` 速记，或通过 `/api/todos` 接入 Raycast 等外部脚本），一键带项目路径与预填内容进入派发页开工

### 全局与跨端能力

- **全局状态栏与悬浮终端**：顶部常驻内存/CPU 监控（可按进程查看并就地关闭空闲派发会话）、待验收计数、daemon 状态与时钟；本机直连时按 `` ⌘` `` 呼出基于 `node-pty` + `xterm.js` 的多标签真实 zsh 终端（默认跟随本机 Ghostty 外观）
- **飞书中控**：可选启用飞书长连接（凭证由 `lark-cli` 管理），锁屏时将审批、提问与回合结果推送至飞书，支持在飞书卡片中直接批准、作答、发送图片/文件、续接或派发会话
- **多端形态与个性化**：支持 ≤430px 移动端触屏布局、macOS Pake 桌面壳（`./build-app.sh`）与 Android Capacitor 原生壳（`code/mobile/`）；设置（`⌘,`）支持壁纸/毛玻璃模式、右下角 Live2D 看板娘（`~/.xuanji/live2d`）及全站快捷键改键

## 技术栈

| 层 | 技术 | 版本 |
|---|---|---|
| 后端 | Node.js + TypeScript + Hono + ws + node-pty + chokidar + croner | Node 20 / 24 |
| 包管理 | pnpm | 9.x |
| 存储 | SQLite（better-sqlite3 + Drizzle，仅存自有数据与可重建 FTS5 索引） | — |
| 前端 | React 18 + Vite 6 + Tailwind v4 + shadcn/ui + xterm.js + dnd-kit | — |
| Claude 集成 | `@anthropic-ai/claude-agent-sdk` 为主，`claude` CLI 子进程为辅 | CLI 2.1.x |
| 测试 / Lint | vitest / eslint + `tsc --noEmit` | — |

## 快速开始

### 环境要求

- macOS（launchd 常驻、系统监控与桌面壳依赖 macOS 环境），Node.js 20+（兼容 Node 20 与 Node 24），pnpm 9+
- 本机已安装 Claude Code CLI（`claude` 在 `PATH` 中），存在 `~/.claude/` 数据目录

### 安装

```bash
git clone https://github.com/tqd9563/xuanji.git
cd xuanji/code/backend && pnpm install
cd ../frontend && pnpm install
```

### 启动（日常使用：launchd 常驻）

```bash
cd code/frontend && pnpm build        # 构建前端 SPA（由后端静态托管）
cd ../backend && pnpm launchd:install # 安装并启动 LaunchAgent：开机自启 + 崩溃 5s 拉起
# 浏览器打开 http://127.0.0.1:7777
```

- **日常更新部署**：代码更新后，在仓库根目录执行 `./restart.sh`（自动与常驻后端对齐 Node 版本、同步前后端依赖、构建前端、校验 `better-sqlite3` 原生模块、重启服务并轮询 `/api/health` 健康检查）
- **卸载常驻**：`cd code/backend && pnpm launchd:uninstall`
- **运行日志**：`~/Library/Logs/xuanji/backend.log` 与 `~/Library/Logs/xuanji/backend.err.log`
- **macOS 桌面壳（可选）**：安装 `npm i -g pake-cli@2.6.1` 后执行 `./build-app.sh`，在根目录生成 `Xuanji.dmg`

### 启动（本地开发）

```bash
# 后端（127.0.0.1:7777，若已装常驻服务请先 pnpm launchd:uninstall 释放 7777 端口）
cd code/backend && pnpm dev

# 前端（Vite dev server，默认 http://localhost:5173，代理 /api、/ws、/live2d 到后端）
cd code/frontend && pnpm dev
```

### 隔离验收（不打断 7777 常驻实例）

在 worktree 或分支中改完代码、想在浏览器里验证时，无需停止 7777 常驻服务：

```bash
./preview.sh             # 起一套端口与数据完全隔离的前后端环境，打印验收地址
./preview.sh --keep-db   # 复用上一轮快照重起（保留验收中的归档/挂起状态）
./preview.sh --stop      # 停止验收环境并清理临时数据
```

脚本默认使用高位端口（后端 `37777`、前端 `35173`，占用自动顺延，永不触碰 `7777`）+ 宿主 SQLite 的 `.backup` 快照副本 + Vite dev server，且默认关闭飞书连接（`XUANJI_LARK=off`；如需验收飞书功能可传 `XUANJI_PREVIEW_LARK=1 ./preview.sh`）。多个 worktree 可同时并行验收，请使用脚本打印的 `http://localhost:<port>` 访问。

### 测试与检查

```bash
# 后端（44 个测试文件，含 Adapter 契约测试）
cd code/backend
pnpm test        # vitest run
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint src tests

# 前端
cd ../frontend
pnpm test        # vitest run
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint src
```

## 项目结构

```text
xuanji/
├── CLAUDE.md                # Agent 规则（技术栈铁律、架构约束、防自斩铁律）
├── PRODUCT.md               # 产品定位、目标用户与设计原则
├── DESIGN.md                # 视觉与交互规范唯一 source of truth（OKLCH token）
├── CHANGELOG.md             # 版本发布记录（v1.0.0 – v1.11.0+）
├── restart.sh               # 生产常驻实例一键构建、校验与重启脚本
├── preview.sh               # 多 worktree 隔离验收环境启动/停止脚本
├── build-app.sh             # Pake macOS 桌面壳打包脚本（固定 pake-cli@2.6.1）
├── code/
│   ├── backend/             # Hono API + WebSocket + Adapter 层 + SQLite
│   │   ├── scripts/         # launchd 安装脚本与 Node 版本对齐脚本
│   │   ├── src/
│   │   │   ├── adapters/    # ★ 唯一允许解析非公开格式与外部 CLI 的地方
│   │   │   ├── services/    # 领域服务（dispatch/sessions/scheduler/runbook/sysmon/terminal/lark 等）
│   │   │   ├── storage/     # better-sqlite3 + Drizzle + FTS5 全文索引
│   │   │   └── api/         # Hono REST 路由
│   │   └── tests/           # vitest 单元与 fixture 契约测试
│   ├── frontend/            # React 18 SPA（11 视图深色驾驶舱）
│   │   ├── src/
│   │   │   ├── views/       # 11 个主视图（Dashboard/Projects/Sessions/Dispatch 等）
│   │   │   ├── components/  # 状态栏、悬浮终端、设置、验收面板、命令弹窗等组件
│   │   │   └── lib/         # 路由、轮询合流、快捷键、主题与状态管理
│   │   └── tests/           # 前端单元测试
│   └── mobile/              # Capacitor Android 原生壳工程
├── wiki/
│   ├── api/overview.md              # REST API 与 WebSocket 端点说明
│   ├── business/domain.md           # 核心业务概念与所有权规则
│   ├── design/                      # 获批交互原型（prototype*.html）
│   └── tech/
│       ├── stack.md                 # 技术栈与关键工程决策
│       ├── acceptance-runbook.md    # 验收面板（Runbook）数据结构与设计
│       ├── todo-raycast.md          # 待办模块数据模型与 Raycast 速记接入
│       ├── wrapup-integration.md    # 任务总结（wrapup）与周报集成方案
│       └── reverse-tunnel.md        # 跨端反向隧道访问设计方案
├── .planning/               # 产品规划（source of truth）
└── README.md                # 本文件
```

## 开发约定

- **目录与包管理**：后端在 `code/backend`，前端在 `code/frontend`，移动端在 `code/mobile`；所有命令用 `pnpm` 执行，`pnpm-lock.yaml` 必须提交。
- **三条架构铁律**（详见 [CLAUDE.md](./CLAUDE.md) / product-plan §3 与 [wiki/business/domain.md](./wiki/business/domain.md)）：
  1. **非公开格式只进 Adapter 层**：`session jsonl`、`jobs/state.json`、`history.jsonl` 等非公开格式的解析只允许存在于 `code/backend/src/adapters/`，配合 fixture 契约测试与解析降级保证 CLI 升级不崩服务。
  2. **`~/.claude` 只读优先**：`~/.claude` 永远是 source of truth，SQLite 只存自有数据与可重建索引，不做双写。除四项经显式授权且可逆的操作外（① 经验沉淀模块写 memory md、② 技能目录在 `skills/` 与 `skills-disabled/` 间移动、③ `claude plugin enable/disable` 插件启停、④ 经验页带二次确认的编辑与移入 `~/.xuanji/trash/memory/` 回收站），绝不写入 `~/.claude`。
  3. **会话所有权**：终端存活的 interactive 会话只读展示、绝不接管；Web 端只 `resume` 自己派发的、已退出的或 `blocked` 的会话。
- **派发会话防自斩铁律**：环境变量含 `XUANJI_DISPATCH=1` 的会话是璇玑后端的子进程，严禁在其中重启或停止 `7777` 宿主后端（`restart.sh` 已内置拦截），验证改动请使用 `./preview.sh`。
- **网络安全边界**：后端严格绑定 `127.0.0.1`（默认端口 `7777`），本机零鉴权、不直接暴露内网；全局终端（`/api/terminal/*`、`/ws/terminal`）与飞书绑定码接口额外校验回环直连与 `Origin`，拒绝任何反向代理转发的请求。

## License

TBD（个人项目）
