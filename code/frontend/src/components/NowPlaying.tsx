/**
 * 状态栏「正在播放」(DESIGN.md「正在播放」)。1:1 还原获批原型
 * wiki/design/prototype-now-playing.html(跳动条)与 prototype-lyrics.html(状态栏歌词)。
 * 只在有歌可显示时由 StatusBar 渲染;只展示,不可点。
 */
import { useLayoutEffect, useRef } from 'react';
import type { LyricsReport } from '@/api/types';
import { positionAt, prefersCalm, useActiveLine, type LiveSong } from '@/lib/lyrics';
import { useLocalPrefs } from '@/lib/prefs';

export function PlayingBars({ playing }: { playing: boolean }) {
  return (
    <span className="xj-np-eq" data-still={playing ? undefined : ''} role="img" aria-label={playing ? '播放中' : '已暂停'}>
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/** lyrics 非空且可滚动时显示当前句,否则显示歌名 */
export function NowPlaying({ song, lyrics }: { song: LiveSong; lyrics: LyricsReport | null }) {
  const { title, artist, album, playing } = song;
  const detail = [artist, album].filter(Boolean).join(' · ');
  const idx = useActiveLine(song, lyrics);
  const bar = !!lyrics?.synced;
  return (
    <span
      className={bar ? 'sb-item xj-np xj-np-ly' : 'sb-item xj-np'}
      data-paused={playing ? undefined : ''}
      title={`网易云音乐 · ${playing ? '播放中' : '已暂停'}\n${title}${detail ? `\n${detail}` : ''}`}
    >
      <PlayingBars playing={playing} />
      {bar ? (
        <LyricTicker song={song} lyrics={lyrics} idx={idx} />
      ) : (
        /* key:换歌时重挂,触发一次淡入 */
        <span className="xj-np-t" key={`${title}\n${artist}`}>
          <b>{title}</b>
          {artist && <span className="xj-np-a"> – {artist}</span>}
        </span>
      )}
    </span>
  );
}

/** 单句歌词;放不下时先停一下再匀速滚到末尾,赶在下一句之前到头 */
function LyricTicker({ song, lyrics, idx }: { song: LiveSong; lyrics: LyricsReport; idx: number }) {
  const { lyricsTrans, lyricsOpacity } = useLocalPrefs();
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const anim = useRef<Animation | null>(null);
  const line = lyrics.lines[idx];
  const trans = lyricsTrans ? line?.trans : null;
  const songRef = useRef(song);
  songRef.current = song;

  useLayoutEffect(() => {
    const el = text.current!;
    const over = el.offsetWidth - box.current!.clientWidth;
    box.current!.toggleAttribute('data-over', over > 0);
    if (over <= 0 || prefersCalm()) return;
    const next = lyrics.lines[idx + 1];
    const s = songRef.current;
    const left = next ? next.t - (positionAt(s, performance.now()) ?? next.t) : 5;
    const end = `translateX(${-over - 14}px)`;
    const start = 'translateX(10px)';
    const a = el.animate([{ transform: start }, { transform: start, offset: 0.18 }, { transform: end, offset: 0.85 }, { transform: end }], {
      duration: Math.min(12_000, Math.max(1200, left * 1000)),
      fill: 'forwards',
    });
    if (!s.playing) a.pause();
    anim.current = a;
    return () => {
      a.cancel();
      anim.current = null;
    };
  }, [lyrics, idx, trans]);

  useLayoutEffect(() => {
    if (song.playing) anim.current?.play();
    else anim.current?.pause();
  }, [song.playing]);

  return (
    <span className="xj-lb" ref={box} style={{ opacity: lyricsOpacity / 100 }}>
      {/* 前奏里还没有歌词,先显示歌名 */}
      <span ref={text} key={idx}>
        {line ? line.text : song.title}
        {trans && <i>{trans}</i>}
      </span>
    </span>
  );
}
