/**
 * 通知机器人的纯逻辑(定时任务弹窗下拉 / 任务详情 meta / 设置行共用)。
 * 规范见 DESIGN.md「定时任务飞书通知」。
 */
import type { NotifyBot, NotifyBotsList } from '@/api/types';

export const NOTIFY_NONE = 'none';
export const CENTER_BOT_ID = 'xuanji';
/** 让「设置」对话框直接开到某个分区(Crons → 设置 › 飞书) */
export const OPEN_SETTINGS_EVENT = 'xuanji:open-settings';
/** 机器人列表 / 默认变了:让其它视图立即重拉,不等轮询 */
export const NOTIFY_BOTS_CHANGED = 'xuanji:notify-bots-changed';

/** open_id 只露头尾,够认出是不是自己即可 */
export const shortId = (id: string) => (id.length > 12 ? `${id.slice(0, 7)}…${id.slice(-4)}` : id);

export type NotifyResolved =
  | { kind: 'none' }
  | { kind: 'bot'; bot: NotifyBot }
  /** 所选机器人已移除:运行时改用当前默认 */
  | { kind: 'gone'; goneName: string; bot: NotifyBot | null };

/** 任务的 notifyBot → 展示用解析(与后端 NotifyBotService.resolve 同口径) */
export function resolveNotify(v: string | null | undefined, list: NotifyBotsList | null | undefined): NotifyResolved {
  if (!v || v === NOTIFY_NONE) return { kind: 'none' };
  const bots = list?.bots ?? [];
  const hit = bots.find((b) => b.id === v);
  if (hit) return { kind: 'bot', bot: hit };
  const def = bots.find((b) => b.id === list?.defaultId) ?? bots.find((b) => b.center) ?? null;
  return { kind: 'gone', goneName: list?.gone?.[v] ?? v, bot: def };
}

export interface NotifyOption {
  id: string;
  name: string;
  avatar: string | null;
  /** 名称后的 faint 小标:「默认」 */
  isDefault: boolean;
  /** 未绑定接收人:置灰不可选 */
  disabled: boolean;
}

/**
 * 下拉里的机器人选项:每个机器人只出现一次,默认那个带「默认」小标;
 * 不另设「跟随默认」项(用户 2026-12-07:两个「璇玑」看着重复)。
 */
export function notifyOptions(list: NotifyBotsList | null | undefined): NotifyOption[] {
  const seen = new Set<string>();
  const out: NotifyOption[] = [];
  for (const b of list?.bots ?? []) {
    if (seen.has(b.id)) continue;
    seen.add(b.id);
    out.push({ id: b.id, name: b.name, avatar: b.avatar, isDefault: b.id === list?.defaultId, disabled: !b.ready });
  }
  return out;
}

/** 新建任务的预选:当前默认机器人;它还没绑定接收人(选不了)时退回「不通过飞书通知」 */
export function initialNotify(list: NotifyBotsList | null | undefined): string {
  const def = list?.bots.find((b) => b.id === list.defaultId);
  return def?.ready ? def.id : NOTIFY_NONE;
}
