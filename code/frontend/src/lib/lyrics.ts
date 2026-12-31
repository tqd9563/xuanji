/** 正在播放与歌词的数据和计时;界面见 components/NowPlaying.tsx、SideLyrics.tsx */
import { useEffect, useRef, useState } from 'react';
import { api, subscribeChanges } from '@/api/client';
import type { LyricLine, LyricsReport, NowPlayingSong } from '@/api/types';
import { usePoll } from '@/lib/hooks';
import { getLocal } from '@/lib/prefs';

/** at = 收到应答时的 performance.now():后端给的是应答时刻的位置,用本机单调时钟往后推,不受两端时钟差影响 */
export type LiveSong = NowPlayingSong & { at: number };

export async function fetchNowPlaying(): Promise<LiveSong | null> {
  const { song } = await api.nowPlaying();
  return song && { ...song, at: performance.now() };
}

/** 变化靠推送;30s 轮询兜底,同时让后端知道还有人在看(后端 100s 没人问就停止读取) */
export function useNowPlaying(): LiveSong | null {
  const { data, refresh } = usePoll(fetchNowPlaying, 30_000);
  useEffect(() => subscribeChanges((scope) => scope === 'now-playing' && refresh()), [refresh]);
  return data;
}

export const songKey = (s: { title: string | null; artist: string | null }) => `${s.title}\n${s.artist ?? ''}`;

export function positionAt(s: LiveSong, now: number): number | null {
  return s.position && s.position.sec + ((now - s.at) / 1000) * s.position.rate;
}

/** 当前句下标;第一句之前为 -1 */
export function lineAt(lines: LyricLine[], sec: number): number {
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1]!.t <= sec) i++;
  return i;
}

/** 换歌后等这么久再取词:切歌瞬间系统会分几次更新歌曲信息,快速连切也不必每首都查 */
const SETTLE_MS = 700;
const RETRY_MS = 65_000;

/** 当前歌的歌词;换歌后、取到之前为 null */
export function useLyrics(song: LiveSong | null, enabled: boolean): LyricsReport | null {
  const [got, setGot] = useState<LyricsReport | null>(null);
  const key = song && enabled ? songKey(song) : null;
  useEffect(() => {
    if (!key) return;
    let dead = false;
    let t = 0;
    const load = () => {
      const again = () => {
        if (!dead) t = window.setTimeout(load, RETRY_MS);
      };
      api.lyrics().then((r) => {
        if (dead || songKey(r) !== key) return; // 换歌后才到的旧应答;新歌自有它的一次请求
        setGot(r);
        if (r.status !== 'ok' && r.status !== 'none') again(); // 登录过期等:重新登录后自动恢复
      }, again);
    };
    t = window.setTimeout(load, SETTLE_MS);
    return () => {
      dead = true;
      clearTimeout(t);
    };
  }, [key]);
  return got && key === songKey(got) ? got : null;
}

/** 当前句下标,只在换句时触发重渲染 */
export function useActiveLine(song: LiveSong, lyrics: LyricsReport | null): number {
  const [idx, setIdx] = useState(-1);
  useEffect(() => {
    const lines = lyrics?.synced ? lyrics.lines : null;
    if (!lines) return setIdx(-1);
    let t = 0;
    const step = () => {
      clearTimeout(t);
      const sec = positionAt(song, performance.now());
      if (sec === null) return setIdx(-1);
      const i = lineAt(lines, sec);
      setIdx(i);
      const next = lines[i + 1];
      const rate = song.position!.rate;
      if (next && rate > 0) t = window.setTimeout(step, Math.max(20, ((next.t - sec) / rate) * 1000 + 5));
    };
    step();
    // 后台标签页的定时器会被降频,切回来先对一次
    document.addEventListener('visibilitychange', step);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', step);
    };
  }, [song, lyrics]);
  return idx;
}

export interface SongLike {
  liked: boolean;
  toggle: () => void;
}

/** 当前歌的红心;认不准或查不到时为 null(不显示)。换歌与切回页面时重查 */
export function useSongLike(song: LiveSong | null, onError: (msg: string) => void): SongLike | null {
  const [got, setGot] = useState<{ key: string; liked: boolean | null } | null>(null);
  const busy = useRef(false);
  const key = song && songKey(song);
  useEffect(() => {
    if (!key) return;
    let dead = false;
    let t = 0;
    const load = (retry: boolean) => {
      api.songLike().then(
        (r) => {
          // 点击还没落定时,查询结果可能是旧的,不拿它覆盖
          if (dead || busy.current || songKey(r) !== key) return;
          setGot({ key, liked: r.liked });
          // 刚换歌时客户端可能还没写下播放缓存,少一条线索;稍后再认一次
          if (r.liked === null && retry) t = window.setTimeout(load, 6000, false);
        },
        () => undefined,
      );
    };
    t = window.setTimeout(load, SETTLE_MS, true);
    const onShow = () => {
      if (document.hidden) return;
      clearTimeout(t);
      t = window.setTimeout(load, SETTLE_MS, false);
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      dead = true;
      clearTimeout(t);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [key]);

  if (!song || !got || got.key !== key || got.liked === null) return null;
  const liked = got.liked;
  return {
    liked,
    toggle: () => {
      if (busy.current) return;
      busy.current = true;
      const to = !liked;
      const put = (v: boolean) => setGot((g) => (g?.key === key ? { key, liked: v } : g));
      put(to); // 先变后发,失败再退回
      api
        .setSongLike(song.title, song.artist, to)
        .catch(() => {
          put(liked);
          onError(to ? '加红心失败,已恢复' : '取消红心失败,已恢复');
        })
        .finally(() => {
          busy.current = false;
        });
    },
  };
}

export function prefersCalm(): boolean {
  const m = getLocal().reduceMotion;
  return m === 'on' || (m === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export interface SideRegion {
  top: number;
  width: number;
  height: number;
}

/** 歌名一栏加上下各一句,再矮就放不下 */
const MIN_REGION = 150;

/** 侧栏菜单与底栏之间的空位;侧栏收成横条、窗口太矮时为 null */
export function useSideRegion(enabled: boolean): SideRegion | null {
  const [r, setR] = useState<SideRegion | null>(null);
  useEffect(() => {
    const nav = document.querySelector('.sidebar .nav');
    const foot = document.querySelector('.sidebar .side-foot');
    if (!enabled || !nav || !foot) return setR(null);
    const measure = () => {
      const a = nav.getBoundingClientRect();
      const b = foot.getBoundingClientRect();
      const top = Math.round(a.bottom + 12);
      const height = Math.round(b.top - top - 4);
      setR((p) => (b.height === 0 || height < MIN_REGION ? null : p && p.top === top && p.height === height && p.width === b.width ? p : { top, height, width: b.width }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    ro.observe(foot);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [enabled]);
  return r;
}
