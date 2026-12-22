### 变更

- **/update 自动配置新模型的压缩窗口**：发现新模型时,把 `~/.claude/settings.json` 里该模型的 `autoCompactWindow` 设为它的上下文上限,不再被服务端的较小默认值提前压缩(如 Opus 5.6 上限 1M、默认 400k)。已有配置不覆盖,写前备份到 `~/.xuanji/settings-backup/`,结果显示在进度卡「新模型」一行。
