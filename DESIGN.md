---
name: 璇玑 xuanji
description: 深色观象台风格的个人 AI 生产驾驶舱——近黑玉调底上的只读仪表与键盘优先派发台
colors:
  bg: "oklch(0.145 0.006 120)"
  surface: "oklch(0.185 0.008 120)"
  surface-opaque: "oklch(0.185 0.008 120)"
  surface-2: "oklch(0.165 0.007 120)"
  hover: "oklch(0.215 0.009 120)"
  line: "oklch(0.27 0.010 120)"
  line-soft: "oklch(0.225 0.009 120)"
  code-tint: "oklch(0.265 0.011 120)"
  ink: "oklch(0.93 0.008 110)"
  muted: "oklch(0.71 0.015 110)"
  faint: "oklch(0.60 0.012 110)"
  jade: "oklch(0.80 0.13 115)"
  jade-dim: "oklch(0.68 0.10 115)"
  on-jade: "oklch(0.18 0.02 120)"
  amber: "oklch(0.78 0.14 80)"
  blue: "oklch(0.72 0.11 245)"
  violet: "oklch(0.73 0.11 300)"
  red: "oklch(0.68 0.19 25)"
  green: "oklch(0.74 0.12 155)"
  chart-1: "oklch(0.68 0.075 115)"
  chart-2: "oklch(0.65 0.065 300)"
  chart-3: "oklch(0.65 0.065 245)"
  tool-skill: "oklch(0.78 0.12 345)"
  tool-exec: "oklch(0.78 0.13 180)"
  tool-write: "oklch(0.78 0.12 55)"
  pr-gitlab: "oklch(0.75 0.165 45)"
  pr-github: "oklch(0.74 0.145 296)"
  md-heading: "oklch(0.73 0.11 300)"
  md-heading-3: "oklch(0.76 0.11 345)"
  md-strong: "oklch(0.78 0.14 80)"
  md-quote: "oklch(0.64 0.085 300)"
typography:
  display:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "1.0625rem"
    fontWeight: 500
    letterSpacing: "0.02em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, PingFang SC, Helvetica Neue, Microsoft YaHei, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, PingFang SC, Helvetica Neue, Microsoft YaHei, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, PingFang SC, Helvetica Neue, Microsoft YaHei, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, PingFang SC, Helvetica Neue, Microsoft YaHei, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
  data:
    fontFamily: "ui-monospace, SF Mono, Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
rounded:
  sm: "6px"
  md: "10px"
  chip: "4px"
  pill: "99px"
  sheet: "16px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.jade}"
    textColor: "{colors.on-jade}"
    rounded: "{rounded.sm}"
    padding: "6px 14px"
  button-primary-hover:
    backgroundColor: "{colors.jade-dim}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "6px 14px"
  button-secondary-hover:
    backgroundColor: "{colors.hover}"
  button-danger:
    textColor: "{colors.red}"
    rounded: "{rounded.sm}"
    padding: "6px 14px"
  button-sm:
    rounded: "{rounded.sm}"
    padding: "3px 10px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "6px 12px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "12px 14px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
  thinking-card-head:
    textColor: "{colors.faint}"
    rounded: "{rounded.sm}"
    padding: "5px 10px 5px 0"
  thinking-card-head-hover:
    textColor: "{colors.muted}"
  thinking-card-body:
    textColor: "{colors.faint}"
    padding: "4px 0 8px 16px"
  pill-running:
    textColor: "{colors.jade}"
    rounded: "{rounded.pill}"
    padding: "1px 9px"
  pill-blocked:
    textColor: "{colors.amber}"
    rounded: "{rounded.pill}"
    padding: "1px 9px"
  pill-review:
    textColor: "{colors.violet}"
    rounded: "{rounded.pill}"
    padding: "1px 9px"
  pill-done:
    textColor: "{colors.green}"
    rounded: "{rounded.pill}"
    padding: "1px 9px"
  pill-scheduled:
    textColor: "{colors.blue}"
    rounded: "{rounded.pill}"
    padding: "1px 9px"
  pill-error:
    textColor: "{colors.red}"
    rounded: "{rounded.pill}"
    padding: "1px 9px"
  tag:
    textColor: "{colors.muted}"
    rounded: "{rounded.chip}"
    padding: "0 6px"
  proj-chip:
    rounded: "{rounded.chip}"
    padding: "1.5px 8px"
  wallpaper-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "14px 16px 12px"
  modal:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "18px 20px 20px"
  pr-link-card:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "6px 12px 6px 10px"
  pr-link-card-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  brand-mark:
    textColor: "{colors.jade}"
    width: "48px"
    height: "48px"
  tab-bar:
    backgroundColor: "{colors.surface-2}"
    height: "58px"
  bottom-sheet:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.sheet}"
    padding: "14px"
  send-button:
    backgroundColor: "{colors.jade}"
    textColor: "{colors.on-jade}"
    rounded: "12px"
    width: "44px"
    height: "44px"
  switch-on:
    backgroundColor: "{colors.jade}"
    rounded: "{rounded.pill}"
    width: "46px"
    height: "28px"
  wrapup-btn:
    backgroundColor: "color-mix(in oklab, {colors.jade} 13%, transparent)"
    textColor: "{colors.jade}"
    rounded: "{rounded.sm}"
    padding: "4px 12px"
  wrapup-btn-hover:
    backgroundColor: "color-mix(in oklab, {colors.jade} 22%, transparent)"
  residue-block:
    backgroundColor: "color-mix(in oklab, {colors.amber} 14%, transparent)"
    textColor: "{colors.amber}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
  todo-capture:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "4px 6px 4px 16px"
  todo-go:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "3px 11px"
  todo-go-hover:
    backgroundColor: "color-mix(in oklab, {colors.jade} 13%, transparent)"
    textColor: "{colors.jade}"
  todo-palette:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    width: "min(560px, 92vw)"
  from-todo-banner:
    backgroundColor: "color-mix(in oklab, {colors.jade} 13%, transparent)"
    textColor: "{colors.jade}"
    rounded: "{rounded.sm}"
    padding: "7px 12px"
  statusbar:
    backgroundColor: "color-mix(in oklab, {colors.bg} 82%, transparent)"
    height: "42px"
    padding: "0 clamp(32px, 3.5vw, 80px)"
  statusbar-item:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "3px 9px"
  statusbar-item-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  statusbar-item-alert:
    textColor: "{colors.amber}"
    rounded: "{rounded.sm}"
    padding: "3px 9px"
  statusbar-clock:
    textColor: "{colors.ink}"
    typography: "{typography.display}"
    padding: "3px 9px"
  turn-head:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    height: "36px"
    padding: "7px 12px 7px 20px"
  turn-head-index:
    textColor: "{colors.jade}"
    typography: "{typography.data}"
  turn-head-btn:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.chip}"
    width: "24px"
    height: "22px"
  turn-head-btn-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  turn-outline:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    width: "min(640px, calc(100vw - 48px))"
  turn-outline-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  turn-outline-item-unloaded:
    textColor: "{colors.muted}"
  settings-dialog:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    width: "min(900px, calc(100vw - 80px))"
    height: "min(640px, calc(100vh - 80px))"
  settings-nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "7px 10px"
  settings-nav-item-active:
    backgroundColor: "color-mix(in oklab, {colors.jade} 13%, transparent)"
    textColor: "{colors.jade}"
  settings-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    padding: "11px 0"
  settings-row-desc:
    textColor: "{colors.faint}"
    typography: "{typography.label}"
  settings-scope-local:
    backgroundColor: "transparent"
    textColor: "{colors.faint}"
    rounded: "{rounded.chip}"
    width: "34px"
  settings-scope-account:
    backgroundColor: "transparent"
    textColor: "{colors.jade}"
    rounded: "{rounded.chip}"
    width: "34px"
  settings-entry:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "6px 8px"
  settings-entry-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.ink}"
  keycap:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.muted}"
    typography: "{typography.data}"
    rounded: "{rounded.chip}"
    padding: "1px 6px"
  keycap-conflict:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.amber}"
    rounded: "{rounded.chip}"
    padding: "1px 6px"
  btw-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    width: "400px"
  btw-note:
    textColor: "{colors.violet}"
    rounded: "{rounded.chip}"
    padding: "0 6px"
  btw-count:
    textColor: "{colors.muted}"
    rounded: "{rounded.chip}"
    padding: "0 7px 0 4px"
  btw-count-live:
    textColor: "{colors.ink}"
  btw-err:
    backgroundColor: "color-mix(in oklab, {colors.amber} 14%, transparent)"
    textColor: "{colors.amber}"
    rounded: "{rounded.sm}"
    padding: "10px 12px"
  composer-btw-mode:
    backgroundColor: "{colors.violet}"
    textColor: "{colors.on-jade}"
  delegate-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  delegate-agent:
    textColor: "{colors.violet}"
  delegate-mention:
    backgroundColor: "color-mix(in oklab, {colors.violet} 14%, transparent)"
    textColor: "{colors.violet}"
    rounded: "{rounded.chip}"
    padding: "0 5px"
  delegate-quote:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "8px 10px"
  delegate-draft-change:
    backgroundColor: "color-mix(in oklab, {colors.amber} 11%, transparent)"
    rounded: "{rounded.chip}"
  sysmon-indicator:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "3px 9px"
  sysmon-indicator-warn:
    textColor: "{colors.amber}"
  sysmon-indicator-crit:
    textColor: "{colors.red}"
  sysmon-popover:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "14px 16px 12px"
    width: "460px"
  sysmon-track:
    backgroundColor: "color-mix(in oklab, {colors.muted} 12%, transparent)"
    height: "10px"
    rounded: "5px"
  sysmon-row-highlight:
    backgroundColor: "color-mix(in oklab, {colors.jade} 13%, transparent)"
    rounded: "{rounded.sm}"
  sysmon-tip:
    backgroundColor: "color-mix(in oklab, {colors.amber} 14%, transparent)"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "9px 12px"
  sysmon-card-chip:
    textColor: "{colors.faint}"
    typography: "{typography.data}"
    padding: "1px 4px"
  terminal-sheet:
    backgroundColor: "color-mix(in srgb, theme.background var(--t-op), transparent)"
    textColor: "theme.foreground"
    rounded: "{rounded.md}"
    padding: "0"
    height: "340px"
  terminal-tab:
    backgroundColor: "transparent"
    textColor: "color-mix(in srgb, theme.foreground 62%, transparent)"
    typography: "{typography.data}"
    padding: "7px 10px 6px"
  terminal-tab-active:
    textColor: "theme.foreground"
  terminal-indicator:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "3px 9px"
  weekly-chart-line-all:
    textColor: "{colors.jade}"
    width: "2px"
  weekly-chart-line-model:
    textColor: "{colors.violet}"
    width: "1.5px"
  weekly-chart-pace:
    textColor: "{colors.muted}"
    width: "1.5px"
  weekly-chart-bar:
    backgroundColor: "color-mix(in oklab, {colors.jade-dim} 42%, transparent)"
    rounded: "1px"
  weekly-chart-bar-hot:
    backgroundColor: "color-mix(in oklab, {colors.amber} 60%, transparent)"
    rounded: "1px"
  weekly-chart-tip:
    backgroundColor: "{colors.surface-opaque}"
    textColor: "{colors.muted}"
    rounded: "{rounded.sm}"
    padding: "8px 10px"
    width: "320px"
---

# Design System: 璇玑 xuanji

## 1. Overview

**Creative North Star: "夜间观象台(The Night Observatory)"**

璇玑是深夜里常驻在深色终端旁边的一块驾驶舱屏。整套系统模拟观象台的视觉物理:近黑的底(带 0.006 微量玉色调,hue 120°)是夜空,数据是唯一发光的东西——玉色的运行脉冲、琥珀的等待信号、蓝色的完成回执。界面本身隐入黑暗,永远不与数据争夺注意力。色彩策略是 **Restrained**:玉色(品牌主色,取自「璇玑玉衡」)只出现在主操作、当前选中与运行态上,占任何一屏的比例不超过一成。

信息密度服务扫视:可变文案限行截断、全文在下钻层;层级靠 OKLCH 明度阶梯(ink 0.93 → muted 0.71 → faint 0.60)而不是颜色堆砌;高频路径全键盘可达(数字键切视图、方向键选卡、Space 进会话、← 返回),手感对齐 `claude agents` TUI。本系统明确拒绝:SaaS 营销风(渐变文字、玻璃拟态、hero-metric 大数字卡)、大面积亮白底、Grafana 式图表墙、通用 admin 模板感。

**Key Characteristics:**
- 近黑玉调底 + 明度三阶墨色层级,深夜环境零刺眼
- 状态色即语义(玉/琥珀/紫/翠/蓝/红),项目分类色锁明度转色相,两套色彩词汇互不越界
- 单一无衬线 UI 字族 + 等宽数据字族,实时数字一律表格数字
- 平面优先,深度靠色调分层;阴影只属于悬浮层(抽屉/菜单/toast)
- 动效只表状态,150–250ms,指数缓出,尊重 prefers-reduced-motion
- 壁纸为可选个性化层:默认关闭,开启后仍以暗色预设与低不透明度服从「数据是唯一主角」的底线
- 移动端(≤430px)是「手持罗盘」形态:重新组织交互而非缩放像素——底部 5-tab 拇指区导航、看板改状态 tab + 单列卡片流、抽屉/下拉/模态统一收敛为 bottom sheet、一切触控目标 ≥44px、hover 语义全部转点按;信息架构与桌面一致,密度让位于可点性

## 2. Colors

夜空底、墨色层、玉之品牌、六色状态、等明度分类——五套词汇各司其职。

### Primary
- **玉 Jade** (oklch(0.80 0.13 115)):品牌主色与「运行中」状态色。主按钮底色、当前导航项、焦点描边、键盘选中卡描边、运行脉冲点。配 **on-jade** (oklch(0.18 0.02 120)) 深色文字确保按钮对比。
- **沉玉 Jade-dim** (oklch(0.68 0.10 115)):主按钮 hover 态、用量指示条填充——玉的低亮度姿态。

### Secondary
- **琥珀 Amber** (oklch(0.78 0.14 80)):「等待输入/审批」专用。blocked 状态、needs 文案、审批卡边框、git 脏区计数、超阈值用量、定时任务的「需审批/已错过」胶囊。它出现即意味着"需要你"。
- **翠 Green** (oklch(0.74 0.12 155)):「已完成」专属状态色。会话看板/派发结果/定时任务运行历史的完成状态胶囊(`.pill-done`),以及成功退出的运行记录。绿色出现即意味着"这件事彻底完事了,不需要你再看"。
- **信使蓝 Blue** (oklch(0.72 0.11 245)):纯「信息」,不再表完成。未推送计数(↑n)、工作目录文字色、自绘下拉里目录值的字色、定时任务「待执行」排程胶囊(`.pill-scheduled`)——它标注事实,不宣告状态已终结。
- **紫 Violet** (oklch(0.73 0.11 300)):模型/编排同族色(派发状态行的模型名、自绘下拉里模型值的字色;亦作 ToolCard 编排类工具的类别色——Task 派发的即是子 agent,与模型标识同源)。**兼任「验收中」状态色**(`.pill-review`、`.tag.t-susp` 已挂起标签):琥珀严格独占「等待输入」(会话卡住动不了、必须你回话),验收中是「跑完了等你判断」——两者紧迫度不同,必须一眼可分,故验收中另起色相而非共用琥珀。验收中的胶囊圆点不脉动,与运行/阻塞的活跃态拉开层级。
- **赤 Red** (oklch(0.68 0.19 25)):错误与熔断,以及危险操作按钮。全站最稀有的颜色,出现即事故。

### Neutral
- **夜空 bg** (oklch(0.145 0.006 120)):页面底。**surface-2** (oklch(0.165 0.007 120)):侧栏与聊天区等第二层。**surface** (oklch(0.185 0.008 120)):面板/卡片/输入框。**hover** (oklch(0.215 0.009 120)):悬停提亮。四层构成色调深度阶梯。
- **墨 ink** (oklch(0.93 0.008 110)):正文与数据主体。**muted** (oklch(0.71 0.015 110)):次要说明。**faint** (oklch(0.60 0.012 110)):元数据与占位——三阶封顶,不再细分。
- **线 line / line-soft** (oklch(0.27/0.225 ~0.01 120)):1px 边框与分隔,永不加粗充当强调。
- **代码底 code-tint** (oklch(0.265 0.011 120)):派发输入框里行内代码 `x` 与代码块 ``` 的填充,比所在面(surface)亮一档半,配 1px inset 描边;与消息区 `.md code`「代码块比周围底浅一档」同一语汇。仅用于代码区间,不作通用高亮底。

### Chart Series
- **chart-1/2/3** (oklch(0.68 0.075 115) / oklch(0.65 0.065 300) / oklch(0.65 0.065 245)):堆叠图大面积填充专用(fable/opus/sonnet),比状态色低两档饱和,防大色块刺眼。图表永不直接使用状态色作系列色。

### ToolCard 工具类别色
回放/派发页里工具调用折叠卡(`.toolcard .tc-head .fn`)按「行为类别」而非逐工具上色,回答扫视时的真问题——agent 在做哪类事:
- **tool-skill** (oklch(0.78 0.12 345)):Skill / SlashCommand 独立记忆色,与其余类别拉开色相距离。
- **tool-exec** (oklch(0.78 0.13 180)):Bash / BashOutput / KillShell。刻意推至 H=180,与 --blue(245)相距 65°,0.75rem 等宽小字下仍可分——早期取 H=195 与蓝混淆不清,已废弃。
- **读取/检索**:Read / Grep / Glob / LSP / WebFetch / WebSearch 复用 **--blue**,不新增 token(WebFetch/WebSearch 若单列会与蓝在小字下不可分,并入读取类)。
- **tool-write** (oklch(0.78 0.12 55)):Edit / Write / NotebookEdit。
- **编排/规划**:Task / TodoWrite / EnterPlanMode / ExitPlanMode 复用 **--violet**(与模型标识同族,见上文 Named Rules 更新)。璇玑自己注入的委派工具 `mcp__xuanji__delegate` 也归此类(把活交给外部 agent 与 Task 派子代理是同一种行为);它在对话流里由委派卡取代,只有回放拿不到委派记录时才退回成这张工具卡。
- **其余(含 `mcp__*` 长尾与未知工具)**:muted 中性,不参与争色。
- `isError` 时一律红色内联覆盖,优先级高于类别色,与状态色语义一致。

### 思考深度色阶
思考深度五档由冷到暖,只用于思考档位(派发页底栏、⌘E 弹窗、设置里的两个思考下拉),不扩散到其它元素。获批原型:`wiki/design/prototype-session-effort.html` 方案 3。
- **ef-low** (oklch(0.78 0.10 200)) · **ef-medium** (oklch(0.78 0.12 158)) · **ef-high** (oklch(0.80 0.13 98)) · **ef-xhigh** (oklch(0.78 0.13 55)) · **ef-max** (oklch(0.76 0.15 8))。
- 与完成翠、等待琥珀、错误赤色相相近是用户知情后的选择,靠两点不混淆:永远与档位文字、强度格一起出现(不 color-alone);只出现在 `.xj-ef` 内。
- 档位未知或当前模型不支持时不上色,走 muted,文字为「—」。

### 平台品牌色(唯一的非语义色)
PR/MR 卡片用代码托管平台自家的品牌色标识来源,是全站唯一一处颜色不表状态的用法,故单列并严格圈定作用域:
- **pr-gitlab** (oklch(0.75 0.165 45)):GitLab 官方橙 #FC6D26 的色相,按深色底提亮至可读明度(实测 8.08:1)。只出现在 `.prcard[data-platform="gitlab"]` 的图标与编号上。
- **pr-github** (oklch(0.74 0.145 296)):GitHub 紫 #8250DF 同源。**与 --violet(300°)仅差 4°**,故严禁扩散到卡片以外——紫在本产品的既有语义是「待验收 / 编排类工具」,两者一旦同屏出现在同类元素上即不可分辨。
- 认不出的自建实例(platform=other)不上色,走中性 ink + 通用合并图形,不为「凑齐平台」而编造第三种品牌色。

### Markdown 回答高亮(设置可关)
Claude 回答(`.md`)默认给结构与强调上色,解决长回答「全是一种白、扫一眼找不到骨架」。设置 › 外观 › 阅读 ›「回答高亮」可关回全白靠字重(本机,`<html data-md-hl>`)。获批原型:`wiki/design/prototype-md-highlight.html`。

- **md-heading** (oklch(0.73 0.11 300)):h1 / h2 与表头。数值即 `--violet`:紫在本产品代表模型身份,回答的骨架就是模型给出的结构,语义同源;蓝 / 青已被读取 / 执行类工具卡占用,玉是全站最忙的品牌色,故不选。
- **md-heading-3** (oklch(0.76 0.11 345)):h3 及以下。由结构紫转 +45° 得到的邻近粉,用色相而非明度区分层级。与 `--tool-skill` 同色相,但只出现在 `.md` 标题文字上,不与技能卡的函数名同形。
- **md-strong** (oklch(0.78 0.14 80)):加粗。数值即 `--amber`。加粗是作者要读者注意的地方,与琥珀的「注意」语义同向。
- **md-quote** (oklch(0.64 0.085 300)):引用块左线,结构紫降明度降饱和。
- 列表圆点 / 序号退到 `--faint`;正文、链接(恒 jade)、行内码、代码块不变。标题里的加粗跟随标题色。

### Named Rules
**状态色即语义规则。** 玉=运行、琥珀=等待、绿=完成、蓝=纯信息、红=错误/熔断。「已完成」与「信息」是两件事:前者是终结状态,必须绿色;后者是事实标注(路径、计数、目录),永远蓝色,两者不得混用同一色相。状态色只出现在表达状态的元素上,任何装饰性使用都被禁止;状态永远配文字标签,不允许 color-alone。

**等明度分类规则。** 项目分类色一律 oklch(0.78 0.12 H) 只转色相(八色环:115/245/300/195/345/55/160/270,避开红与琥珀语义区),按首次出现顺序分配并持久化。不同项目一眼可分,而整屏亮度纹丝不动。

**一成玉规则。** 玉色在任何一屏的覆盖面积 ≤10%。它的稀有就是它的层级。

**玻璃表面规则。** 仅当用户显式开启壁纸「玻璃」档时,`--surface`/`--surface-2` 才由 `--wall-surface`(默认 30%,范围 25–95%)经 `color-mix(… , transparent)` 重映射为半透明,surface-2 恒比 surface 低 6 个百分点。这是全站唯一允许 surface 透明的场景;默认(壁纸关闭或纯壁纸档)surface 永远不透明。

**回答高亮作用域规则。** `--md-*` 只用于 `.md` 正文内的标题、表头、加粗与引用线,永不出现在胶囊、按钮、徽章等 UI 元素上。这是「状态色即语义规则」唯一的例外:`.md strong` 借用琥珀、标题借用紫,是用户在知悉琥珀「等待」语义的前提下拍板的(2026-10-21);它们是排版层级,不表达任何 UI 状态。反向同样成立:状态元素不得引用 `--md-*`。

## 3. Typography

**Display Font:** 无(本系统没有 display 字体;最大字号即 1.25rem 的视图标题)
**Body Font:** 系统无衬线栈(-apple-system / PingFang SC / Microsoft YaHei)
**Label/Mono Font:** ui-monospace / SF Mono / Menlo / Consolas

**Character:** 一族无衬线包办全部 UI 文字,等宽字族专职承载"机器的话"——路径、id、分支、命令、token 数、时钟。两族分工即语义:看到等宽字就是可信数据。

### Hierarchy
- **Display / 时钟** (500, 1.0625rem, mono, letter-spacing 0.02em, `font-variant-numeric: tabular-nums`):仪表盘右上角实时时钟,表格数字保证秒跳不抖版。
- **Headline** (600, 1.25rem):每视图一个 h1,`text-wrap: balance`。
- **Title** (600, 0.875rem):面板头 h2 与卡片标题(0.8125rem)。
- **Body** (400, 0.875rem, line-height 1.6):正文与聊天内容,长文 `text-wrap: pretty`,行长 ≤68ch。移动端(≤430px)正文升半档至 0.9375rem(15px),输入控件一律 ≥1rem(16px)防 iOS 聚焦自动缩放。
- **Label** (600, 0.6875rem):状态胶囊、tag、图例、提示文字。
- **Data** (400, 0.75–0.8125rem, mono):内联 `.mono` 取 0.8em 相对缩放。

### Named Rules
**表格数字规则。** 一切会跳动的数字(时钟、token 计数、百分比)必须开 `tabular-nums`,数字变化不得引起横向抖动。

**两族分工规则。** UI 说人话用无衬线,机器说话用等宽;禁止引入第三字族,禁止 display 字体出现在任何标签、按钮或数据上。

## 4. Elevation

平面优先。静止的界面完全平坦:深度靠四层色调阶梯(bg → surface-2 → surface → hover)与 1px 边框表达,面板与卡片在夜空底上以"更亮一档"的方式浮现,不投影。阴影是悬浮层的专属特权——只有脱离文档流悬在内容之上的东西(回放抽屉、自绘下拉菜单、toast)才允许投影,且一律大模糊低透明度的环境影。

### Shadow Vocabulary
- **抽屉影** (`box-shadow: -12px 0 32px oklch(0.05 0 0 / 0.45)`):右侧回放抽屉。
- **悬浮影** (`box-shadow: 0 8px 24px oklch(0.05 0 0 / 0.5)`):下拉菜单与 toast。
- **上滑影** (`box-shadow: 0 -8px 32px oklch(0.05 0 0 / 0.5)`):移动端 bottom sheet——抽屉影的竖屏镜像,同属悬浮层特权。
- **浮卡影** (`box-shadow: 0 18px 48px oklch(0 0 0 / .45), 0 2px 8px oklch(0 0 0 / .3)`):全局终端浮层——四周留白悬浮的大卡片,一层远影给体积、一层近影给落点。

### 壁纸玻璃档(可选深度材质)
玻璃档为面板与悬浮层(sidebar / panel / drawer / composer / chat / toast / scard / dd-menu / notice / wall-pop)叠加 `backdrop-filter: blur(var(--wall-frost)) saturate(1.1)`,让壁纸透过面板并被柔化。这是全站唯一被批准的 backdrop 模糊用途,默认 `--wall-frost: 0`(纯透明、无磨砂),仅用户主动调高(0–24px)才出现。壁纸图层本身(`#wall`)固定于 `z-index: -1`,以 `--wall-opacity`(默认 0.4)透出、`--wall-blur`(默认 0px)柔化,永不参与文档流。

### Named Rules
**悬浮才有影规则。** 任何贴在文档流里的元素(卡片、面板、按钮)禁止 box-shadow;看到影子就意味着"这层悬浮着,点外面会收回去"。

**磨砂即选项规则。** backdrop 模糊只属于用户显式开启的壁纸玻璃档,默认值恒为 0;任何非壁纸场景把 backdrop-filter 当装饰使用都被禁止。

**终端镜像例外规则。** 全局终端浮层的底色透明度与 backdrop 模糊**不是璇玑的装饰选择,而是用户外部终端配置的镜像**:值读自本机 Ghostty 的 `background-opacity` / `background-blur-radius`(当前 0.9 / 30)。读不到 Ghostty 配置时默认 100% 不透明、模糊 0,与「磨砂即选项」一致;用户在 设置 › 终端 里改的值同样属于显式选择。例外只对终端表面成立,不得借它给任何别的面板加模糊。

## 5. Components

组件性格:精密仪器的克制——形态安静,状态清晰,反馈即时(150ms)。

**四四触控规则。** 移动端(pointer: coarse)一切可点元素的命中区 ≥44×44px——视觉尺寸可以更小(如 6px 状态点、28px 开关),但触控区必须用 padding 或伪元素扩到 44px。hover 不是交互前提:凡桌面依赖 hover 的信息(悬停提示、hover 现身按钮)在移动端必须有点按等价物(下钻 sheet、常驻显示或省略),按压反馈用 `:active` 提亮(hover 色)。

### Buttons
- **Shape:** 轻圆角(6px)
- **Primary:** 玉底 + 深色字(jade / on-jade),padding 6px 14px,字重 600;hover 转沉玉;active 下沉 1px
- **Secondary(默认 .btn):** surface 底 + 1px line 边;hover 提亮至 hover 色并加亮边框
- **Danger:** 透明底 + 红字 + 45% 红边;hover 填 15% 红 tint
- **Quiet:** 无边透明,muted 字;hover 现身
- **尺寸:** 默认与 sm(3px 10px, 0.75rem)两档;disabled 一律 45% 透明度并禁用位移

### Chips(状态胶囊 / 标签 / 项目芯片)
- **状态胶囊 .pill:** 全圆角(99px),0.6875rem 600 字,「13% 同色 tint 底 + 全饱和字色 + 6px currentColor 圆点」三件套;运行态圆点 2s 脉冲
- **中性标签 .tag:** 方角(4px),1px line 边,muted 字——后台/终端/只读等事实性标注
- **项目芯片 .proj-chip:** 方角(4px),分类色 16% tint 底 + 同色 mono 字,悬停提示完整路径
- **定时任务来源 / 性质标签 .crn-src / .crn-kind:** 与项目芯片同一套「分类色 16% tint 底 + 同色字」,色相见「定时任务列表」

### Cards / Containers
- **Corner Style:** 面板与卡片 10px;卡片(.scard)内边距 12px 14px,面板头 12px 18px 加 1px line-soft 下分隔
- **Background:** surface 浮在 bg 上;hover 提亮至 hover 色并加亮边框
- **可变字段纪律:** 标题/路径单行省略,detail/needs 钳制两行(-webkit-line-clamp),全文走悬停提示与回放页
- **键盘选中:** 2px 玉色 outline(offset -1px)

### Inputs / Fields
- **Style:** surface 底,1px line 边,6px 圆角,padding 6px 12px;placeholder 用 muted(不再降级)
- **Focus:** 边框转玉色,无 glow;composer(多行输入容器)整体 focus-within 转玉边
- **全局焦点态:** `:focus-visible` 一律 2px 玉色 outline + 2px offset

### Navigation
- **品牌标(`.brand-mark`):** 侧栏顶部「璇玑玉璧」图形标,48px,单色剪影 `fill: currentColor` 继承玉色(`{colors.jade}`),与 token 同源联动、改色即生效。文字改为两行 lockup:「璇玑」单独一行(玉色、原 headline 尺寸),`xuanji · v1.0.0` 合并作 mono 小字副标题另起一行(中点分隔沿用 side-foot 区「claude CLI 2.1.202 · daemon 正常」同款写法)。浏览器 favicon 复用同一剪影(内联 SVG data URI,因跨文档取不到 CSS 变量,固定写死玉色 hex `#bbc75f`)。
- **侧栏:** 226px 固定列,surface-2 底;项 8px 12px、6px 圆角、muted 字;hover 提亮,active 玉 tint 底 + 玉字 + 600 字重;计数徽章 mono 全圆角
- **窄屏(≤960px):** 侧栏转顶部横条,品牌标保留、计数徽章隐藏
- **移动端(≤430px):** 导航沉底为 5-tab 拇指区栏(`.tabbar`:首页/会话/派发/定时/更多,surface-2 底 + 1px line-soft 上边线,高 58px + safe-area,active 玉字玉标);「会话」tab 挂琥珀徽章显示 blocked 数;项目/技能/经验/回顾收进「更多」二级页,顶栏出 ‹ 返回。顶栏与 tab 栏吸附时允许 backdrop blur 作滚动垫层——这是功能性模糊,不属玻璃拟态禁区
- **快捷键:** 数字 1–7 直切视图,按钮悬停提示对应键位;移动端无物理键盘,快捷键语义由 tab 栏与卡片大点击区承接

### 全局状态栏(Signature Component · `.statusbar`)
- **性格:** macOS 菜单栏的观象台译本。它是**外壳家具而非视图内容**——挂在 `.main` 顶部、所有 `<section class="view">` 之外,切视图时它不参与转场、不重挂载、不闪。整条只承载「与当前视图无关、但任何时刻都想瞥一眼」的环境信息;凡是只对某一个视图成立的数字,都不属于这里,该回它自己的 view-head。
- **形制:** 42px 高、`position: sticky; top: 0`、内容右对齐(靠近用户视线终点与窗口控件一侧)。左右内边距与 `.main` 同为 `clamp(32px, 3.5vw, 80px)`,再用等值负外边距出血到主区边缘,使模糊层贯通整幅宽度而不是浮在内容缩进里。底部 1px `{colors.line-soft}` 收边。
- **材质:** 底色 `{colors.bg}` 82% + `backdrop-filter: blur(10px)`。这是**功能性模糊——内容从下方滚过时保证状态栏文字可读**,与 mobile-topbar / tabbar 的吸附垫层同源,不属玻璃拟态禁区;禁止给它加边框高光、内阴影或任何让「玻璃感」本身成为观赏对象的处理。
- **widget 化:** 状态栏本身不认识任何具体信息,只提供插槽;每个 widget 是一枚 `.sb-item`(3px 9px、6px 圆角、`{colors.muted}` 11px 字、`tabular-nums`),相邻 widget 间以 14px 高的 1px 细竖线 `.sb-sep` 分隔。widget 分两类:纯展示用 `<span>`,可操作用 `<button>`(hover 提亮为 `{colors.hover}` 底 + `{colors.ink}` 字,唯一的悬停反馈,不位移不描边)。**新增信息一律是新增一枚 widget,不是把文字塞进已有 widget。**
- **图标认身份,颜色只留给异常:** 每枚前置一个 14px 线性图标(`.sb-ico`,1.7 线宽、`currentColor`,与侧栏图标同一套画法),不用圆点——圆点长得都一样,常年全绿等于没有信息,还稀释真正的黄与红。正常时图标与文字 `{colors.muted}`、数值 `{colors.ink}`,**整条一枚带颜色的都没有**;出现颜色就意味着该看一眼。
- **告警态(`.warn`):** 需要用户出手的 widget 图标、文字、数值整体转 `{colors.amber}`,故障态(`.bad`)整体转 `{colors.red}`,都不加脉冲——复用状态胶囊 `pill-blk` 的琥珀语义,状态色只表状态。
- **时钟 widget(`.sb-clock`):** 观象台时钟,自仪表盘迁入此处后成为全局常驻。日期(mono 12px `{colors.muted}`)与时间(mono 17px/500 `{colors.ink}`,即 `{typography.display}`)基线对齐、10px 间距,构成单一注视点;`tabular-nums` 保证秒位跳动不抖版。**尺寸与配色一字未改地沿用原仪表盘时钟**——它是全站唯一使用 display 级字号的常驻数据,这份重量是刻意的:时间是观象台的锚。
- **零值即消失:** 计数类 widget(如待验收数)为 0 时整枚移除,不显示 `0`、不留灰底占位。状态栏的每一枚 widget 都必须在此刻有话要说。
- **不重复原则:** 信息一旦升格为状态栏 widget,**它在视图内的旧位置必须删干净**。时钟迁入后仪表盘 view-head 的旧时钟即被移除——同屏两个钟是缺陷,不是冗余保险。与另一处**外壳**家具(侧栏 side-foot)同题不算违例,前提是粒度不同:状态栏的 daemon 一枚只回答「活着吗」,侧栏底部给的是 CLI 版本号全文。同粒度的两份拷贝仍然禁止。
- **移动端(≤430px):** 不渲染。移动端已有 `.mobile-topbar` 承接标识与 daemon 状态,44px 宽度里再压一条状态栏只会挤掉标题。

### 思考卡(Signature Component · 派发流内的模型推理)
- **性格:** 全站唯一一个「刻意不发光」的信息块。彩色是稀缺资源,已分配给工具卡函数名与用户消息底色;思考只用中性阶(faint 正文 / muted 悬停),永远落在助手正文之后的第二层级。
- **结构:** 无边框无底色,仅左侧 1px `{colors.line}` 竖线 + 16px 缩进构成轨道;头部一行 = 虚线圆环图标 + 「思考」标签(sans 11px/600)+ 耗时(mono 12px/400)+ `▾`。宽度与工具卡同为 68ch。
- **三态:**
  - *思考中(`.live`)*:默认展开逐字流出,头部禁用不可折叠,耗时位显示「进行中」,竖线 2.4s 呼吸、图标 3.6s 自转,尾随闪烁光标。
  - *收起(默认终态)*:模型转入正文的一刻自动坍缩为单行,耗时定格(如「25.5s」),可点开回看。
  - *展开*:body 显出;超过 1200 字符时限高 320px + 底部 56px 渐隐,附「展开全文」。
- **对比度纪律:** 正文与耗时均为 `{colors.faint}` 实色,实测 4.89:1 过 AA。耗时曾用 75% 透明度写法,实测仅 3.22:1——**层次由字体族/字重承担(mono 400 vs sans 600),不靠降透明度**。
- **不渲染的情形:** 模型未思考、或思考明文被服务端剥空时,不留任何占位(空卡片比没有卡片更糟)。历史会话回放一律不含思考卡。

### PR / MR 链接卡(Signature Component · 回放时间线里的元事件条)
- **性格:** 与「上下文已压缩」卡同属元事件层级(0.75rem、muted、非消息高度),但它可点,故用**实线** 1px `{colors.line-soft}` 边框与虚线的压缩卡分家;宽度 fit-content 上限 68ch,不占满行宽。
- **结构:** 单行 = 平台图标(14px,GitLab tanuki / GitHub mark / 通用合并图形)+ 编号(mono,GitLab 用 `!8087`、GitHub 用 `#38`)+ 仓库路径(mono 11.5px,`flex: 1 1 0` 截断)+ 元信息(「已创建 14:27 · 更新 26 次」)+ 悬停浮现的 `↗`。
- **状态:** 静止只有平台色在图标与编号上;悬停整条转 hover 底 + 平台色边框、`↗` 显形;`:focus-visible` 走全局玉色 outline,键盘可达。触屏(`hover: none`)下 `↗` 常显。
- **合并纪律:** 同一个 PR 的多条 `pr-link` 事件(每次 push / 合并都会重写一条,实测单会话可达 26 条)在 adapter 层合并为一张卡,只累加次数与最近时间。**逐条出卡即刷屏**,这是本组件存在的首要理由。
- **不表状态:** 事件本身无状态字段,创建/推送/合并写的是同一种记录,故卡片只报次数不报「已合并」——宁可少说,不可臆断。
- **跨天提示:** 行内时间只有时分,更新常跨天(实测跨 5 天),故完整日期放 `title` 悬停,避免「创建 14:27 · 最近更新 14:11」读成时间倒流。

### 自绘下拉(Signature Component)
原生 select 弹层由 OS 绘制无法主题化,故一律自绘(实现层用 shadcn/ui Select):无边触发钮(mono 字,按语义着色——目录蓝/模型紫)+ 悬浮菜单(surface 底、1px line 边、10px 圆角、悬浮影),选中项玉色对勾,Esc/外点关闭,贴近屏底的向上弹出。**模态内变体**(`.dd.down`):表单字段贴顶部而非屏底时,菜单改为向下弹出、触发钮补满字段宽度并现出 surface 底 + line 边框(而非无边贴文本),其余选中态/对勾/关闭逻辑与默认下拉完全一致——仅弹出方向与触发钮外观随上下文调整,组件词汇不分叉。

### 思考深度标签与弹窗(`.xj-ef` / `.xj-ef-box`)
标签 = 五根递增竖条(3px 宽,3→11px 高,点亮格数 = 档位)+ 档位名,两者同色;底栏里前缀「思考」保持 muted。显示的永远是**这一页的会话**实际生效的档位:已开始的会话取后端向 CLI 回读的值,待续接的会话取它历史里最后一次的值,只有新会话才显示「自动(x)」。弹窗复用 `.rp-box` 外观,行内为数字键帽 · 标签 · 说明 · 「当前」,因只有五六行不设搜索框;打开时停在当前档,1–5 直选(新会话 0 = 自动),同一快捷键再按一次关闭,底部一行写明作用范围。

### 居中模态(Signature Component)
新建类表单(如新建定时任务)用居中模态:`.modal` surface 底、1px line 边、10px 圆角、悬浮影,从 `translate(-50%,-46%)` 缓入到 `-50%,-50%` 并淡入(180ms);背景复用全站统一的 `.backdrop`(55% 黑度暗化,不与抽屉共享同一实例,可独立开关);modal-head 吸顶、modal-foot 常驻取消/主操作。何时选它而非抽屉:模态承载「从零创建」的表单;**编辑一个已存在的对象**走右侧抽屉(详情与编辑同处一屏,先看后改,如提示词抽屉、定时任务详情抽屉),抽屉底栏写明「尚未修改 / 有未保存的修改」,有未保存修改时 Esc / 外点 / 切换对象先确认。

### 会话状态条(Signature Component)
派发页输入框上下各一条超轻仪表:上条左侧 Context/Weekly 两枚用量指示(52px 微型进度条 + mono 百分比,超阈值转琥珀),右侧 agent 实时状态(等待审批琥珀脉冲/工作玉色脉冲/空闲灰);下条终端式状态行(蓝色 cwd ⎇ 玉色分支 + zsh 风格 `!n ?n ↑n` + 紫色模型名)。

### 外观 · 壁纸(Signature Component)
壁纸是**设置对话框「外观」分区**里的一族设置项(见下文「设置」组件);侧栏底部原 `.wall-btn` 入口升级为设置入口 `.stg-entry`,仍在标签处显示当前壁纸档位。三档模式 + 四个运行参数,全部经 `--wall-*` CSS 变量驱动,存 localStorage,永不写 `~/.claude`;本地大图(>1.5MB dataURL)仅当次会话生效不落盘。

**三档模式(`.filter-tabs` 分段):**
- **关闭:** 壁纸层隐藏,回到纯夜空底(默认)。
- **壁纸:** 壁纸透在主背景区,面板保持不透明——最保守,不改变任何面板可读性。
- **玻璃:** 面板转半透明毛玻璃,壁纸整体透出——仅此档启用 `--wall-surface` 与 `--wall-frost`。

**四个参数(滑杆,默认 40 / 0 / 30 / 0,均 `tabular-nums` 显示):**
- **不透明度** `--wall-opacity`(默认 40%,范围 5–50%):壁纸图层透出强度,始终生效。
- **模糊** `--wall-blur`(默认 0px,范围 0–24px):壁纸图层全局柔化,始终生效。
- **表面** `--wall-surface`(默认 30%,范围 25–95%):面板底色不透明度,仅玻璃档生效;调低即壁纸透进面板。
- **磨砂** `--wall-frost`(默认 0px,范围 0–24px):面板毛玻璃模糊强度,仅玻璃档生效;非玻璃档时对应滑杆置灰(`.is-off`)。

**图源:** 内置两个暗色 SVG 预设(星野=北斗缀夜空、山岚=层叠远山雾),支持本地图片与任意 URL;缩略图选中态玉色描边。**默认参数 40/0/30/0 是用户实测确认的舒适档,不得擅自更改。**

### Bottom Sheet(Signature Component · 移动端统一悬浮层)
移动端把桌面三种悬浮词汇(右侧抽屉、自绘下拉、居中模态)统一收敛为一种:底部上滑 sheet(`.sheet`:surface 底、1px line-soft 边、顶部 16px 圆角、上滑影、顶部 36×4px 抓手条、max-height 88dvh、底部 padding 含 safe-area)。回放/经验详情用普通高度,新建任务表单用全高;背景统一 `.backdrop`(55% 黑度),外点/Esc/✕ 关闭,220ms 指数缓出上滑。桌面自绘下拉在 sheet 内退化为**选项大行**(`.opt-row`:48px 高、mono 值按语义着色——目录蓝/模型紫、行尾玉色对勾单选),组件语义不变、形态随输入方式切换。**何时用 sheet、何时用页面**:临时上下文(回放、设置、确认、表单)用 sheet,持续任务空间(视图本身)用页面——sheet 关掉后你仍在原地。

### 移动端触屏形态(Signature Component)
- **会话看板:** 4 状态列改为吸顶分段控件(`.seg`:需要你/运行中/空闲/已完成,带 mono 计数,「需要你」非选中时挂琥珀脉冲点)+ 单列全宽卡片流;已完成默认收起近 5 条,「更早 n 条」虚线按钮展开。
- **派发页:** 触屏优先——底部输入栏(textarea 16px + 44×44px 玉色发送键)、审批卡大按钮化(允许/拒绝双列 + 总是允许整行,各 ≥44px)、桌面终端式状态行改为可横滑 `.ctx-chip` 胶囊行(目录蓝 ⎇ 分支玉 / 模型紫 / 权限 / 前后台),点任一胶囊开「会话设置」sheet;用量三仪表保留微缩形态,agent 状态钉住行尾永不被挤出。
- **项目/技能/经验:** 多列网格与表格一律改单列卡片流;技能启停用 46×28px 开关(`::before` 扩触控区至 44px),禁用走确认 sheet。

### 定时任务列表(Signature Component · `.crn-*` 统一列表 + 详情抽屉)
璇玑自己的定时任务与本机 launchd 任务(`~/Library/LaunchAgents` 里 label 含 `lilith` 的,`com.xuanji.backend` 永不列出)合在**同一块面板、同一张列表**里,不分区。2026-12-16 原型获批(`wiki/design/prototype-launchd.html`)。
- **行(`.crn-row`,48px):** 左起两枚定宽 tag——来源(`Xuanji` / `launchd`)与性质(`一次性` / `周期` / `常驻`)——再接名称;右侧依次是近 7 期状态点(仅璇玑周期任务)、例外状态胶囊、时间(mono tabular:cron 表达式 / `PID n` / 执行时刻)+ 相对时间(faint,「下次 今天 17:00」)、行尾**真开关**(技能页同款 `.switch`)。点行 = 打开右侧详情抽屉;点开关不开抽屉。
- **两套 tag 都有底色,都走等明度分类色**(oklch(0.78 0.12 H) 字 + 16% 同色 tint 底,4px 方角):来源 `Xuanji` 用品牌玉(它就是品牌本身)、`launchd` 用 270;性质 `周期` 195、`一次性` 345、`常驻` 50——取八色环里避开状态色与来源色的色相,五枚互不撞色,实测对比度均 ≥6.7:1。
- **开关管开 / 关,胶囊只报例外。** 待执行 / 已启用 / 已暂停 / 已停用 / 已取消一律由开关表达,不再出胶囊;健康任务整行没有胶囊。仍保留的只有:运行中(玉脉冲)、需审批(琥珀脉冲)、失败(红:含连续失败熔断、launchd 非零退出、常驻进程退出)。熔断 = 连续失败后**自动把开关拨到关**,原因写在相对时间位(「连续 3 次失败,已自动关闭」)与抽屉顶部。
- **排序:** 需审批 / 失败 / 运行中置顶 → 开着的按下次触发时间升序(不分来源,一眼看出接下来先跑什么)→ 关着的垫底。
- **已结束的一次性任务**收进底部折叠组(`.crn-group`,默认收起,surface-2 底 + 旋转箭头),行内只有结果胶囊(已完成绿 / 失败红 / 已错过琥珀 / 已取消灰)与时刻,**不留相对时间与开关的空位**,时刻右缘贴齐上方开关右缘。
- **launchd 显示名:** launchd 任务可在抽屉里起一个只在璇玑显示的别名(存璇玑库,不写 plist);设了别名时行内名称后跟一枚 faint mono 原名,抽屉标题下 meta 行给完整 label。
- **详情抽屉(`.drawer.crn-drawer`,沿用提示词抽屉的 `.pl-field` / `.pl-row` 词汇):** 头部 = 名称 + 来源 / 性质 tag + 例外胶囊 +「已开启 / 已关闭」。璇玑任务:名称、Prompt、目录、模型、执行时间、权限、预算、飞书通知可直接改,下接运行历史表(`.runs`,结果会话直连只读回放);已结束的一次性任务字段只读。launchd 任务:显示名、命令(只读)、执行时间(cron 子集,保存时展开为 StartCalendarInterval;分钟不许 `*` / `*/N`,展开上限 200 条)、plist 信息、日志末尾 200 行(stdout / stderr 两个 tab,同文件时合一)。执行时间输入框下实时写出「工作日 · 每天 13 个时刻 · 下次 今天 12:00」与展开出的时刻小块。底栏:左「删除」(仅璇玑)+ 修改状态字,右「立即运行 / 重启」+ 玉色「保存(⌘Enter)」;只改了 launchd 执行时间时按钮写「保存并重新加载」并二次确认,只改显示名直接保存。
- **确认:** 关闭任何任务都确认;开启 launchd 任务也确认(它改的是系统配置);璇玑任务开启不确认。
- 新建任务仍是居中模态(见「居中模态」),不进抽屉。

### 任务总结入口(Signature Component · composer 底栏的收口按钮)
派发页输入框底栏左端的 `.wrapup-btn`(⚑ 任务总结 + mono 角标 `⌘⏎`):玉色 13% tint 底 + 40% 玉描边 + 玉字,与紧邻的 faint 灰字 hint 形成一眼可辨的层级差。它借用「导航 active / 主操作」那套玉色词汇,但**刻意不加脉冲、不加发光**——wrapup 是语义触发、禁止自动执行的动作,入口的价值在常驻可达,稀缺的玉色本身就是高亮(仍在一成玉规则内)。会话未开始时 45% 透明并禁用,提示语讲清为什么不可用而不是沉默。角标是「机器的话」用 mono 承载,不与按钮文字争字重;移动端无物理键盘,角标隐藏、命中区撑到 44px。

### 已知残留块(`.residue`)
任务总结详情抽屉顶部的琥珀块:14% 琥珀 tint 底 + 35% 琥珀描边,头部一行「已知残留 · N 条」。它是抽屉里唯一被提到锚点区之上的段落——一条总结的六段正文里,「已知残留」是唯一意味着**还需要你回来处理**的内容,与琥珀「它出现即意味着需要你」的语义完全对齐。卡片模板里写「无」是合法写法,渲染前必须过滤,否则会出现一个写着「无」的琥珀警示块——那是纯噪声。

### 总结列表(`.wl-item` / `.rvwl-item`)
「总结」模块按日期分组(mono 小字组头),行 = 项目芯片 + 任务主题(单行省略)+ commit 数(mono faint)+ 状态胶囊;状态色沿用既有语义,不新造词汇:已合并=绿 `pill-done`(彻底完事)、待合并=蓝 `pill-sched`(事实标注,无需立刻处理)、未解决=琥珀 `pill-blk` 带脉冲点(需要你回来处理)。回顾页的「本周总结」是同一词汇的紧凑变体(`.rvwl-item`,加日期列、去 commit 数),点击下钻到「总结」模块——**同一份详情不在两处各维护一套**,状态胶囊也直接复用同一个组件。

### 速记浮层(`.tp-box` · ⌘J 两段式捕获)
顶部居中、距顶 22vh —— Spotlight/Raycast 建立的肌肉记忆位置,呼出后视线零搜索,半透明遮罩表达「临时压在当前视图之上」;22vh 而非更高,是给下方项目下拉留出展开空间。结构是**两段一线**:标题输入(0.9375rem,比列表正文大一号,是本浮层的主角)+ 项目模糊搜索框。键路径必须闭合成直线 `⌘J → 打字 → Tab → 搜项目 → ↩ → ↩`,其中确认项目后焦点自动回到标题框,**最后一次 ↩ 永远是「保存」**——同一个键在同一个浮层里不能有两种含义。项目框未输入时先列「最近使用」5 条(高频路径连打字都省),`Tab`/`⇧Tab` 与 `↑↓` 等价并在候选内循环,`Esc` 退回标题框而非直接关闭。不指定项目是合法终态:临时想法经常还没想清归属,不该为此卡住记录本身。

### 待办列表(`.td-item`)与开工按钮(`.td-go`)
按创建日分组(mono 组头,与总结模块同一词汇),行 = 勾选框 + 内容(单行省略)+ 项目芯片 + 停留时长(mono faint)+ 状态胶囊 + 开工。状态色继续复用既有语义、不新造:待办=中性 `pill-idle`、进行中=玉 `pill-run` 带脉冲点、已完成=绿 `pill-done`。**停留时长比内容更该被看见**——一条待办放了几天没动,是收集箱里最有行动价值的信号,故与状态胶囊并列常驻。`.td-go` 默认中性描边,悬停才染玉:玉色是稀缺资源,一整列常亮就不再是重点。勾选框未完成时中性、悬停才透出绿意——完成是奖励,不是默认期待;删除按钮悬停行才浮现,避免破坏性动作常驻。

### 待办来源横幅(`.from-todo`)
派发页 composer 上方的玉色 tint 条,说明本次会话由哪条待办发起,右端 ✕ 解除关联。它承担一条产品约束的可见化:待办「开工」只把内容**预填**进输入框、**不自动发送**(半句话想法直接发出去质量不高),所以界面必须解释「这段文字是哪来的、发出去会发生什么」。同理,会话结束不自动勾完成——那是人的判断。

### 验收面板(Signature Component · `.runbook`)
派发页消息区与状态条之间的常驻工具条——它是验收**阶段**的工作台,不是一条消息,所以不进消息流,而是夹在对话与输入框之间:抬眼看产出、低头点命令、就地回「验收通过」,一屏闭合。头部用紫罗兰(`.rb-label` + 30% 紫描边)接住「待验收」的既有语义色(与 `.pill-rev` 同源),**面板内部随即回到中性**——状态色是稀缺资源,只留给状态灯。折叠头常驻一行摘要(`● N 个环境运行中` / `环境未启动`),因为「有没有东西还开着」是收起面板后唯一还需要知道的事。

状态灯(`.rb-dot`)沿用全局状态词汇、不新造:faint=未启动、琥珀脉动=执行中、玉=就绪/完成、muted=已退出、红=失败或拦截。每个可执行项在按钮下方**常驻插值后的完整命令**(mono faint,参数段染蓝标出「这段是你填的」)——用户点的是一条命令而不是一个黑盒按钮,这与「数据可信优先:数字必须带口径」是同一条原则的两种形态。参数按类型渲染成日期选择器/下拉/勾选框,改动实时重算上方命令行。

两类「不可点」必须一眼可分,故走两个正交通道:依赖未就绪是**整行降透明 + 按钮禁用**(`.dep-wait`,语义是「还不能」,上游就绪后自动解除);命中防自斩黑名单是**红点 + 红底原因条**(`.rb-blocked`,语义是「永远不能」,并写清请改在终端手动执行)。拦截在渲染时就判定完毕,不等用户点了才报错。会话生成(未经模板入库)的项挂紫色 `.rb-origin` 标,首次执行弹完整命令确认层(复用 `.confirm-mask`),同会话内二次执行免确认。

### 轮次导航(Signature Component · `.turnhead` + 轮次目录)
长会话往回翻某一轮的两个入口,共用同一份「轮次索引」(会话里所有用户输入的序号 / 首行 / 时间)。

**吸顶轮次头**(`.turnhead`)贴在消息区顶缘,只在**当前轮的提问已整条滚出视口**时淡入——提问还看得见时它是冗余的,常驻等于在每屏顶部收一道税。一行内是「#序号 · 你 · 提问首行(单行省略,可点回跳)· 位置计数 · 上/下轮 · 目录」。它与全局状态栏是两种家具:状态栏属于外壳、跨视图常驻;轮次头属于当前会话、随滚动出现,故不共用样式,但沿用同一套「静止不喧哗」的性格。底色取**不透明** `surface-2`,不往 transparent 里混——壁纸开启后 body 转透明,任何混进 transparent 的底色都会把壁纸漏到小字背后(已两次实测踩到)。

**轮次目录**(⌘⇧O)复用命令弹窗那套骨架(`.rp-box` / `.wd-search` / `.rp-list` / `.rp-item`),不新造一套弹窗词汇:行 = 序号(mono faint)+ 提问首行 + 「当前」标 + 时间。打开时选中项**落在当前轮**,所以第一下 ↑ 天然就是「上一轮」;选中态仍是玉色描边环,与 `/wd`、`/resume` 完全一致。它与 ⌘F 分工明确:⌘F 找**词**,轮次目录找**轮**——前者要求你记得关键词,后者只要求你记得问过什么。

**跳转的落点必须被看见**:目标气泡描一圈玉环再淡出(1.4s),否则滚动结束后用户要重新在满屏文字里找自己要的那条。超出 `CHAT_SEED_LIMIT` 尚未装载的轮次在目录里标「未加载」并降为 muted 字,选中后先插骨架占位、再换成真实消息,并按高度差回补 `scrollTop` 保证视口不跳。`⌥↑`/`⌥↓` 是不开弹窗的相邻轮跳转;用 ⌥ 而非裸方向键,是因为输入框里的 `↑↓` 已经是历史回溯,同一个键不能有两种含义。

### 设置(Signature Component · `.stg-modal` 居中对话框)
全站唯一的偏好入口,取代原先散落各处的壁纸弹层。入口两处:侧栏底部齿轮行(`.stg-entry`,mono 态标签显示当前壁纸档位,沿用被它取代的 `.wall-btn` 的位置与尺寸)与全局 `⌘,`;移动端进「更多」菜单。

**为什么是居中对话框而非抽屉或独立页:** 设置是「顺手改一下再回去」的临时上下文,占一个侧栏 tab 会让它看起来像一块持续任务空间。它比抽屉承载的表单更宽(两栏 900×640),又不满屏——四周留出的底层页面是「你没有离开原地」的凭证。复用既有 `.modal` 词汇而非新造:与新建定时任务同族,都是「需要提交或放弃的编辑上下文」,区别只是设置改动即时生效、没有提交按钮。**玻璃档下 `.stg-modal` 必须钉死不透明 `surface`**,与 `.dd-menu` 同理——半透明会让底层正文透进设置项之间,而这里全是需要逐行读的短标签。

**结构:** 头部一行是标题 + 跨分区搜索框 + 关闭;主体左栏 148px 分区导航(派发/外观/快捷键/通知/高级,active 态玉色 tint,与侧栏主导航同一套 active 词汇),右栏单列表单。**头部与主体共用同一条竖轴**:标题占满左栏那一格,使搜索框左缘正好落在右栏内容线上(与分区标题、每个设置项标签同一条线),标题自身则与分区导航的文字左缘对齐。让头部按 flex 自然排布会把搜索框的左缘丢在左栏中间,既不贴分隔线也不贴内容线,是一条断掉的竖线。两栏几何(栏宽 / 栏内缩进 / 头部缩进与间隔)收在 CSS 变量里由两处共同引用,不各写一份数。移动端左栏变顶部横向 tab、竖轴不复存在,标题让回自然宽度把余量给搜索框。**不套卡片**——每项一行、行间 1px `line-soft` 分隔,分组用小号 faint 大写标题起头。行内三段:标签 + 一句说明(faint,讲清「改了会怎样」而不是复述标签)、控件、存储范围标记。

**存储范围标记(`.stg-scope`)是本组件的语义核心:** 每一行行尾一枚 34px mono 小标,「本机」= 只存这台浏览器的 localStorage(壁纸、字号、快捷键),「账户」= 存后端 `meta` 表并同步到手机(派发默认值、通知范围),后者玉色描边。个人工具跨设备用同一套数据,不标清楚就会反复出现「我在 Mac 上改了为什么手机没变」——用一枚常驻小标一次性答完,好过每次弹提示。**任何新增设置项都必须落在这两类之一并显式标注;两者都永不写 `~/.claude`。**

**跨分区搜索:** 输入即在全部分区里筛行并高亮命中词,命中的分区标题一并露出、左栏 active 态让位——因为用户找的是「那个设置项」,不是「它在哪个分区」。清空即回到当前分区。这与 ⌘F 找词、轮次目录找轮是同一族「我知道我要什么但不记得它在哪」的解法。

**快捷键分区(`.stg-keys`):** 全站键位在此汇成唯一一张表,按作用域分组(全局/派发/会话看板),键位用 `kbd` 词汇渲染(mono、1px line 边、surface-2 底),Mac 显示 ⌘、其余平台显示 Ctrl,一律由同一份 keymap 生成而非各处手写。点「改键」进录入态(键位位置闪烁提示「按下新组合…」),按下的组合若已被占用则**标黄并写明与谁冲突,绝不静默覆盖**——键位是肌肉记忆,静默换绑比拒绝改键伤得更深。语义由别处决定的键位(发送/换行)标为固定并给一条「去设置」的跳转,不在两处重复同一个开关。

**下拉一律用自绘 `.dd.down`(模态内变体),不用原生 `select`** —— 原生弹层由 OS 绘制,蓝底高亮与系统圆角在这套近黑玉调里是异物。语义着色与派发页底栏保持同一套:模型紫、工作目录蓝,思考深度走 `.xj-ef` 色阶标签,权限走 `.dd.dim`(muted + sans);同一个概念在设置里和在派发底栏里必须是同一个颜色,否则用户要记两套。

**菜单的容身之处是这个组件唯一的结构陷阱:** 右栏 `.stg-pane` 是滚动容器,绝对定位的菜单会被它裁掉;而改 `position: fixed` 同样不行 —— `.modal` 用 `transform` 居中,**transform 祖先会成为 fixed 的包含块**,菜单于是按对话框左上角而非视口算坐标、飞到对话框外,再被 `overflow: hidden` 裁成一条。正确解法是打开时把菜单挂到既不滚动、又在对话框边界内的 `.stg-body` 上,按触发钮算相对坐标,下方放不下就向上翻;`.stg-pane` 一滚、切分区、进搜索一律收起,不做跟随。实现层用带 portal 的 Select(Radix)时同理:portal 目标要么是 body(此时菜单需自行避让对话框),要么就是这一层,别默认挂在触发钮原地。

**壁纸关闭时仍可挑图,选中即自动开到「壁纸」档。** 挑图这个动作本身就表达了「我想用壁纸」,要求先盲开再挑是把顺序颠倒了;参数滑杆才是真正该在关闭档禁用的东西——壁纸关着时它们没有可调的对象。

**行组件必须定义在面板组件之外。** 定义在内部时每次渲染都是新的组件类型,React 会把整棵子树卸载重建,壁纸那一行藏着的 `input[type=file]` 会连同已经打开的系统文件选择器一起被关掉。

**开关必须真的接着消费端。** 通知分区的范围与事件取与(两者都开才发),由后端在发通知前统一判定;后端目前没有向终端会话发通知的路径,故该行照实置灰并写明原因——一个打开后什么也不会发生的开关,比没有这个开关更糟。

**恢复默认** 按分区提供,不做全局一键重置;点下即时生效并 toast 回执,回退到的是代码里的 `*_DEFAULTS` 常量而非上次保存值。

### 系统监控(Signature Component · 状态栏内存/CPU 指示 + `.ram-pop` 弹窗)
- **定位:** 回答「机器为什么卡、是谁在占」,并把答案落到能在璇玑里直接处置的对象上(派发会话)。它是两枚常驻状态栏 widget(内存在左、CPU 紧随),不是一个视图——与时钟一样属于「任何时刻都想瞥一眼」的环境信息。
- **指示器:** 标准 `.sb-item`:前置图标 + 文案。内存读作「内存 72%」——实际占用率 =(active + wired + 压缩器占用页)÷ `hw.memsize`,可回收缓存与真空闲不算占用;**状态栏不出现任何 swap 数据**(swap 总量由系统按需扩缩,占比无意义)。CPU 读作「CPU 33%」,数字 mono `tabular-nums`。颜色只来自判定等级:正常 muted 图标 + ink 数字,警告整体 `{colors.amber}`,严重整体 `{colors.red}`;采样失败整枚转 `{colors.faint}`、数字换成「—」,文字写明「采样失败」,**永不 color-alone**。内存等级直接取内核 `kern.memorystatus_vm_pressure_level`(1/2/4,与活动监视器同源),不提供阈值设置;CPU 用「用户 + 系统」对照可调阈值(默认黄 60 / 红 85)。两者都受「连续 N 次才变色」防抖。术语两边统一:压力正常 / 压力警告 / 压力严重。
- **弹窗(`.ram-pop`):** 挂在指示器下方右对齐,460px,与 `.dd-menu` 同一套浮层语汇(surface 底 + line 边 + md 圆角 + 投影),玻璃档下钉死不透明,理由同自绘下拉。头部是「内存 / CPU」两段 `.seg` tab + 等级胶囊(复用 `pill-done / pill-blk / pill-err`)+ 右侧 mono「N 秒前采样 · 每 Ns」。点哪枚指示器就开哪个 tab;弹窗开着时点另一枚 = 切 tab,不关闭。
- **条形:** 两条(物理内存、CPU)一律照抄仪表盘 token 用量「开发 vs 自动化」对比条 `.cmp-track`:10px 高、5px 圆角、段间无缝、底轨 `--tint-muted`(muted 12%)。**空闲/未用不画段,直接露出底轨**;图例用 `.cmp-legend`,「空闲」那枚方块与底轨同色。物理内存四段:应用占用(active+wired,`chart-1`)| 压缩器(`chart-2`)| 可回收缓存(inactive+purgeable+speculative,`chart-3`)| 真空闲(底轨)。物理内存行右侧标「占用 N%」,与状态栏同一个数。**Swap 不画条**:只一行「Swap(磁盘) · 已用 15.1G」,数字颜色跟随内存等级——swap 总量由 macOS 按需扩缩(实测 17.4G → 16.0G),画成「占总量比例」会误导。CPU 条用户 `chart-1` / 系统 `chart-2`。
- **排行:** 进程树按 ppid 聚合到应用(`.app` 包名归一;launchd 直属系统服务单列),可展开到进程。行是 4 列 grid(14px chevron | 名称 | 两列 64px 右对齐 mono 数值);内存 tab 按「总占用」(top MEM)降序,两列为「总占用 / 压缩+换出」(总占用在前,展开的进程同口径排序;建议规则仍按压缩+换出选对象),CPU tab 为「%CPU / 占整机」(%CPU 单核 100%、满载 = 核数 × 100,口径放列头 title,不另写说明段)。璇玑派发会话归入一组并打 `t-susp` 小标「璇玑」,终端 claude 会话归入另一组打中性「终端」标。
- **处置入口:** 派发会话的每个进程行下挂一行小号 `btn-sm`「关闭会话以释放 ≈N」,复用看板 `closeSession` 的确认文案与接口;终端会话行只读,不给按钮(璇玑不结束用户终端里的进程)。
- **建议框(`.ram-tip`):** 琥珀 tint 底 + 左侧 2px 琥珀竖线的提示块,**纯规则、不调 LLM**:取排行前列应用按进程特征匹配规则表,先命中先用,每条末尾 mono 小字「规则 · id」让用户知道它为什么这么说。CPU 规则 `kernel-swap` 在 kernel_task 高且内存压力 ≥ 警告时指向内存,并给一枚「看内存 →」文字按钮切 tab。压力正常且 swap 低时整块换成一句 muted「无需处理」。不加结论句段落。
- **会话卡片数字(`.ram-chip`):** 卡片 `.top` 行尾一枚 mono 11px 数字(faint),≥1G 转 amber、≥3G 转 red 加粗;CPU 数字默认只在偏高时出现(占整机 ≥ 黄阈值或单会话 ≥ 50%),以免挤压标题。点数字 = 打开弹窗对应 tab,展开该会话所在应用并高亮(`tint-jade` 底 + 1.2s 玉色描边淡出)滚动到其进程行;**卡片内不再有展开明细面板**——明细只有一处,就是弹窗。卡片高度与无数字时逐像素一致。
- **设置 › 系统监控:** 启用内存 / 启用 CPU、采样间隔(5/10/30/60s)、变色防抖(1/2/3 次,说明里实时换算「≈ N×间隔 秒」)、无人查看时暂停采样、CPU 黄/红阈值(滑杆,黄 ≥ 红时说明转 amber 并拒绝保存)——均为「账户」;卡片显示内存 / CPU(始终 / 偏高时 / 不显示)为「本机」。「派发会话」小组的**空闲自动退出**(关闭 / 10 / 30 / 60 / 120 分钟,默认 30,「账户」):验收中 / 空闲、无进行中回合与旁路提问的派发会话超时即结束子进程,**卡片与记录保留、仍在原列**,下条消息以 `--resume` 冷启动接上;其进程随之从弹窗排行消失,卡片数字变成一枚 faint「—」,原因只写在悬停提示里,不加常驻标记。关闭某项监控时状态栏对应指示、卡片数字、弹窗对应 tab 一并消失。

### Claude 登录有效期(Signature Component · 状态栏「登录」+ `.xj-login-pop` 弹窗)
- **定位:** 在登录过期、会话成片报认证失败之前提醒。位于待验收之后、daemon 之前,常驻。
- **五态:** > 7 天「登录正常」(**不显示天数**,想看点开弹窗);≤ 7 天 `.warn`「登录剩余 5 天」;≤ 24 小时 `.bad`「登录剩余 9 小时」;已失效 `.bad`「登录已失效」;读不到「登录 —」整枚 `{colors.faint}`。**失效以会话实际收到的认证失败为准**,倒计时还剩多少都不算——登录可能远早于到期时间就失效。
- **弹窗:** 复用 `.ram-pop` 外壳,380px。头部「Claude 登录」+ 等级胶囊 + 「HH:MM 读取」;剩余 / 到期时间 / 登录方式三行;提示块复用 `.ram-tip`(红色阶段换 red + `tint-red`);底部登录命令与「复制命令」。不展示邮箱、组织。
- **红色阶段自动弹出:** 进入 ≤ 24 小时或已失效时各自动弹一次,不抢焦点;点空白处与 Esc 都不关,只有「知道了」或点状态栏那一枚才关。关掉后同一阶段不再自动弹(刷新页面也不弹),状态栏保持红色;恢复正常后弹窗自动收起。手动打开的弹窗仍是点外面 / Esc 即关。

### 正在播放(Signature Component · 状态栏 `.xj-np`)
- **定位:** 瞥一眼知道网易云在放什么、唱到哪一句。除红心外只展示,不可点、无播放控制;只认网易云,其它应用在播放时不显示。
- **位置:** 状态栏最左一枚。整条右对齐,歌名长短变化只影响它自己,右侧各枚不移动。
- **形制:** 标准 `.sb-item`:14px 跳动条 + 「歌名 – 歌手」(歌名 `{colors.ink}`,歌手 `{colors.muted}`),文字最宽 240px,超出省略,悬停提示给全文与专辑。换歌时文字 200ms 淡入。
- **跳动条(`.xj-np-eq`):** 四根 2px 竖条,只做 `transform` 动画,颜色随 `{colors.muted}`。它**只表示正在播放,不跟随真实声音**——不得在文案里称作波形或频谱。暂停时静止在最低点且歌名转 `{colors.muted}`;`prefers-reduced-motion` 下播放态静止在 60% 高度,仍与暂停可辨。
- **消失:** 没在播放、暂停超过 10 分钟、读不到时整枚移除。窗口 ≤ 1360px 收起歌手,≤ 1260px 整枚隐藏,让位给需要处置的指标。
- **歌词(设置 › 外观 › 歌词,默认不显示):** 不显示 / 状态栏 / 侧边栏三选一,另有透明度(20–100%,作用于歌词与侧栏歌名)、翻译、罗马音(仅侧栏)。同一首歌只出现在一处:侧栏在显示时状态栏那一枚整枚收起;侧栏放不下(窗口太矮或侧栏收成横条)时退回状态栏歌名。
- **状态栏歌词(`.xj-lb`):** 当前句替换歌名,宽 340px 可压缩;放不下时先停一下再匀速向左滚到末尾,赶在下一句之前到头,两端 10–14px 渐隐。译文接在原文后、`{colors.muted}`。前奏期间显示歌名。
- **侧栏歌词(`.xj-ls`):** 占菜单与底栏之间的空位。顶部是跳动条 + 歌名 + 歌手,各一行、超出省略;下方当前句加粗、放大 1.14 倍并居中,相邻句 72%、其余 50% 不透明,上下渐隐(已到顶或到底的一侧不渐隐)。首尾不垫空白:歌词紧接在歌名下方,开头几句在原位高亮,唱到中间才开始滚动,结尾同理。放大用 `transform`,不改换行。滚轮或键盘翻看后停手 3 秒回到当前句。
- **与看板娘重叠(她停在左下时):** 歌词叠在前面,角色调淡到 25%,非当前句提亮并用底色描边;没有歌词时她恢复正常。她说话时歌词让到 12%,气泡优先。
- **不滚动的情况:** 试听片段(起点未知)与版本时长不一致时,侧栏从头静态显示并注明「歌词不跟随播放」,状态栏显示歌名。查找中、没有歌词、登录失效都不在界面上报错,只显示歌名;登录状态在设置里看。
- **红心(`.xj-like`):** 侧栏在歌名右侧,状态栏在歌名或歌词之后;24px 点击区、14px 图标。已红心 = 实心 `{colors.ink}`,未红心 = 空心 `{colors.muted}`,靠形状区分,**不用红色**(红色只表示出错)。点击立即切换、不弹确认;失败退回并 toast 说明。认不准是曲库里哪一条时整个不渲染,宁缺毋错。

### 全局终端(Signature Component · `.tty-c` 浮层 + 状态栏 `#tty-sb`)
- **定位:** 在璇玑里随手跑命令,不必切去外部终端。它是**任意视图 ⌘` 呼出/再按收起**的单实例浮层,不是一个视图、不占侧栏导航位;切视图默认保持原位(可设为自动收起,进程不停)。Esc **不**收起——留给 vim 等全屏程序。后端是真 zsh(node-pty),前端 xterm.js;璇玑只提供外壳,shell 行为(别名、插件、p10k 提示符)完全来自用户的 zshrc。
- **外形:** 悬浮卡片而非贴边抽屉——左贴侧栏右侧 12px、右/下各 12px 留白,`{rounded.md}` 圆角,1px 描边(theme.foreground 14%),浮卡影。默认高 340px,顶部 7px 拖拽条(中央 36×2px 短横)跟手调高,最大化到 `100vh - 56px`。窄屏(≤1100px)左侧也收成 12px。
- **一整块终端表面:** 标签栏 + 正文共用终端主题的颜色,**不用璇玑玉色 token**——它要看起来和用户本机 Ghostty 是同一个东西。标签:等宽 12px,活动标签 theme.foreground + 2px 下划线(palette 4 蓝),运行中的标签圆点转 palette 2 绿并脉冲。标签栏右侧依次是新终端目录下拉(沿用璇玑 `.dd-menu` 实心外壳,向上弹出)、⚙ 终端设置、⤢ 最大化、✕ 收起。
- **外观来源:** 默认「跟随 Ghostty」:主题(Catppuccin Frappe)、字体、字号、背景色/不透明度/模糊、光标样式与闪烁全部读本机 Ghostty 配置并解析其主题文件;字体按 **Ghostty 实际渲染的**来,不按配置写的名字(配置写 Maple Mono NF CN 但本机未装,Ghostty 回退到内置 JetBrains Mono,璇玑随之用 JetBrains Mono)。光标闪烁**只听设置**:吞掉程序发来的 DECSET/DECRST 12 并在 DECSCUSR 后重设闪烁(xterm-256color 的 cnorm 自带 `?12l`,不吞则一启动就停闪),形状仍交给程序。任一项在设置里被改动即整体转「自定义」,一键可回到跟随。读不到 Ghostty 时回退「璇玑 · 玉」主题 + 100% 不透明 + 模糊 0。
- **背景:** 背景色(默认取主题 background)→ 可选背景图(cover,独立不透明度,默认 35%,与璇玑壁纸互不影响)→ 文字。整块按不透明度透出后方页面与壁纸。
- **动效:** 只动 transform:呼出 160ms `{ease}`(自 `translateY(100% + 12px)` 滑入),收起 150ms ease-in 后 `visibility: hidden`;用 transition 而非 keyframes,连按 ⌘` 从当前位置平滑折返。拖高时关闭过渡。xterm 的 fit 在 transitionend 后调用,动画期间不重排。`prefers-reduced-motion` 降级为 80ms 淡入淡出。
- **新终端目录:** 「跟随会话」(默认):在派发页呼出/新建时取当前会话的 worktree,其它页面用上次目录;可改为上次目录 / 家目录。目录下拉在派发页首行多一项玉色「当前会话 worktree」。
- **输入法:** 组字期间拼音只画成光标处的下划线预编辑,上屏后才进入命令行;接键的隐藏 textarea 跟随光标,候选框贴光标弹出。
- **状态栏指示器(`#tty-sb`):** 标准 `.sb-item`,位于系统监控之后、待验收之前。文案「终端 未开 / N 个 / N 在跑」,状态只由文案表达,不变色。点击等同 ⌘`。
- **设置 › 终端:** 各行**只有标签与控件,不写说明小字**(用户 2026-09-24 明确要求删掉);唯一例外是「呼出 / 收起」检测到上游占用时出一行 amber 提示。顶部一条来源说明(绿点 + 「已读取 Ghostty x.y 配置 <路径>」+ 重新读取)。分组「外观」(外观来源 · 主题卡片 5 列)、「背景」(背景颜色取色器 + 跟随配色 / 背景不透明度 30–100 / 背景模糊 0–40 / 背景图片 / 图片不透明度)、「文字与光标」(字体只读展示 / 字号 11–20 / 光标竖线·方块·下划线 + 闪烁)——均「本机」;「行为」(呼出快捷键 / 新终端默认目录 / 切换视图时)为「账户」。
- **快捷键冲突检测:** 「呼出 / 收起」一行实时检测并以 amber 文字标出占用 ⌘` 的上游:Ghostty `global:` 热键、macOS「移动焦点到下一个窗口」(symbolichotkeys 27,默认就是 ⌘`)。Chrome 会自行截走 ⌘` / ⌃`,页面无从检测,只在说明里写明「在 Chrome 中请点状态栏或改键」;Pake 壳(WebKit)不受影响。快捷键表同步出现「呼出 / 收起终端」一行。
- **安全边界:** 终端 WebSocket 只接受本机直连;经 Tailscale serve 等反向代理进来的请求一律拒绝(手机端暂不提供终端)。

### 旁路提问(Signature Component · `.btw` 右侧停靠面板)
「顺便问一句」的专属窗口:拿着主对话全部上下文作答,但答案**不进主对话**、不占它的 context、不打断它正在跑的回合。面板停靠在派发页右栏(400px,窄屏 340px),与消息区 / 状态条 / 输入框 / 终端行四行等高贯穿——它是主对话的**旁注**而非另一个对话,所以不做成第二个聊天流,也不做成弹窗盖住主对话。

**紫 = 旁路语义**。`--violet` 在派发页原本表「模型 / 编排」,这里扩展为「与主对话隔离的旁路」:输入框以 `/btw` 开头即上紫色描边 + 顶部一行「旁路提问 · 不进主对话」标记、发送键转紫改叫「问旁路」;面板标题旁的「答案不进主对话」芯片、问句前的 `/btw` mono 前缀、状态条「旁路 N」计数的问号都用同一色。它不是装饰,是在每个入口反复确认「这一问走的是旁路」——用户最怕的是不小心把一句闲问塞进正在跑的任务里。

**面板只是窗口,记录在库里**。答案一回来就自动存进自有库,底部一行「已存 · 旁路记录」是状态说明不是按钮;关面板不丢,`⌘/`(输入框为空时)或状态条计数芯片随时重开并停在最后一条,`⇧←` / `⇧→` 翻记录,`≡` 切到复用 `.rp-list` / `.rp-item` 骨架的可搜索列表。三种单条状态:提问中(骨架 + 紫点「回答中 · 主对话未打断,仍在继续」+ 取消)、已答(Markdown 正文 + 复制 / 存为经验 / 钉入主对话)、失败(琥珀 tint 块 + 重问 / 改到主对话问)。「钉入主对话」是旁路内容进入主对话的**唯一路径**,主对话正在跑时禁用;「存为经验」会写 `~/.claude`,必经确认。

### 提示词库(Signature Component · 侧栏「提示词」页 + 派发页 `/p` 面板 + 钉选 chip)
- **定位:** 反复粘贴的开场白 / 排障模板 / 固定要求的库。与技能、CLI 自定义斜杠命令的分工是**「填进输入框、改两句再发」**而非「选中即执行」,所以入口全在派发页输入框附近,管理页只管增删改与钉选。数据在自有 SQLite(账户级,手机端同步),`~/.claude` 不写。
- **管理页:** 与「经验」同构——`view-head`(标题 + 「N 条 · M 条已钉选」副标 + 右侧玉色「新建」)、`mem-toolbar`(320px 搜索框 + 全部 / 已钉选 / 全局 / 项目专属 `filter-tabs`)、`.panel` 列表。行(`.pl-item`)六列:钉选图钉(22px,未钉 faint、已钉玉色,hover 玉 tint)/ 触发词 mono `/p debug` / 名称 / 正文首行 mono 截断 / 作用域胶囊(全局 = muted tint,项目 = 玉 tint + mono 短名)/ 次数 mono faint 右对齐。≤760px 只留图钉 / 名称 / 作用域。空库态给三条 mono 示例(`/p debug` `/p bg` `/p en`)+「新建第一条」。
- **抽屉编辑器:** 标准 `Drawer`。第一行两列:名称 / 触发词(`/p` 前缀 faint mono + mono 输入框,下方 help 小字);第二行作用域独占(自绘下拉模态内变体 `.dd.down`,**不用原生 select**:全局 / 仅某项目,候选来自 `~/.claude/projects`,常 30+ 项,菜单封顶 320px 内部滚动)。**钉选不在抽屉里改**——列表行左侧的图钉是唯一入口,抽屉 meta 行只提示「已钉选 / 未钉选 · 在列表图钉处切换」。正文 `.pl-body`:mono、`surface-2` 底、最小 168px、可纵向拖高;下方「插入变量」一排紫色胶囊(`{{cursor}} {{cwd}} {{branch}} {{date}} {{clipboard}}`,点击在光标处插入);再下方「插入效果预览」虚线框,变量解析后展示、`{{cursor}}` 画成一条闪烁的玉色竖线。脚部:左「删除」danger,右「在派发页插入」+ 玉色「保存」。
- **派发页 `/` 面板:** 空 `/` 时顶部多一组「提示词」(分组标题行 `.pl-grp`:0.625rem faint 加宽字距 + mono 条数 + 右侧 `/p 只看这组`),按使用次数取前 3 条,其后是原有「命令」组;输入字符后退化为扁平混排,**不出分组标题**(打字时标题只会挡候选)。提示词行与命令行像素一致,唯一区别是描述前一枚紫色「插入」小标(`.pl-tag`,0.5625rem,violet 14% tint;选中态加深到 30%)——紫 = 「与执行隔离」,与旁路提问共用一个语义。`/p ` 之后进入只看提示词模式,参数当查询词(`/p de` 过滤到 `/p debug`),这是唯一一条把参数当查询词的命令。选中(Tab / ⏎ / 点击)= 解析变量后填进输入框、光标停在 `{{cursor}}`,**绝不发送**。
- **钉选 chip:** 空输入框时原来写死的三枚 `.sugg` 建议按钮改由钉选驱动,像素不变,chip 文案右侧多一个 mono faint 触发词;下方一行 `.pl-manage` 小字「钉选 N/4 · 管理」(无钉选 / 无库时换成引导语),链接 dotted 下划线。上限 4 条:超过一行就没人看第二行。
- **作用域:** 全局的到处可见,绑项目的只在该工作目录的派发页出现(面板、chip、`/p` 命令一并过滤);管理页不过滤,只用胶囊标出。

### 飞书中控(Signature Component · 飞书单聊卡片 + 设置 › 飞书)
获批原型:`wiki/design/prototype-feishu.html`(2026-11-11)。

- **定位:** 人离开 Mac(锁屏)时,把需要处理的事推到飞书机器人单聊,并能在飞书里审批、回答、续接、派发。它是璇玑的**远程遥控器**,不是把网页搬进飞书:终端、仪表盘、技能、经验都不进飞书。
- **两套视觉词汇,不混用:** 飞书卡片只用飞书卡片 2.0 自带组件(header 模板色 / markdown / column_set / button / select_static / input / checker / form),跟随飞书客户端的浅色、深色外观,**不套璇玑近黑玉调**——它活在飞书里,要像飞书的东西。设置页「飞书」分区则完全沿用 `.stg-modal` 既有词汇。
- **卡片顶色 = 状态语义(与网页同义,换成飞书色名):** `orange` 待你处理(审批、提问)· `wathet` 进行中 · `green` 回合完成 · `red` 出错 · `blue` 信息与操作(会话列表、派发表单、选择卡)· `grey` 已处理 / 已失效。一张卡片被处理后**原地变灰**,并写明「何时在哪里处理」,按钮消失,防止重复点击。
- **项目标签(方案 D,用户 2026-11-11 选定):** 用飞书 `text_tag` 内置色名,不用自定义 RGBA。序号与网页同一个(后端调色板),按 `idx % 11` 映射:`lime · blue · turquoise · carmine · carmine · wathet · green · violet · turquoise · purple · indigo`。红 / 橙 / 黄留给状态,`neutral` 留给「终端只读」等灰标签,都不分给项目;9 色对 11 个色相,故 idx 3/4、2/8 两对在飞书里同色,颜色只是近似。标签出现在两处:会话列表行内紧跟会话名,会话类卡片的 header 右上角(`text_tag_list`)。飞书按钮文字不能着色,需要标项目时把标签放在按钮上方。
- **卡片家族:**
  - 待审批:工具名、Claude 给的说明、截断 500 字的命令,按钮「批准 / 总是允许 / 拒绝」;「总是允许」仅在 SDK 给出权限建议时出现。
  - 提问:单选题每个选项一个整宽按钮(说明写在第二行);多选题用勾选框加「提交」,一项都没选时提示「至少选一项」。
  - 进度卡:每轮一张,首行加粗写阶段(「正在执行 Bash…」/「正在思考…」),其下一行灰字「已用 Ns · 共 N 步 · 上下文 x%」,再下是**逐步累积的时间线**(用户 2026-11-11 指定参照 ~/feishu-claude):每步一行 `⏳/✅/❌ **工具名**　\`入参\` 耗时`,中途发言一行 `💬` 灰字;只留最近 12 步,更早的折成「…更早的 N 步已折叠」。刷新节奏:有新步骤满 2 秒推一次,没有新步骤也每 5 秒心跳一次,让「已用」与运行中步骤的秒数持续走动(只靠事件驱动会卡在 0s 再突然跳到 13s);不逐秒刷。结束后**同一张卡**原地变成回合完成卡:正文(超过 1200 字折叠 +「完整回复」分段补发)+ 默认收起的「执行过程(N 步)」面板(不含最后一段正文)+ 一行耗时 / 工具次数 / 花费 / 上下文。
  - 出错:错误原文截断 +「会话已保留」+「重试上一条」。
  - 会话列表(`/ls`):分组「待处理 → 运行中 → 空闲·待验收」;**组内按项目归拢**,每个项目一个带边框的浅色框(`interactive_container`,8px 圆角,做法参照 anomaly-board 日报卡,用户 2026-11-11 指定;边框与底色用自定义 RGBA 低透明度——底 0.06 / 0.10、边 0.22 / 0.30(浅色 / 深色),色相随项目标签色。飞书内置 `-50 / -200` 档在深色模式下是大块饱和色,用户嫌太深已弃用),框顶一枚项目标签 + 「N 个」,框之间与框内各行都按最近活动倒序;行 = 会话名 / 灰字一句摘要(去掉 markdown 记号,40 字)· 时间 / 右侧动作,行内不再重复项目标签。动作:「续接」;待审批的会话给「重发审批卡」(不在列表里直接审批,防误点);终端里仍开着的会话只给 `neutral`「终端只读」标签,不给按钮(会话所有权铁律)。
  - 已切换会话:点「续接」后推出,只有标题栏和「上一轮 Claude 说:」摘要。「续接」本身不替你发任何消息。
  - 派发表单(`/new`):项目 / 任务 / 模型,权限模式沿用设置页默认值,不在飞书里暴露。
- **文案克制(用户 2026-11-11 明确要求):** 会话类卡片**不写**「引用回复本卡 → 发给 X」这类路由提示,已切换会话卡**不写**唤醒 / 排队说明,会话列表底部**不写**操作说明。路由规则只在 `/help` 里讲一次。仅非会话卡片(列表、帮助)底部保留一行「当前会话 X」。
- **图片与文件(用户 2026-11-12 要求,参照 ~/feishu-claude):** 只发附件不说话时,先回一张绿色「已收到附件」卡(每个附件一行:🖼 / 📎 + 名称 + 灰字大小,下面一句「说说要拿它做什么,我会带上它。」),附件挂起 30 分钟,由下一句话带走、只带一次;富文本里图文都有时不挂起,直接作为一条消息发出。图片走与网页粘贴同一条内联图片通道;文件落在 `~/.xuanji/lark-inbox/<日期>/<消息 id>/`(不进任何项目目录),以「附件(飞书发来,已保存在本机,可直接读取)」路径清单附在消息末尾。语音、视频、表情一句话说明不支持。
- **重启后的旧卡片(用户 2026-11-12 反馈):** 按钮回调值自带执行所需信息(会话 id、要发的话、要派发的任务),「卡片 → 会话」映射与当前会话落库;后端重启后「续接」、会话选择、项目选择、重试、引用回复旧卡片都照常可用。只有随进程一起结束的请求(审批、提问、中断、完整回复)点了才原地变灰「已失效 · 璇玑重启过,这个请求已随之结束」。
- **快捷菜单:** 常用命令放在飞书「机器人自定义菜单」里(输入框上方,点一下即可,用户 2026-11-11 要求):`会话`(ls)、`全部会话`(ls_all)、`派发`(new)、`中断`(stop)、`帮助`(help),动作类型为「推送事件」,event_key 即括号里的值。菜单点击不在聊天里留用户消息,直接回卡片。菜单在开放平台配置,不在代码里。
- **路由:** 引用回复某张卡 → 发给那张卡的会话并设为当前;直接发消息 → 当前会话(30 分钟内有交互);超过 30 分钟 → 先弹「发给哪个会话?」选择卡。收到消息后给原消息打「已收到」回执。
- **推送时机:** Mac 锁屏时才推,解锁后不推;从飞书发起的会话不看锁屏,始终推送。范围与事件不另设,与 macOS 横幅共用「通知」分区那两组开关。
- **设置 › 飞书(全部「账户」):** 分组「连接」(机器人连接状态 · 启用飞书中控 · 白名单只读)、「推送」(推送时机 `锁屏时 / 关闭` · 推送范围与事件 → 跳「通知」· 发送测试卡片)。连接状态是本分区唯一新增的家具(原型类名 `.xp-conn`,实现时用 `lark-` 前缀,防撞 Tailwind 生成类),形态为圆点 + 文案:已连接玉色、连接中琥珀脉冲(`prefers-reduced-motion` 下不脉冲)、未配置 / 已停用 faint、连接失败红色 + 「重试」;未配置与失败时,说明行直接写出原因与修复命令(例如「该应用已有另一个长连接在接收消息」)。推送时机下方的说明实时写出「Mac 当前未锁屏 · 网页派发的会话暂不推送」,让用户不必猜开关此刻是否生效。停用后其余行一律 `is-off`。

### 定时任务飞书通知(Signature Component · `.lb-*` 通知机器人 + 任务「飞书通知」下拉 + agent 发出的提醒卡)
获批原型:`wiki/design/prototype-lark-bots.html`(2026-12-07)。

- **定位:** 不做系统级状态推送。凡是给用户发消息,都由定时任务派出的会话里的 agent 经「所选机器人」私聊用户;发不发、何时发、写什么由任务描述决定。璇玑只提供发送通道,不替 agent 判断。
- **设置 › 飞书 ›「通知机器人」组(全部「账户」):** 组首一行 `.lb-intro`(muted,≤68ch)讲清上面的定位。每个机器人一行 `.stg-row.lb-bot`:`.lb-ava`(32px 圆形头像)+ 名称 + `.lb-appid`(mono faint)+ 默认机器人带 `.lb-def` 小标;第二行 `.lb-st` 状态点(已就绪 = 玉点 · 未绑定 = 琥珀点 · 绑定中 = 琥珀脉冲,`prefers-reduced-motion` 下不脉冲)+ 「你本人 ou_xxxx…xxxx」+ 身份来源(「飞书中控 /bind 绑定」/「取自 lark-cli 登录身份」)。动作按钮:设为默认(btn-quiet)· 测试发送 · 绑定 · 移除(btn-quiet);「璇玑」与飞书中控同一应用,**不可移除**,也就没有移除按钮。测试发送失败在行内留一行红字 `.lb-fail`,不只靠 toast。
- **头像:** 来自该机器人自己的 `bot/v3/info.avatar_url`;加载失败时退回**名字首字**的圆形占位(surface-2 底 + muted 字),而不是破图。尺寸四档:lg 40(添加验证结果)· 默认 32(设置行)· sm 18(下拉)· xs 15(任务详情 meta 行内)。「不通过飞书通知」用同尺寸虚线空圈 `.lb-ava.none` 占位,保持左列对齐。
- **添加机器人:** 行尾「添加机器人」原地展开 `.lb-add` 内联表单(surface-2 底 + line-soft 边,**不另开第二层模态**):app_id(mono)+ app_secret(password)两列 → 「验证」→ 琥珀脉冲「验证中…」→ 成功态 `.lb-found` 先展示飞书返回的头像 + 名称 + app_id +「✓ 凭证有效 · 机器人能力已开启」,用户确认是这个机器人再点「添加」。表单底部 `.lb-note` 说明为何要 app_secret(只有 app_id 拿不到名称头像、也发不了消息)以及密钥交给 lark-cli 配置档保管、璇玑不存。失败态 `.lb-err`(红字 + 红色低透明底):密钥错误 / 应用未开启机器人能力 / 已添加过,各写修复路径。
- **绑定接收人:** open_id 按应用区分,每个机器人都要单独知道「你是谁」。沿用飞书中控的绑定码交互与文案:6 位码、10 分钟有效、「在飞书里给「X」单聊发 /bind 123456」;能从 lark-cli 配置档读到用户登录身份的机器人直接就绪,不需要绑。
- **任务弹窗「飞书通知」字段:** 自绘下拉(`.dd.down` + `.lb-dd`),每项 = sm 头像 + 名称;**每个机器人只出现一次**,默认机器人名称后带 faint「默认」小标(`.lb-sub`),不另设「跟随默认」项(用户 2026-12-07 明确:两个「璇玑」看着重复)。分隔线后是「不通过飞书通知」,末尾 `.lb-dd-foot`「管理通知机器人…」跳设置 › 飞书。未绑定的机器人置灰不可选(`aria-disabled` + 提示去绑定)。字段在弹窗最底部,下拉**向上展开**防被模态滚动区裁切。新建时预选当前默认机器人;之后改默认不影响已有任务。字段下 hint 随选择变化(「会话需要通知你时,经「X」私聊你;发不发、何时发由任务描述决定」/ 选「不通过」时说明任务里写了提醒也发不出去)。
- **任务详情 `.cron-meta`:** 增加一项「通知 [xs 头像] 璇玑」/「通知 不通过飞书」。**不标「默认」**(用户 2026-12-07 明确)。所选机器人已被移除时,详情与弹窗都给 `.notice-amber`「所选机器人「X」已移除,将改用默认(Y)」。
- **定时页去掉「璇玑调度」标题行与 `.sys-note` 说明行**(用户 2026-12-07 要求),列表直接从面板顶部开始。
- **agent 发出的提醒卡(飞书侧,遵循飞书中控「两套视觉词汇不混用」):** 飞书卡片 2.0,header **只有标题(= 任务名)+ 模板色**,模板色即级别,由 agent 三选一:普通 `blue` / 注意 `orange` / 出错 `red`;body **只有 agent 写的 Markdown 正文**。无副标题、无项目 `text_tag`、无底部 note、无按钮(用户 2026-12-07 定稿,已用璇玑机器人真实发送样例确认)。agent 经璇玑提供的统一发送入口只传「级别 + 正文」,卡片由璇玑组装,保证每次长得一样。

### 技能页插件分组(Signature Component · `.psk-*`)
获批原型:`wiki/design/prototype-plugin-skills.html`(2026-11-27)。

- **定位:** 插件是 Claude Code 的启停单位(`claude plugin enable/disable`,改 `settings.json` 的 `enabledPlugins`),插件内单个技能不能独立开关,所以技能页按插件折叠成组,开关只出现在组行上。用户技能的行、列、开关与原样一致,一个像素不动。
- **组行:** 与用户技能同一张表、同一套排序(默认「启用在前 + 名称」,「触发」排序时组按合计次数参与、组内也按次数重排)。名称列前一枚 18px 折叠箭头(`.psk-caret`,展开时旋转 90°,160ms `--ease`,reduced-motion 下无过渡)+ 插件名 mono;描述列先写「**N** 个技能 · @市场」(`.psk-gmeta`,数字 ink 600 tabular)再接插件描述;触发列是组内合计;版本列 nowrap + 省略号(`1.0.2-zh` 不折行);可调用列「—」;来源 `plugin` 标签;启用列是**真开关**。点组行 = 展开 / 收起,不开抽屉。
- **组内技能行(`tr.psk-child`):** 底色降一档 `surface-2`,名称缩进 18px,**只显示短名**(`claim-chart`)——200px 名称列放不下全名,命名空间由上方组行提供;全名 `插件:技能` 放在 title 悬停与抽屉标题。描述字号 0.78125rem。启用列不放开关,写 faint 小字「随插件」。层级只靠缩进 + 底色,**不用左侧竖条**。
- **停用插件:** 整组(组行除开关外各列 + 子行)opacity 0.5,插件名后琥珀色「已停用」小字(`.psk-off-tag`);开关保持全亮可点。组内技能计入「已禁用」,顶部「N 个已启用」随之变化。
- **筛选:** 原有 全部 / 已启用 / 已禁用 / 插件 四档不变;选「插件」时下方多一排二级 `filter-tabs`(`.psk-subbar`:「插件」muted 标签 + 全部 N / 各插件名 + faint 技能数),选中单个插件自动展开该组。搜索只命中组内技能时,该组自动展开且只露命中项。
- **启停确认:** 复用居中 `confirmBox`。文案写清:将执行 `claude plugin disable|enable <id>`、改写 `settings.json` 的 `enabledPlugins`、影响 N 个技能、新会话起生效(运行中会话不受影响)、可逆。确认后 toast「已停用 / 已启用 <插件名>」。
- **说明条:** `.notice` 文案保持原样,不为插件追加说明(插件的启停语义由确认框交代)。
- **移动端(≤430px):** 组也是一张 `.mcard`(折叠箭头 + 插件名 + v版本 + 「插件」标签 + 开关),展开后组内技能列成分隔行(`.psk-mitem`,上边线 line-soft,卡内不再嵌卡);二级筛选单行横向滚动不换行。
- **抽屉:** 插件技能的标题用全名;meta 行 `plugin` 标签 + 插件 id + 插件版本 + 「随插件启用 / 插件已停用」。

### 经验页(Signature Component · `.xjm-*` 项目筛选条 + 列表 / 正文双栏)
获批原型:`wiki/design/prototype-memories-layout.html` 方案 B「阅读窗格」(2026-11-27)。

- **定位:** 经验页的核心动作是「搜到然后读」。旧版是按项目纵向堆叠的单行列表 + 抽屉,找项目只能滚、每读一条要开关一次抽屉。新版把项目变成筛选维度、把正文变成常驻一栏:搜完按 ↓ 就能连着读。
- **整页骨架(`.xjm-view`):** flex 列,高度 = 视口减去状态栏与主区内边距(`100dvh - 122px`),列表与正文各自滚动,文档本身不滚——搜索框与筛选条始终在视线内。
- **工具栏:** 沿用 `mem-toolbar`。搜索框(`.xjm-search`,`flex: 1 1 12rem`、上限 20rem,变窄时先缩它而不是换行)右端内嵌快捷键提示(`.xjm-kbd`,跟随设置里的「页内查找」键位,默认 ⌘F;聚焦或有内容后隐去);类型 `filter-tabs` 原样;最右 `.xjm-count` 写当前条数,搜索且限定了项目时附玉色「另有 N 条在其它项目」。
- **项目筛选条:** 直接用会话页的 `.proj-filter` / `.pf-chip`(色点 + 项目名 mono + 条数,选中整枚染项目分类色),同一项目在两页同色。按条数降序,直出前 5 个,其余收进「其余 N 个 ▾」下拉(`.xjm-menu`,不透明 surface 底,带色点);选中的是下拉里的项目时把它临时提到前排。再点一次已选中的胶囊 = 回到全部(开关语义)。搜索时条数实时变成命中数,0 命中的胶囊 `opacity .45`。
- **列表(`.xjm-blist`,左栏 38%、最小 20rem):** 两行一条(`.xjm-brow`)——首行类型标签 + 名称 mono(单行省略),次行描述 0.78125rem muted、最多两行。「全部」时按项目分组,组头(`.xjm-bgroup`)吸顶,放项目芯片 `.proj-chip` + faint 条数。选中行:`hover` 底色 + 1px 玉色内描边,**不用侧边色条**。命中处 `mark.xjm-hit`(琥珀 30% 底、ink 字);命中只在正文里时,次行换成「正文 …片段…」,让人看得出为什么搜到它。
- **正文栏(`.xjm-pane`):** 头部名称 mono 1rem + 右上动作(「编辑 E」「删除」danger);meta 行依次是类型标签、项目芯片、共享标记(`.xjm-shared`,紫 tint「共享 · N 个项目」)、短路径、右端位置「3 / 56」。正文先是描述作导语(`.xjm-lede`,muted,下方一道 line-soft),再是 markdown(`.md.xjm-md`,68ch)。`[[名字]]` 渲染成可点的 `.wikilink`,点了跳到那条经验;搜索命中在正文里同样高亮并滚到第一处。
- **正文的两处 markdown 特例(只在经验页):** ① 段内单换行——下一行以 `**` 开头(「**Why:** / **How to apply:**」这类标签行)保留为换行,其余手工折行接回一行且中文之间不补空格;② 紧贴中文标点的 `**加粗**` CommonMark 不认,渲染后按成对的 `**` 补成 strong。代码块内两者都不做。
- **编辑态:** 正文栏原地切换,不开抽屉。字段自上而下:共享经验提示(`notice-amber`,写明会波及哪些项目)→ 类型(`filter-tabs` 四选一)与名称(只读 mono,下方 faint 小字说明「名称就是文件名,另有 N 条经验引用它,不开放修改」)→ **索引摘要**(MEMORY.md 里那一行;会话启动时注入上下文的是它)→ 描述(frontmatter 的 description)→ 正文(`.pl-body` mono,占满剩余高度)。字段词汇沿用提示词抽屉的 `.pl-field` / `.pl-row`。底栏左侧状态字(尚未修改 / 有未保存的修改 / 正文不能为空),右侧「取消(Esc)」「保存(⌘Enter)」,未改动时保存禁用。
- **未保存拦截:** 编辑中凡会换掉正文栏内容的动作(选别的条、切项目 / 类型、进回收站、点关联链接)先过一道 `confirmBox`「放弃未保存的修改?」;没改动直接放行。编辑中搜索只刷新左侧列表,草稿保留。
- **保存冲突:** 文件在编辑期间被别处改过时不覆盖,底栏上方出 `notice-amber`,两个内联动作:「放弃我的修改,载入最新」「用我的版本覆盖」。
- **删除确认:** 居中 `confirm-box`,标题「删除这条经验?」+ mono 名称;正文写明文件移入 `~/.xuanji/trash/memory/`、索引行一并移除、可在回收站恢复;仍有经验引用它时列出前 6 个名字(`.xjm-refs`);共享经验多两个单选(`.xjm-opt`):默认「只从本项目卸载」,另一项「连同共享库里的真身一起删除」。确认键是 danger 而非 primary。删除后 toast 带「撤销」动作(`.toast-act`,玉色,停留 6s)。
- **回收站:** 有删除记录后 `view-head` 右端出现 quiet 按钮「回收站 N」;进入后筛选条换成一条 `.notice`(说明文件位置、不会被会话加载、不自动清理),列表是已删除的经验,正文栏动作只有「恢复」;清空后自动回到经验列表。
- **键盘:** 页内查找键聚焦搜索框;↑↓ 选条(搜索框里也生效);`E` 编辑(搜索框里不触发,那是在打字);⌘Enter 保存;Esc 依次收下拉 / 清搜索 / 失焦,编辑中是取消。删除没有快捷键。
- **窄屏(≤900px):** 放不下双栏——列表独占一栏并回到整页滚动、组头不吸顶,点一条在右侧抽屉里看正文,编辑与动作按钮也在抽屉里(动作放 `drawer-foot`)。

### 委派(Signature Component · `.xj-dg` 委派卡 + 草稿抽屉 + `@` 联想 + 设置 › 委派)
以 Claude 为主力,用户在消息里点名(`@gemini`)时,Claude 把只读的活交给外部 agent,拿回结果自己核实。界面要回答三个问题:**交给了谁做什么、现在到哪了、交回了什么**。规则见 `.planning/xuanji/product-plan.md` §4.7,获批原型:`wiki/design/prototype-delegate.html`。新增类名一律 `xj-dg-` 前缀。

**紫 = 外部 agent**。`--violet` 在本产品表「模型身份 / 编排」,委派是它最直接的延伸:卡片上的对象名(`Gemini`)、气泡里的点名(`.xj-dg-at`,14% 紫 tint 底 + 紫字,mono)、`@` 面板的「只读」小标、输入框底栏的授权提示,都用同一色。不新增 token。

**委派卡(`.xj-dg`)**。与工具卡同宽(68ch)同圆角同底色——它是对话流里的一次调用,不是另一个对话。区别在头部是**两行**:
- 第一行:对象名(mono 紫)+ 场景标签(`.tag`,英文小写 `review` / `plan` / `doc` / `ask`)+ 状态胶囊(`.pill`,英文小写)+ 用时(mono faint,靠右)+ `▾`。
- 第二行(mono 0.71875rem,单行省略):进行中显示「它此刻在读什么 · 第 N 次工具调用」,完成显示「交回了多大 / 成稿叫什么 · 多少次工具调用」,失败显示原因并整行转红。
- 状态:`running`(pill-run,圆点脉冲)/ `done`(pill-done)/ `failed`(pill-err)/ `aborted`、`refused`(pill-idle)。状态来自后端的委派记录,不经 Claude 转述。`refused`(没点名被拒)没有可展开的内容,对象名退为 muted。
- 展开后是**三页而不是上下堆叠**(`.filter-tabs` 切换):「简报」= 你的原话(`.xj-dg-quote`,surface-2 底,逐字)+ Claude 写的简报(mono pre-wrap);「过程」= 时间 / 工具 / 参数三列的等宽列表,被忽略规则挡住的行参数转琥珀并注明原因,进行中最后一行带玉色省略号;「答复」限高 300px + 56px 渐隐 +「展开全文」,与思考卡同一套。默认停在最相关的一页:进行中与中断停「过程」,完成停「答复」,失败停「失败原因」。
- 底栏:写文档场景给主按钮「看草稿」;其余给「复制答复」;右侧是产物路径(mono,省略)与委派编号,续接时注明「续接 d-xxxx 第 N 轮」。
- 卡片内**不嵌卡片**:各页是平铺的段落与列表,只有「你的原话」用一块 tint 底区分来源。

**草稿抽屉**。复用 `.drawer`。顶部一行:稿次切换(`.filter-tabs`:第一稿 / 第二稿 · 返工)+「与第一稿相比改了 N 行」(mono 琥珀)+「标出改动」开关(只在返工稿显示)。正文按 `.md` 渲染,被改动的块用 `.xj-dg-chg`(11% 琥珀 tint,非边线)标出。底栏是路径 + 复制路径 / 复制全文。抽屉里**没有「放进项目」按钮**——转正要经 Claude(它用复制命令,不重写内容),正文下方一行说明怎么说。

**`@` 联想**。输入 `@` 弹出的面板复用 `.xj-slash`(组标题 `.pl-grp`、行 `.xj-slash-item`),只列已启用的 agent,行内「只读」小标(`.xj-dg-ro`)与提示词行的「插入」小标同形;末行通往设置。没有启用任何 agent 时面板只剩一行「去启用…」。输入框本身不做结构化标记(叠层方案在输入法预编辑期出过问题),改由底栏提示承担「发出前的确认」:消息里有有效点名时,`.c-bar .hint` 换成「`@gemini` 这一轮 Claude 可以把活交给 Gemini(只读,最多 N 次)」。发出后气泡里的点名才高亮。

**设置 › 委派**。沿用 `.stg-*` 行式骨架,三组:「已接入」(CLI 状态指示 `.xj-dg-conn`、允许点名开关、默认模型下拉、连通与只读测试)、「通用」(每轮最多委派 1/2/3/5、单次超时 5/15/30 分钟、产物目录)、「尚未接入」。测试是三步清单(`.xj-dg-test`:认证 / 读取 / 越权探针),逐步点亮:等待 `·` faint、进行 `●` 玉色闪烁、通过 `✓` 绿、失败 `✕` 红并整行转红。越权探针没拦住时自动停用该 agent,状态指示转红「只读失效 · 已停用」;**测试按钮在停用状态下仍可点**,否则修好后没有入口重新验证。停用时只有「默认模型」行降到 45% 透明度。

**不做的事**:不显示金额(对方 CLI 不报用量,只显示用时与工具调用次数);不给委派单开会话卡(它只读、一次性,撑不起看板上的一张卡);卡片上的场景与状态不用中文(与工具卡的函数名同属「机器词汇」,英文小写在等宽小字下更紧凑,2026-12-11 原型评审定)。

### Weekly 用量曲线(Signature Component · 仪表盘 `.wk-*`)
仪表盘「用量区」左卡的上半部分(布局见下节),回答一个问题:**这周的额度按什么节奏在烧,超没超匀速**。获批原型:`wiki/design/prototype-weekly-usage.html`。栏宽由容器决定,曲线随 ResizeObserver 按实际宽度重绘(不缩放 SVG);窄栏下标题行的读数允许折成第二行。

- **数据与口径:** claude.ai 官方 weekly 利用率(SDK usage 控制请求的 `utilization_precise`,0.1% 精度),每小时至少一个样本(整点探针 + 派发会话回合边界顺带)。时间轴恒为 UTC+8,与浏览器时区无关;周窗口每周二 19:00 重置。
- **双轴单图:** 左轴累计 0–100% 固定刻度;右轴每小时增量 %/h,上限取「最大增量 × 2」使柱子只占下半区,不与曲线争位。柱在最底层,曲线在上。
- **线:** All models `{colors.jade}` 2px、模型级周窗口(如 Fable)`{colors.violet}` 1.5px——紫延续「模型身份」语义,与会话状态条 Weekly 芯片同源;All models 下有 jade 7% 面积。曲线用单调三次插值(同 `d3.curveMonotoneX`),同一窗口只增不减,禁止会过冲的 cardinal / catmull-rom。
- **断与连:** 只在周窗口重置处断线(竖虚线 `{colors.muted}` + 「重置 12/15 19:00」);无采样时段直接相连不留空,其增量按小时均摊,柱子降到 18% 透明度表示「估算」,当前不满一小时的段同理折算成小时速率。
- **对照:** 匀速目标 = 每个窗口从 0 直线到 100% 的 `{colors.muted}` 5/4 虚线;匀速每小时 0.60%/h 为右轴上的 jade-dim 点线;75% 官方警戒线(`meter.warning`)琥珀虚线。增量 ≥ 2× 匀速的柱标琥珀——琥珀在此是阈值语义而非系列色。标题行写「匀速 x% · 超前/落后 y」,超前琥珀、落后绿。图下一行图例解释全部非数据记号。
- **悬停提示(`.wk-tip`,320px):** 时刻(带 UTC+8)、两条线读数、匀速目标、较匀速、本小时增量,下接「主要消耗 · 区间 · N 个会话」:项目芯片 + 会话名(截断)+ 来源(web / 终端 / 定时)+ 成本占比,最多 4 行,余者并为「其余 N 个」;底部 faint 小字注明「会话占比按本机 jsonl 牌价成本估算」。移动端以点按替代悬停。
- **状态:** 数据积累中(曲线只占右端,上方中性提示条写明何时满 7 天)、探针失败(琥珀提示条 + 读数注「截至 HH:MM」,不补点)、加载中(只画坐标,副标题「加载中…」)。

### 仪表盘用量区(Signature Component · `.usage-row` 时间|归属双卡 + `.cmp` 开发 vs 自动化)
「今日统计条」之下的一行两卡,按**维度**而非按组件分组:左卡回答「什么时候烧」,右卡回答「谁在烧」。获批原型:`wiki/design/prototype-usage-automation.html`(布局方案 A,2026-12-17)。

- **栅格:** `minmax(0,3fr) minmax(0,2fr)`,gap 16px,两卡 `align-items: stretch` 等高;窄屏(单栏断点)下按左卡→右卡顺序堆叠。「最近活动」从原 `.dash-grid` 左栏移到用量区之下,独占通栏,内容与样式不动。
- **左卡(时间):** Weekly 用量曲线(上节)在上,其下以 `.usage-divide` 细线接「7 日活动」热力图——两者都是按天的 7 日时间维度,同卡上下对照。热力图样式不变,只是从 Token 卡搬入。
- **右卡(归属):** Token 用量 = 标题栏(今天/近一周、成本/Token 两组分段)+ 对比条 + 项目条形图 + 模型图例;不再含热力图。副标题口径说明必须保留——左卡是 claude.ai 官方额度口径,右卡是本机 jsonl 牌价成本,两者数字本就对不上,并排后更需要写明。
- **对比条「开发 vs 自动化」:** 标题行 `开发 $X vs 自动化 $Y · 开发占 N%`。自动化 = 一切脚本 / 机器人 / 定时链路跑的会话,按类分段,不进项目明细(进了会碾压真实项目的分辨率)。五类共用中性 oklch(…, 110) 灰系,**不占状态色与模型色**,以纹理与明度区分:
  - 扫描归因 `scan`:-45° 斜纹 0.34 / 0.28
  - 业务事件 `biz-events`:纯色 0.42
  - 黑产挖掘 `xiezhi`:+45° 反向斜纹 0.50 / 0.42
  - 飞书机器人 `lark-bot`:纯色 0.60
  - 策略文档 `strategy-doc`:90° 竖纹 0.56 / 0.47
  图例 `.cmp-legend` 每项直接带数值,`title` 写来源说明;金额为 0 的类也显示图例;图例超宽时自然换行。新增类别时沿用「灰系 + 纹理/明度」,不得引入彩色。

### 模型角标与 `/update` 进度卡(Signature Component · `.xj-mbadge` + `.xj-upd`)

原型 `wiki/design/prototype-update-models.html`(2026-12-22 获批,排序方案 A)。

**模型角标 `.xj-mbadge`** 贴在 `/model` 弹窗行短名的右上角(`align-self: flex-start` + 负边距上提,不进 `.rp-name` 以免被它的 `overflow: hidden` 裁掉)。两档:`new` = `{colors.blue}` 字 + `--tint-blue` 底(状态色词汇里的「信息」,不用玉色——玉色是「运行 / 当前选中」);`latest` = `{colors.muted}` 字 + 1px `--line` 内描边,退成背景信息。mono 9px / 600,圆角 4px。生命周期:目录刷新后新出现的真实 id 标 new → 用户选用一次转 latest → 下一批新模型出现时整表替换。`default` 行永不挂(它只是「CLI 当前默认」的指针)。

**列表顺序沿用 CLI 原序**:换代后上一代钉死行紧跟在别名行下面(Opus 5.6 下面是 Opus 5.5),照常显示;更老的钉死行仍只在搜索时出现。不自行按版本号或「新模型置顶」重排。

**`/update` 进度卡 `.xj-upd`** 落在派发聊天流里(与 `.resume-note` 同为本地系统消息,但多行分步):`--surface` 底 + `--line-soft` 全描边 + `--r-m`,最大宽 640px。头部 = 标题(升级 Claude Code / 升级完成 / 已是最新 / 升级未完成)+ faint 副标「/update · 用时」+ 右侧 `.msg-ts`。四行步骤用三列网格(图标 16px / 标签 96px / 值):`✓` 玉、`◌` 玉且旋转(reduced-motion 下静止)、`·` faint(等待 / 跳过)、`✕` 红 + 下方红色 mono 失败原因。版本号 mono tabular-nums,`→` faint。底栏以 `--line-soft` 分隔:需用户动手的(重启后端 / 保留的 worktree)用琥珀字 + `code` 块 + 右侧复制按钮;纯告知用 muted 字。卡片只存任务 id、自己轮询,结束即停。

## 6. Do's and Don'ts

### Do:
- **Do** 用四层色调阶梯(bg 0.145 → surface-2 0.165 → surface 0.185 → hover 0.215)表达一切静态深度;影子只给悬浮层。
- **Do** 给每一个跳动的数字开 `tabular-nums`,给每一处机器输出(路径/id/命令/数字)用等宽字。
- **Do** 状态永远「色 + 文字标签」并行;图表永远配图例与悬停精确值。
- **Do** 新增项目分类色时沿用 oklch(0.78 0.12 H) 锁明度公式,从八色环顺序取色。
- **Do** 所有过渡 150–250ms、`cubic-bezier(0.22, 1, 0.36, 1)` 缓出,且只在状态变化时发生;提供 `prefers-reduced-motion` 瞬时降级。
- **Do** 可变长度文案(标题/摘要/命令)一律限行截断,全文放下钻层或悬停提示。
- **Do** 壁纸作为可选个性化层:默认关闭,开启后默认参数为不透明度 40% / 壁纸模糊 0 / 玻璃表面 30% / 磨砂 0;所有 `--wall-*` 参数用户可调、存 localStorage,永不写 `~/.claude`;预设一律暗色,新增预设须沿用暗色低饱和以守夜间底线。
- **Do** 任何用户偏好都经统一的设置对话框暴露,并显式标注存储范围(「本机」localStorage / 「账户」后端 `meta` 表);新增偏好先归类再落地,禁止在功能页面里就地长出第二个设置入口。
- **Do** 移动端守四四触控规则:命中区 ≥44×44px、输入控件字号 ≥16px、`viewport-fit=cover` + `env(safe-area-inset-*)` 适配刘海与 Home 条;临时上下文一律 bottom sheet,持续任务空间一律页面。
- **Do** 渲染外部生成的 markdown 内容(总结卡正文、周报草稿、SKILL.md)一律走全站统一的 `Md` 组件——这些文本里的 `**粗体**` 与反引号是作者的真实表达,当纯文本贴出来就是满屏字面量星号。同理,抽屉 `.kv dd` 里的长 URL / 路径必须 `overflow-wrap: anywhere`,否则顶破右边界。
- **Do** 语义为「空」的占位文案(总结卡里写「无」的残留段)在渲染前过滤掉——一个写着「无」的琥珀警示块比不显示更糟,它把「不需要你」误报成「需要你」。
- **Do** 全局快捷键上线前按三层核对冲突:macOS 系统快捷键(symbolichotkeys)、常驻 App 的全局热键(Ghostty / Raycast 等)、宿主浏览器保留键;并在用户真实使用的壳(Pake = WebKit)里用真实按键验证,合成事件不算数。

### Don't:
- **Don't** 使用「SaaS 营销风」词汇:渐变文字、玻璃拟态、hero-metric 大数字卡、装饰性动效——这是工作台,不是落地页(PRODUCT.md 反例原文)。
- **Don't** 引入大面积亮白底:用户常年深色终端环境,白屏刺眼即失败(PRODUCT.md 反例原文)。
- **Don't** 堆「Grafana 式图表墙」:每个图表必须回答一个具体问题,否则删掉(PRODUCT.md 反例原文)。
- **Don't** 把状态色用作装饰或图表系列色;图表大面积填充只允许 chart-* 降饱和系列。
- **Don't** 使用 >1px 的彩色侧条(border-left 强调)、`background-clip: text` 渐变字,或把玻璃模糊当默认外观——全线禁止。玻璃拟态**仅**作为用户显式开启、默认关闭的壁纸玻璃档存在;`--wall-frost` 默认恒为 0,绝不把 backdrop 模糊塞进任何非壁纸场景当装饰。
- **Don't** 让任何贴流元素投影;看到 box-shadow 而不悬浮,即是缺陷。
- **Don't** 用原生 select 弹层/系统默认控件样式直接见人——组件词汇全站唯一,同一动作在两处长得不一样,其中一处就是错的。
- **Don't** 把蓝色用作「已完成」的状态色——蓝色现在专指纯信息(路径/计数/目录),完成态一律绿色(`{colors.green}`);两者语义不同,不得因为都"看着积极"就混用同一色相。
- **Don't** 为失败/需审批的定时任务新开一个会话去问 Claude「发生了什么」——真实转录已经在 session jsonl 里,只读回放抽屉是唯一入口。
- **Don't** 用降透明度的办法制造次要层级——`color-mix(… 75%, transparent)` 之类写法把 12px 耗时文字压到 3.22:1(实测),掉出 AA。次要感一律由字体族、字重、字号承担,颜色只在 token 阶梯(ink → muted → faint)里选,选到 faint 就是底线。
- **Don't** 给思考块上色、加边框、加底色或让它发光——思考不是数据,不参与争色;凡看到思考块比同屏工具卡更抢眼,即是缺陷。
- **Don't** 在移动端用 hover 承载任何功能或信息,也不要把桌面多列网格/横滚看板直接缩放到窄屏——移动端形态是重新组织(状态 tab、单列流、sheet),不是等比缩小;凡一屏只能看到「一列半」的布局即是缺陷。
- **Don't** 让终端表面沿用璇玑的玉色 token 或 surface 阶梯——终端的颜色属于用户的终端主题;反过来也不得把终端主题色(如 Catppuccin)带进终端之外的任何界面。
