# API 总览(M1 只读 + M2 派发)

## Base URL

`http://127.0.0.1:7777`(严格 localhost,无鉴权)

## REST 端点

| Method | Path | 说明 |
|---|---|---|
| GET | /api/login-status | Claude 登录状态:到期时间、登录方式、会话是否报过认证失败(不含账号信息) |
| GET | /api/now-playing | 网易云音乐正在播放的歌名、歌手、专辑与播放/暂停;没有可显示的返回 `song: null`。变化经 /ws 推送 `scope: now-playing`。`position` 是应答时刻的位置与速率,页面自行往后推算 |
| GET | /api/now-playing/lyrics | 当前这首的歌词(原文 / 翻译 / 罗马音,逐句时间),经 ncm-cli 联网查询并落库缓存;`synced: false` = 不能按时间滚动 |
| GET | /api/now-playing/like | 当前这首是否已红心;`liked: null` = 曲库有多个同名条目且认不准,界面不显示 |
| PUT | /api/now-playing/like | 加 / 取消红心:`{title, artist, liked}`,会改动用户的网易云红心歌单;与正在播放的不是同一首返回 409,网易云未确认返回 502 |
| GET | /api/now-playing/login | ncm-cli 登录状态:`ok` / `auth`(未登录)/ `missing`(未安装或未配置)/ `error` |
| GET | /api/health | 健康检查:CLI 版本、daemon 状态、数据目录可达性 |
| GET | /api/dashboard | 仪表盘聚合:需处理/运行中会话、统计条、时间线、7 日热力、Token 成本树 |
| GET | /api/projects | 项目列表(过滤噪音目录),含 git 状态、会话/经验计数、7 日热力 |
| GET | /api/sessions | 会话看板:`claude agents --json --all` + jobs state 补充,再注入后端进程内存活的派发会话(实时状态/会话名/dispatchId 覆盖,CLI 未收录的补合成卡),按状态归列 |
| GET | /api/sessions/:sessionId/replay | 只读回放:session jsonl → 结构化事件流(未知类型降级 raw) |
| GET | /api/skills | 技能列表(user / plugin / disabled),含 SKILL.md 正文 |
| GET | /api/memories | 全部项目 memory 聚合(frontmatter + 正文 + [[链接]]) |
| GET | /api/memories/search?q= | FTS5 全文搜索(trigram,支持中文) |
| GET | /api/memories/detail?file= | 单条完整详情(正文不截断 + 最新 rev + 索引摘要);进入编辑前取 |
| PUT | /api/memories | 编辑经验:`{file, description, type, body, indexHook, rev, force?}`;rev 与磁盘不符返回 409 并带 `latest`,`force` 才覆盖。共享经验写到软链的真身 |
| POST | /api/memories/delete | 删除 = 移入回收目录:`{file, mode?, confirm: true}`;共享经验 `mode` 取 `unmount`(默认,只卸载本项目)或 `all`(连真身) |
| GET | /api/memories/trash | 回收站列表(`~/.xuanji/trash/memory/`) |
| POST | /api/memories/trash/:id/restore | 恢复:文件 / 软链与 MEMORY.md 索引行放回原位;原位置已有同名文件返回 409 |
| GET | /api/usage/today | 今日 Token 用量/成本,项目 → 会话两级(含口径说明) |
| GET | /api/crons | 定时任务:M1 仅只读列出系统 crontab |
| GET | /api/sessions/:sessionId/can-resume | resume 所有权预检(终端存活 interactive → 拒绝) |
| POST | /api/skills/:name/toggle | 技能启停(铁律例外②:`{enable, confirm:true}` 双确认,目录移动可逆) |
| PUT | /api/sessions/:sessionId/name | web 会话重命名(display-name 存自有 SQLite,终端存活会话 403) |
| POST | /api/dispatch/handoff | 跨目录交接:`{sessionId}` → haiku 生成结构化摘要(结论/未完成/口径) |
| POST | /api/sessions/:sessionId/close | 关闭会话:`{confirm:true}`;自有隐藏列表(不写 ~/.claude,可逆),进程内存活的派发会话额外终止其子进程;终端存活 403 / 运行中 bg 任务 409 |

## WebSocket

### /ws — 变更推送(单向)

`{type:"changed", scope:"history"|"skills"|"jobs"}`,前端据此重取对应资源。

### /ws/dispatch — 派发双向流(每个派发页一条连接)

client → server:
- `{op:'start', cwd, permissionMode, model?, resume?, name?, prompt}` 开始/续接会话(resume 先过所有权检查;目标为 bg 后台代理会话时自动 `forkSession` 分叉副本续接——daemon 持有原会话,CLI 拒绝直接 --resume)
- `{op:'send', text}` 后续轮次输入(SDK streaming-input)
- `{op:'permission', requestId, decision:'allow'|'always'|'deny'}` 审批决定(allow 回传原始 input;always 附 SDK suggestions)
- `{op:'answer', requestId, answers:{问题:答案}}` 回答 agent 的 AskUserQuestion 提问(answers 填进 updatedInput.answers;提问 ≠ 权限,bypassPermissions 下同样出现)
- `{op:'interrupt'}` 打断当前回合
- `{op:'bg', cwd, prompt}` 转后台(claude --bg,daemon 托管)
- `{op:'attach', dispatchId}` 重连并回放事件

server → client(DispatchEvent):
`init`(sessionId/model) · `status`(working/awaiting-permission/idle/ended) · `delta`(打字机增量) · `assistant`(定稿文本) · `tool` / `tool-result` · `permission-request` / `permission-resolved` · `result`(costUsd/contextPct) · `rate-limit`(seven_day / model_weekly 利用率,来自 usage 控制请求与 SDK rate_limit_event;five_hour 已随 Claude 取消 5 小时会话窗口停止下发) · `user-echo` · `forked`(bg 会话分叉续接:from/to) · `bg-dispatched` · `error`(子进程异常退出时附 stderr 尾部)

派发会话完成/等待审批时,后端经 osascript 直发 macOS 横幅(仅璇玑派发的会话)。

## 响应约定

- 成功:`200` + 数据本体(无 envelope)
- 错误:`4xx/5xx` + `{error: string}`
- 所有统计数字附 `caliber` 字段说明口径(数据源与聚合方式)——全局 R8。

## 数据新鲜度

- 会话看板:前端 5s 轮询(CLI 出口,便宜)
- 历史/技能/经验:ws 变更推送触发重取
- Token 用量:后端 60s 内存缓存
