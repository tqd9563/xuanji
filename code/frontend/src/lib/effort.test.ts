import { describe, expect, it } from 'vitest';
import { currentEffort, effortByDigit, mergeResumeEffort } from './effort';

const fresh = (sessionId: string) => ({ sessionId, level: null, picked: false });

const base = { started: false, live: null, resumeId: null, resume: null, draft: 'auto' };

describe('currentEffort:底栏显示的是「这一页的会话」的档位', () => {
  it('新会话默认改成 medium 后,切回运行中的 high 会话仍显示 high', () => {
    expect(currentEffort({ ...base, started: true, live: 'high', draft: 'medium' })).toBe('high');
  });

  it('待续接会话用自己的历史档位,不拿新会话默认顶替', () => {
    const resume = mergeResumeEffort(fresh('a'), 'a', 'high');
    expect(currentEffort({ ...base, resumeId: 'a', resume, draft: 'medium' })).toBe('high');
  });

  it('历史还没读到、或手里是别的会话的档位时返回 null,不猜', () => {
    expect(currentEffort({ ...base, resumeId: 'a', draft: 'medium' })).toBeNull();
    expect(currentEffort({ ...base, resumeId: 'b', resume: mergeResumeEffort(fresh('a'), 'a', 'high') })).toBeNull();
  });

  it('新会话用新会话默认', () => {
    expect(currentEffort({ ...base, draft: 'max' })).toBe('max');
  });
});

describe('mergeResumeEffort', () => {
  it('续接前手选过的档位不被迟到的历史覆盖', () => {
    const picked = { sessionId: 'a', level: 'low', picked: true };
    expect(mergeResumeEffort(picked, 'a', 'high')).toBe(picked);
  });

  it('已换到别的会话或已离开时,迟到的历史被丢弃', () => {
    const b = fresh('b');
    expect(mergeResumeEffort(b, 'a', 'high')).toBe(b);
    expect(mergeResumeEffort(null, 'a', 'high')).toBeNull();
  });

  it('转录里没有或是脏值时记为未知', () => {
    expect(mergeResumeEffort(fresh('a'), 'a', undefined)?.level).toBeNull();
    expect(mergeResumeEffort(fresh('a'), 'a', 'ultra')?.level).toBeNull();
  });
});

describe('effortByDigit', () => {
  it('1–5 对应五档;0 只在有「自动」时可用', () => {
    const levels = ['low', 'medium', 'high', 'xhigh', 'max'];
    expect(['1', '2', '3', '4', '5'].map((k) => effortByDigit(k, levels))).toEqual(levels);
    expect(effortByDigit('0', levels)).toBeUndefined();
    expect(effortByDigit('0', ['auto', ...levels])).toBe('auto');
    expect(effortByDigit('6', levels)).toBeUndefined();
    expect(effortByDigit('Enter', levels)).toBeUndefined();
  });
});
