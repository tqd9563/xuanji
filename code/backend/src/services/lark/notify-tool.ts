/**
 * 定时任务会话里的 notify_user 工具:璇玑注入的进程内 MCP 工具(Agent SDK createSdkMcpServer)。
 * agent 只传「级别 + 正文」,卡片由璇玑组装并经任务所选机器人私聊用户——
 * 发不发、何时发、写什么由任务 prompt 决定,璇玑只提供通道。
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { DispatchOpts } from '../dispatch.js';
import type { ReminderLevel } from './cards.js';
import type { NotifyBotService } from './notify-bots.js';

/** 不能叫 xuanji:那是委派工具的服务名,同名会互相覆盖 */
export const NOTIFY_SERVER = 'xuanji-notify';
export const NOTIFY_TOOL = 'notify_user';
/** SDK 给 MCP 工具起的全名:mcp__<server>__<tool> */
export const NOTIFY_TOOL_FQN = `mcp__${NOTIFY_SERVER}__${NOTIFY_TOOL}`;

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
type Sender = (level: ReminderLevel, markdown: string) => Promise<{ ok: boolean; error?: string; data?: { message_id?: string } }>;

/** 工具处理函数(与 SDK 解耦,便于单测):把发送结果翻成给 agent 看的一句话 */
export function notifyHandler(botName: string, send: Sender) {
  return async (args: { level: ReminderLevel; markdown: string }): Promise<ToolResult> => {
    const markdown = (args.markdown ?? '').trim();
    if (!markdown) return { content: [{ type: 'text', text: '发送失败:正文不能为空' }], isError: true };
    try {
      const r = await send(args.level, markdown);
      if (r.ok) return { content: [{ type: 'text', text: `已经飞书机器人「${botName}」发给用户(message_id ${r.data?.message_id ?? '未知'})` }] };
      return { content: [{ type: 'text', text: `发送失败:${r.error ?? '未知错误'}` }], isError: true };
    } catch (e) {
      return { content: [{ type: 'text', text: `发送失败:${e instanceof Error ? e.message : String(e)}` }], isError: true };
    }
  };
}

/**
 * 定时任务触发时给派发会话追加的选项。
 * - 解析出机器人:注入 notify_user(免审批)+ 一段系统提示说明;所选机器人已移除则已回落默认。
 * - 'none':不注入工具,只追加一句「本任务未配置飞书通知」。
 * 发送目标在每次调用时现解析:任务跑到一半机器人被移除 / 改绑,也按最新状态走。
 */
export function notifyDispatchOpts(
  bots: NotifyBotService,
  job: { name: string; notifyBot: string },
): Pick<DispatchOpts, 'mcpServers' | 'allowedTools' | 'appendSystemPrompt'> {
  const r = bots.resolve(job.notifyBot);
  if (r.kind === 'none') {
    return { appendSystemPrompt: '本任务未配置飞书通知,无法给用户发消息;任务描述里要求提醒 / 通知用户时,在回复中说明这一点即可,不要用 lark-cli 或其它方式自行发送。' };
  }
  const botName = r.target.name;
  const send: Sender = (level, markdown) => {
    const cur = bots.resolve(job.notifyBot);
    if (cur.kind === 'none') return Promise.resolve({ ok: false, error: '本任务未配置飞书通知' });
    return bots.send(cur.target, job.name, level, markdown);
  };
  return {
    mcpServers: () => ({
      [NOTIFY_SERVER]: createSdkMcpServer({
        name: NOTIFY_SERVER,
        alwaysLoad: true,
        tools: [
          tool(
            NOTIFY_TOOL,
            `经飞书机器人「${botName}」私聊用户,发一张提醒卡(标题固定为本任务名称)。只在任务描述要求提醒 / 通知用户、且条件满足时调用。`,
            {
              level: z.enum(['info', 'warn', 'error']).describe('级别:info 普通(蓝)/ warn 需要注意(橙)/ error 出错(红)'),
              markdown: z.string().describe('正文,飞书 Markdown;直接写要告诉用户的内容,不必重复任务名'),
            },
            notifyHandler(botName, send),
          ),
        ],
      }),
    }),
    allowedTools: [NOTIFY_TOOL_FQN],
    appendSystemPrompt: `需要给用户发消息 / 提醒时调用 ${NOTIFY_TOOL} 工具(${NOTIFY_TOOL_FQN}),它经飞书机器人「${botName}」私聊用户;不要用 lark-cli 或其它方式自行发送。`,
  };
}
