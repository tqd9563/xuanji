/**
 * 状态栏「正在播放」(DESIGN.md「正在播放」)。1:1 还原获批原型 wiki/design/prototype-now-playing.html(跳动条方案)。
 * 只在有歌可显示时由 StatusBar 渲染;只展示,不可点。
 */
import { useEffect } from 'react';
import { api, subscribeChanges } from '@/api/client';
import type { NowPlayingSong } from '@/api/types';
import { usePoll } from '@/lib/hooks';

/** 变化靠推送;30s 轮询兜底,同时让后端知道还有人在看(后端 100s 没人问就停止读取) */
export function useNowPlaying(): NowPlayingSong | null {
  const { data, refresh } = usePoll(api.nowPlaying, 30_000);
  useEffect(() => subscribeChanges((scope) => scope === 'now-playing' && refresh()), [refresh]);
  return data?.song ?? null;
}

export function NowPlaying({ song }: { song: NowPlayingSong }) {
  const { title, artist, album, playing } = song;
  const state = playing ? '播放中' : '已暂停';
  const detail = [artist, album].filter(Boolean).join(' · ');
  return (
    <span className="sb-item xj-np" data-paused={playing ? undefined : ''} title={`网易云音乐 · ${state}\n${title}${detail ? `\n${detail}` : ''}`}>
      <span className="xj-np-eq" role="img" aria-label={state}>
        <i />
        <i />
        <i />
        <i />
      </span>
      {/* key:换歌时重挂,触发一次淡入 */}
      <span className="xj-np-t" key={`${title}\n${artist}`}>
        <b>{title}</b>
        {artist && <span className="xj-np-a"> – {artist}</span>}
      </span>
    </span>
  );
}
