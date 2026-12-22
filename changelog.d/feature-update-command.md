### 新增

- **`/update` 一键升级 Claude Code**：派发页输入 `/update`,依次升级终端里的 `claude` CLI 和 Agent SDK(派发会话实际用的那份)。SDK 升级自动走 worktree → tsc + vitest → 提 PR → squash 合入 dev → 清理 worktree → 主工作区快进;聊天流里有一张分步进度卡,完成后给出 `./restart.sh`(后端不会自动重启)。质量门不过不提 PR,并保留 worktree 供排查。
- **`/model` 新模型角标**：重启后端后模型目录里新出现的模型挂蓝色 `new`,选用过一次转为灰色 `latest`,下一批新模型出现时让位。

### 变更

- **`/model` 列表露出上一代模型**：家族换代后,紧跟在别名行下的上一代(如 Opus 5.6 下面的 Opus 5.5、Sonnet 5.6 下面的 Sonnet 5.5)直接显示在列表里,不必再搜索;更老的版本仍只在搜索时出现。派发页模型下拉与设置页默认模型同步生效。
