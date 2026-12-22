import { describe, expect, it, vi } from 'vitest';
import { peekPollCache, refreshPoll, sharedFetch, subscribePoll } from './hooks';

/**
 * /rename 落库后看板卡片要立刻换名,不能等 5s 轮询刻度(2026-09-15 用户反馈改名后卡 1–2s)。
 * refreshPoll 是这条通路的唯一入口:有挂载消费方就推 refresh;没有则自己拉一次填缓存。
 */
describe('refreshPoll 让已知变更绕过轮询刻度', () => {
  it('有消费方时逐个触发 refresh,不自己拉数据', () => {
    const fetcher = vi.fn(async () => ({ v: 1 }));
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribePoll(fetcher, a);
    const offB = subscribePoll(fetcher, b);
    refreshPoll(fetcher);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(fetcher).not.toHaveBeenCalled();
    offA();
    offB();
  });

  it('注销后不再被触发', () => {
    const fetcher = vi.fn(async () => ({ v: 1 }));
    const a = vi.fn();
    subscribePoll(fetcher, a)();
    refreshPoll(fetcher);
    expect(a).not.toHaveBeenCalled();
  });

  it('无消费方时自己拉一次并写进缓存,下次挂载直接拿到新数据', async () => {
    const fetcher = vi.fn(async () => ({ v: 42 }));
    refreshPoll(fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(peekPollCache(fetcher)).toEqual({ v: 42 }));
  });

  it('无消费方且拉取失败时不抛出', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('boom');
    });
    expect(() => refreshPoll(fetcher)).not.toThrow();
    await Promise.resolve();
    expect(peekPollCache(fetcher)).toBeUndefined();
  });
});

describe('/rename 成功后必须调用 refreshPoll(api.sessions)', () => {
  const FILES = import.meta.glob('../views/Dispatch.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const src = Object.values(FILES)[0] ?? '';
  it('renameSession 调用后紧跟 refreshPoll(api.sessions)', () => {
    const i = src.indexOf('await api.renameSession(');
    expect(i).toBeGreaterThan(-1);
    const after = src.slice(i, i + 400);
    expect(after).toContain('refreshPoll(api.sessions)');
  });
  // 重启后点开旧会话走续接入口,id 在 sessCtx 里,d.sessionId 要等发出第一条消息才有值;
  // 改名只写璇玑库、不需要活的 SDK 进程,只认 d.sessionId 会误报「会话尚未开始」
  it('改名用 panelSessionId,不只认 d.sessionId', () => {
    const block = src.slice(src.indexOf("/^\\/rename\\b/.test(text)"), src.indexOf('await api.renameSession('));
    expect(block.length).toBeGreaterThan(0);
    expect(block).toContain('panelSessionId');
    expect(src).not.toContain('api.renameSession(d.sessionId');
  });
  // 全新会话发第一条消息前没有 id:名字先暂存,拿到 id 后自动落库,不再拒绝
  it('没有会话 id 时暂存名字而不是拒绝', () => {
    const start = src.indexOf('if (!renameId) {');
    expect(start).toBeGreaterThan(-1);
    expect(src.slice(start, src.indexOf('await api.renameSession('))).toContain('setPendingName(newName)');
    expect(src).not.toContain('发送第一条消息后再改名');
  });
  it('拿到 id 后落库并刷新看板;离开会话时作废,不带进下一个会话', () => {
    const save = src.indexOf('.renameSession(sid, pendingName)');
    expect(save).toBeGreaterThan(-1);
    expect(src.slice(save, save + 120)).toContain('refreshPoll(api.sessions)');
    const leave = src.indexOf('const leaveSession = () => {');
    expect(src.slice(leave, src.indexOf('\n  };', leave))).toContain('setPendingName(null)');
  });
});

describe('sharedFetch 同 fetcher 并发合流', () => {
  it('同刻两次调用只真正请求一次,结果相同;完成后再次调用重新请求', async () => {
    let n = 0;
    const fetcher = () => new Promise<number>((r) => setTimeout(() => r(++n), 10));
    const [a, b] = await Promise.all([sharedFetch(fetcher), sharedFetch(fetcher)]);
    expect(a).toBe(1);
    expect(b).toBe(1);
    expect(await sharedFetch(fetcher)).toBe(2);
  });
});
