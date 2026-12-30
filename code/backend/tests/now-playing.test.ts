import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseNowPlayingLine, type RawNowPlaying } from '../src/adapters/now-playing.js';
import { NowPlayingService, PAUSE_HIDE_MS } from '../src/services/now-playing.js';

const song = (o: Partial<RawNowPlaying> = {}): RawNowPlaying => ({ app: 'com.netease.163music', playing: true, title: '夜航灯', artist: '示例乐队', album: '近海', duration: 200, elapsed: null, at: null, rate: 1, ...o });

describe('parseNowPlayingLine', () => {
  it('解析歌曲、无播放源与坏行', () => {
    expect(parseNowPlayingLine(JSON.stringify(song()))).toEqual(song());
    expect(parseNowPlayingLine(JSON.stringify(song({ artist: ' ' })))?.artist).toBeNull();
    expect(parseNowPlayingLine('null')).toBeNull();
    expect(parseNowPlayingLine('oops')).toBeUndefined();
    expect(parseNowPlayingLine('{"title":"x"}')).toBeUndefined();
  });
});

describe('NowPlayingService', () => {
  let feed: (v: RawNowPlaying | null) => void;
  let exit: () => void;
  const stop = vi.fn();
  const watch = vi.fn((a: typeof feed, b: typeof exit) => {
    feed = a;
    exit = b;
    return stop;
  });
  const make = () => new NowPlayingService(watch, true);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });
  afterEach(() => void vi.useRealTimers());

  it('没人查询不启动;查询后只起一个,变化会通知', () => {
    const s = make();
    const changed = vi.fn();
    s.onChange(changed);
    expect(watch).not.toHaveBeenCalled();
    expect(s.report()).toEqual({ song: null });
    s.report();
    expect(watch).toHaveBeenCalledTimes(1);
    feed(song());
    expect(changed).toHaveBeenCalledTimes(1);
    expect(s.report().song).toEqual({ title: '夜航灯', artist: '示例乐队', album: '近海', playing: true, duration: 200, position: null });
  });

  it('其它应用、没有歌名、没有播放源都不显示', () => {
    const s = make();
    s.report();
    for (const v of [song({ app: 'com.google.Chrome' }), song({ title: null }), null]) {
      feed(song());
      expect(s.report().song).not.toBeNull();
      feed(v);
      expect(s.report().song).toBeNull();
    }
  });

  it('暂停 10 分钟后隐藏并通知一次,暂停中切歌不重新计时,恢复播放即显示', () => {
    const s = make();
    s.report();
    feed(song({ playing: false }));
    const tick = (ms: number) => {
      for (let t = 0; t < ms; t += 30_000) {
        vi.advanceTimersByTime(30_000);
        s.report();
      }
    };
    tick(PAUSE_HIDE_MS - 60_000);
    feed(song({ playing: false, title: '另一首' }));
    expect(s.report().song).toMatchObject({ title: '另一首', playing: false });
    const changed = vi.fn();
    s.onChange(changed);
    tick(60_000);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(s.report().song).toBeNull();
    feed(song());
    expect(s.report().song?.playing).toBe(true);
  });

  it('位置按记录时刻与速率推算,不超过总长;暂停或速率为 0 时停住', () => {
    const s = make();
    s.report();
    const at = Date.now();
    feed(song({ elapsed: 30, at }));
    vi.advanceTimersByTime(5_000);
    expect(s.report().song?.position).toEqual({ sec: 35, rate: 1 });
    feed(song({ elapsed: 199, at }));
    expect(s.report().song?.position?.sec).toBe(200);
    feed(song({ elapsed: 30, at, rate: 0 }));
    expect(s.report().song?.position).toEqual({ sec: 30, rate: 0 });
    feed(song({ elapsed: 30, at, playing: false }));
    expect(s.report().song?.position).toEqual({ sec: 30, rate: 0 });
  });

  it('没人看就停,再查询重新启动', () => {
    const s = make();
    s.report();
    feed(song());
    vi.advanceTimersByTime(100_000);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(s.report().song).toBeNull();
    expect(watch).toHaveBeenCalledTimes(2);
  });

  it('读取进程意外退出:清掉旧歌名,隔一分钟才重试', () => {
    const s = make();
    s.report();
    feed(song());
    exit();
    expect(s.report().song).toBeNull();
    expect(watch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    s.report();
    expect(watch).toHaveBeenCalledTimes(2);
  });

  it('非 macOS 不启动', () => {
    new NowPlayingService(watch, false).report();
    expect(watch).not.toHaveBeenCalled();
  });
});
