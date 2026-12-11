
### 新增

- **委派外部 agent（后端）**：在派发会话里发一条带 `@gemini` 的消息，Claude 就可以把审方案、独立出方案、写文档这类只读的活交给本机的 Gemini CLI，等它做完后自己核实再向你汇报。没点名时 Claude 调不动；每轮最多 2 次。本期没有专门的界面，委派显示为一张工具卡（名字 `mcp__xuanji__delegate`，与 Task 同为紫色），卡片里只能看到答复的前一部分，完整原文按卡片里给出的路径打开。
- **委派产物落盘**：Gemini 的答复原文和文档草稿存在 `~/.xuanji/delegations/` 下，按委派编号分目录；文档返工稿另存一份，不覆盖前一稿。草稿不会自动进项目，要放到正式位置时告诉 Claude 即可。
- **委派相关环境变量**：`XUANJI_DELEGATE=off` 整体关闭；`XUANJI_DELEGATE_TIMEOUT_MIN` 调整单次超时（默认 15 分钟）；`XUANJI_GEMINI_CLI` 指定 gemini 可执行文件；`XUANJI_DELEGATIONS_DIR` 更换产物目录。
