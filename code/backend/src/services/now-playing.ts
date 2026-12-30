/**
 * 状态栏「正在播放」:只认网易云音乐。
 * 读取进程按需存活——有页面来问才起,一段时间没人问就停;变化经 /ws 推送,页面收到后重取。
 */
import { watchNowPlaying, type RawNowPlaying } from '../adapters/now-playing.js';
import type { NowPlayingReport } from '../types.js';

const NETEASE = 'com.netease.163music';
/** 暂停超过这么久就不再显示:状态栏每一枚都得此刻有话要说 */
export const PAUSE_HIDE_MS = 10 * 60_000;
/** 页面兜底轮询是 30s(前端 NowPlaying.tsx),留足余量 */
const IDLE_STOP_MS = 100_000;
/** 读取进程意外退出后,隔这么久才再起,避免在不支持的系统上反复拉起 */
const RETRY_MS = 60_000;

function positionOf(r: RawNowPlaying, now: number) {
  if (r.elapsed === null) return null;
  // 切换瞬间可能「在播」但速率为 0:以速率为准
  const rate = r.playing ? r.rate : 0;
  const sec = r.elapsed + (r.at === null ? 0 : (Math.max(0, now - r.at) / 1000) * rate);
  return { sec: r.duration === null ? sec : Math.min(sec, r.duration), rate };
}

export class NowPlayingService {
  private raw: RawNowPlaying | null = null;
  private pausedAt: number | null = null;
  private stopWatch: (() => void) | null = null;
  private retryAt = 0;
  private idleTimer: NodeJS.Timeout | undefined;
  private hideTimer: NodeJS.Timeout | undefined;
  private listeners = new Set<() => void>();

  constructor(
    private watch: typeof watchNowPlaying = watchNowPlaying,
    private supported = process.platform === 'darwin',
  ) {}

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 页面查询:顺带续命读取进程。刚起时还没有数据,先回空,读到后会推送 */
  report(): NowPlayingReport {
    this.keepAlive();
    const r = this.raw;
    if (!r || r.app !== NETEASE || !r.title) return { song: null };
    if (this.pausedAt !== null && Date.now() - this.pausedAt >= PAUSE_HIDE_MS) return { song: null };
    return { song: { title: r.title, artist: r.artist, album: r.album, playing: r.playing, duration: r.duration, position: positionOf(r, Date.now()) } };
  }

  private keepAlive() {
    if (!this.supported) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stop(), IDLE_STOP_MS);
    this.idleTimer.unref();
    if (this.stopWatch || Date.now() < this.retryAt) return;
    this.stopWatch = this.watch(
      (v) => this.feed(v),
      () => {
        this.stopWatch = null;
        this.retryAt = Date.now() + RETRY_MS;
        this.feed(null); // 读不到了就别留着旧歌名
      },
    );
  }

  private stop() {
    this.stopWatch?.();
    this.stopWatch = null;
    this.raw = null;
    this.pausedAt = null;
    clearTimeout(this.hideTimer);
  }

  private feed(v: RawNowPlaying | null) {
    this.raw = v;
    if (v && !v.playing) {
      // 暂停期间切歌不重新计时
      if (this.pausedAt === null) {
        this.pausedAt = Date.now();
        this.hideTimer = setTimeout(() => this.emit(), PAUSE_HIDE_MS);
        this.hideTimer.unref();
      }
    } else {
      this.pausedAt = null;
      clearTimeout(this.hideTimer);
    }
    this.emit();
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }
}

export const nowPlaying = new NowPlayingService();
