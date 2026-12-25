import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * DispatchSession × 思考深度(SDK effort)。会话级设定,可中途切换:
 * - 建会话时原样进 query() options;中途切换走 applyFlagSettings({ effortLevel })
 * - 页面显示的档位以 CLI 回读(getSettings().applied.effort)为准,不是「我们以为设了什么」
 * - 空闲退出后冷启动沿用切换后的档位
 * - parseEffort 只放行 5 个合法值
 */

const { makeFakeQuery, fakes, queryCalls, st } = vi.hoisted(() => {
  /** 假 CLI 的状态:applied = 实际生效档;cap = 组织上限;reject = 拒绝切换 */
  const st: { applied: string | null; cap: string | null; reject: boolean } = { applied: 'medium', cap: null, reject: false };
  function makeFakeQuery() {
    const queue: unknown[] = [];
    const waiters: ((r: IteratorResult<unknown>) => void)[] = [];
    let closed = false;
    const iterable = {
      [Symbol.asyncIterator]() {
        return {
          next: (): Promise<IteratorResult<unknown>> => {
            if (queue.length) return Promise.resolve({ value: queue.shift(), done: false });
            if (closed) return Promise.resolve({ value: undefined, done: true });
            return new Promise((resolve) => waiters.push(resolve));
          },
        };
      },
      interrupt: vi.fn(async () => {
        closed = true;
        while (waiters.length) waiters.shift()!({ value: undefined, done: true });
      }),
      setModel: vi.fn(async () => {}),
      applyFlagSettings: vi.fn(async (o: { effortLevel: string }) => {
        if (st.reject) throw new Error('refused');
        st.applied = st.cap ?? o.effortLevel;
      }),
      getSettings: vi.fn(async () => ({ applied: { effort: st.applied } })),
      getContextUsage: vi.fn(async () => ({ percentage: 0 })),
      usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: vi.fn(async () => ({ rate_limits_available: false })),
    };
    return {
      iterable,
      push: (v: unknown) => {
        const w = waiters.shift();
        if (w) w({ value: v, done: false });
        else queue.push(v);
      },
      close: () => (closed = true),
    };
  }
  return {
    st,
    makeFakeQuery,
    fakes: [] as ReturnType<typeof makeFakeQuery>[],
    queryCalls: [] as { options: Record<string, unknown> }[],
  };
});

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: vi.fn((args: { options: Record<string, unknown> }) => {
    queryCalls.push(args);
    const f = makeFakeQuery();
    fakes.push(f);
    return f.iterable;
  }),
}));
vi.mock('../src/adapters/notify.js', () => ({ notifyMac: vi.fn() }));

const { DispatchSession } = await import('../src/services/dispatch.js');
const { parseEffort } = await import('../src/services/effort.js');
const { Storage } = await import('../src/storage/db.js');

function tmpStorage() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanji-dispatch-'));
  return new Storage(dir);
}

const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.clearAllMocks();
  fakes.length = 0;
  queryCalls.length = 0;
  Object.assign(st, { applied: 'medium', cap: null, reject: false });
});

describe('DispatchSession × 思考深度', () => {
  it('创建会话时 effort 透传进 query() options', async () => {
    new DispatchSession(tmpStorage(), { cwd: '/tmp/proj', model: 'claude-opus-5', effort: 'low' });
    await flush();

    expect(queryCalls[0]?.options.effort).toBe('low');
    expect(queryCalls[0]?.options.model).toBe('claude-opus-5');
  });

  it('未指定时不下发 effort(交给模型自身默认档)', async () => {
    new DispatchSession(tmpStorage(), { cwd: '/tmp/proj' });
    await flush();

    expect(queryCalls[0]?.options.effort).toBeUndefined();
  });

  /** 起一个会话并收到 init;返回会话、收到的事件 */
  async function live(effort?: 'low' | 'high') {
    if (effort) st.applied = effort;
    const s = new DispatchSession(tmpStorage(), { cwd: '/tmp/proj', effort });
    const seen: { ev: string; effort?: unknown }[] = [];
    s.subscribe((e) => seen.push(e as never));
    fakes[0]!.push({ type: 'system', subtype: 'init', session_id: 'sid-1', model: 'm' });
    await flush();
    await flush();
    return { s, seen };
  }

  it('没指定档位的会话在 init 后回读真实值并通知页面', async () => {
    const { s, seen } = await live();
    expect(s.effort).toBe('medium');
    expect(seen).toContainEqual({ ev: 'effort', effort: 'medium' });
    // 只推在线页面,不占回放缓冲
    expect(s.events.some((e) => e.ev === 'effort')).toBe(false);
  });

  it('中途切换下发 effortLevel,并记进回放', async () => {
    const { s, seen } = await live('high');
    await s.changeEffort('low');
    expect(fakes[0]!.iterable.applyFlagSettings).toHaveBeenCalledWith({ effortLevel: 'low' });
    expect(s.effort).toBe('low');
    expect(seen).toContainEqual({ ev: 'effort-changed', effort: 'low' });
    expect(s.events.some((e) => e.ev === 'effort-changed')).toBe(true);
  });

  it('被组织上限压低时报告实际生效的档位,不报请求值', async () => {
    const { s } = await live('low');
    st.cap = 'high';
    await s.changeEffort('max');
    expect(s.effort).toBe('high');
  });

  it('CLI 拒绝切换时抛错且档位不变', async () => {
    const { s } = await live('high');
    st.reject = true;
    await expect(s.changeEffort('low')).rejects.toThrow('refused');
    expect(s.effort).toBe('high');
  });

  it('空闲退出后冷启动沿用切换后的档位,退出期间切换也算数', async () => {
    const { s } = await live('high');
    await s.changeEffort('low');
    await s.hibernate();
    s.send('继续');
    expect(queryCalls[1]?.options).toMatchObject({ effort: 'low', resume: 'sid-1' });
    await s.hibernate();
    await s.changeEffort('xhigh');
    s.send('再来');
    expect(queryCalls[2]?.options.effort).toBe('xhigh');
  });

  it('parseEffort 只放行 SDK 合法档位,脏值当未指定', () => {
    for (const v of ['low', 'medium', 'high', 'xhigh', 'max']) expect(parseEffort(v)).toBe(v);
    for (const v of ['LOW', 'ultra', '', ' low', 0, null, undefined, {}]) expect(parseEffort(v)).toBeUndefined();
  });
});
