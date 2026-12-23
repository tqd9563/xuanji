/**
 * 外部 agent 的概况(装没装、启没启用、默认模型):输入框的 @ 联想、气泡高亮、设置 › 委派 共用一份。
 * 模块级单例 + 订阅,和账户偏好同一个套路——设置里改了启停,派发页的联想立刻跟上。
 */
import { useSyncExternalStore } from 'react';
import { api } from '@/api/client';
import type { DelegateOverview } from '@/api/types';

const EMPTY: DelegateOverview = { agents: [], pending: [], stats: null };
let overview: DelegateOverview = EMPTY;
let loaded = false;
const subs = new Set<() => void>();

export async function refreshDelegateOverview(): Promise<DelegateOverview> {
  try {
    overview = await api.delegateOverview();
    loaded = true;
    subs.forEach((f) => f());
  } catch {
    /* 后端不可达或旧后端没有这个接口:保持现状,联想面板就是空的 */
  }
  return overview;
}

export function useDelegateOverview(): DelegateOverview {
  if (!loaded) {
    loaded = true; // 只触发一次首拉;失败也不反复重试,等设置页或下次进入再刷新
    void refreshDelegateOverview();
  }
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => overview,
  );
}

/** 现在可以点名的 agent:装了且启用 */
export const mentionableIds = (o: DelegateOverview): string[] => o.agents.filter((a) => a.installed && a.enabled).map((a) => a.id);

/**
 * 气泡里要高亮的名字:所有已注册的 agent,不管现在是否启用——
 * 历史消息里的点名在当时是有效的,事后停用不该让旧气泡变样。概况还没拉到时先认 gemini。
 */
export const knownAgentIds = (): string[] => (overview.agents.length ? overview.agents.map((a) => a.id) : ['gemini']);
