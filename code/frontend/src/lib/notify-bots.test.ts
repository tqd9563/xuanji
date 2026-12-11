import { describe, expect, it } from 'vitest';
import type { NotifyBot, NotifyBotsList } from '@/api/types';
import { initialNotify, notifyOptions, resolveNotify } from './notify-bots';

const bot = (id: string, name: string, over: Partial<NotifyBot> = {}): NotifyBot => ({
  id,
  appId: id === 'xuanji' ? 'cli_center' : id,
  name,
  avatar: null,
  center: id === 'xuanji',
  managedProfile: false,
  isDefault: false,
  ready: true,
  ...over,
});
const list = (defaultId: string, bots: NotifyBot[], gone: Record<string, string> = {}): NotifyBotsList => ({
  bots: bots.map((b) => ({ ...b, isDefault: b.id === defaultId })),
  defaultId,
  gone,
});

describe('notifyOptions(任务弹窗「飞书通知」下拉)', () => {
  it('每个机器人只出现一次,只有默认那个带「默认」小标', () => {
    const opts = notifyOptions(list('xuanji', [bot('xuanji', '璇玑'), bot('cli_a', '傻梨')]));
    expect(opts.map((o) => o.id)).toEqual(['xuanji', 'cli_a']);
    expect(opts.map((o) => o.name)).toEqual(['璇玑', '傻梨']);
    expect(opts.filter((o) => o.isDefault).map((o) => o.id)).toEqual(['xuanji']);
  });

  it('改默认后小标跟着走,选项仍不重复(没有「跟随默认」项)', () => {
    const opts = notifyOptions(list('cli_a', [bot('xuanji', '璇玑'), bot('cli_a', '傻梨')]));
    expect(new Set(opts.map((o) => o.id)).size).toBe(opts.length);
    expect(opts.filter((o) => o.isDefault).map((o) => o.id)).toEqual(['cli_a']);
    expect(opts.some((o) => o.id === 'default')).toBe(false);
  });

  it('后端列表里混进重复 id 也只出一项;未绑定的置灰', () => {
    const opts = notifyOptions(list('xuanji', [bot('xuanji', '璇玑'), bot('cli_a', '新机器人', { ready: false }), bot('cli_a', '新机器人')]));
    expect(opts.map((o) => o.id)).toEqual(['xuanji', 'cli_a']);
    expect(opts[1]!.disabled).toBe(true);
    expect(opts[0]!.disabled).toBe(false);
  });

  it('列表未加载时为空', () => {
    expect(notifyOptions(null)).toEqual([]);
  });
});

describe('resolveNotify', () => {
  const l = list('cli_a', [bot('xuanji', '璇玑'), bot('cli_a', '傻梨')], { cli_gone: '旧机器人' });
  it('none / 机器人 / 已移除回落当前默认', () => {
    expect(resolveNotify('none', l)).toEqual({ kind: 'none' });
    expect(resolveNotify('xuanji', l)).toMatchObject({ kind: 'bot', bot: { name: '璇玑' } });
    expect(resolveNotify('cli_gone', l)).toMatchObject({ kind: 'gone', goneName: '旧机器人', bot: { id: 'cli_a' } });
    expect(resolveNotify('cli_unknown', l)).toMatchObject({ kind: 'gone', goneName: 'cli_unknown' });
  });
});

describe('initialNotify(新建预选)', () => {
  it('预选当前默认;默认未绑定时退回不通知', () => {
    expect(initialNotify(list('cli_a', [bot('xuanji', '璇玑'), bot('cli_a', '傻梨')]))).toBe('cli_a');
    expect(initialNotify(list('xuanji', [bot('xuanji', '璇玑', { ready: false })]))).toBe('none');
    expect(initialNotify(null)).toBe('none');
  });
});
