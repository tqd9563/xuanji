/**
 * 侧栏歌词(DESIGN.md「正在播放」)。1:1 还原获批原型 wiki/design/prototype-lyrics.html。
 *
 * 独立成固定层而不放进 .sidebar:看板娘是 z-index 60 的固定层,sticky 侧栏自成层叠上下文,
 * 放在里面压不过她。
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { LyricsReport } from '@/api/types';
import { LikeButton, PlayingBars } from '@/components/NowPlaying';
import { prefersCalm, useActiveLine, type LiveSong, type SideRegion, type SongLike } from '@/lib/lyrics';
import { useLocalPrefs } from '@/lib/prefs';

/** 手动翻看后,停手多久回到当前句 */
const RESUME_MS = 3000;

export function SideLyrics({ song, lyrics, like, region, over }: {
  song: LiveSong;
  lyrics: LyricsReport | null;
  like: SongLike | null;
  region: SideRegion;
  /** 与左下的看板娘重叠:抬到她前面并加重描边 */
  over: boolean;
}) {
  const { lyricsTrans, lyricsRoma, lyricsOpacity } = useLocalPrefs();
  const idx = useActiveLine(song, lyrics);
  const scroller = useRef<HTMLDivElement>(null);
  const resume = useRef(0);
  const lines = lyrics?.status === 'ok' ? lyrics.lines : [];
  const synced = !!lyrics?.synced;

  /** 标出已到顶 / 到底的一侧,那一侧不做渐隐 */
  const markEdge = useCallback(() => {
    const b = scroller.current;
    if (!b) return;
    const top = b.scrollTop < 4;
    const bottom = b.scrollTop + b.clientHeight > b.scrollHeight - 4;
    b.dataset.edge = top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : 'none';
  }, []);

  const center = useCallback((smooth: boolean) => {
    const b = scroller.current;
    if (!b) return;
    const li = b.querySelector<HTMLElement>('[aria-current]');
    const top = li ? li.offsetTop - (b.clientHeight - li.offsetHeight) / 2 : 0;
    b.scrollTo({ top, behavior: smooth && !prefersCalm() ? 'smooth' : 'auto' });
  }, []);

  // 换歌、改显示项、改窗口大小:直接就位;换句:平滑滚过去
  useLayoutEffect(() => {
    clearTimeout(resume.current);
    resume.current = 0;
    center(false);
    markEdge();
  }, [lyrics, lyricsTrans, lyricsRoma, region, center, markEdge]);
  useEffect(() => {
    if (synced && !resume.current) center(true);
  }, [idx, synced, center]);
  useEffect(() => () => clearTimeout(resume.current), []);

  const browse = () => {
    if (!synced) return;
    clearTimeout(resume.current);
    resume.current = window.setTimeout(() => {
      resume.current = 0;
      center(true);
    }, RESUME_MS);
  };

  return (
    <section
      className={over ? 'xj-ls over' : 'xj-ls'}
      aria-label="正在播放"
      style={{ top: region.top, height: region.height, width: region.width, '--ls-op': lyricsOpacity / 100 } as React.CSSProperties}
    >
      <header className="xj-ls-head" title={[song.title, song.artist, song.album].filter(Boolean).join('\n')}>
        <PlayingBars playing={song.playing} />
        <div>
          <b>{song.title}</b>
          {song.artist && <small>{song.artist}</small>}
        </div>
        <LikeButton like={like} />
      </header>
      {lines.length > 0 && (
        <div
          className="xj-ls-body"
          ref={scroller}
          data-static={synced ? undefined : ''}
          tabIndex={0}
          role="region"
          aria-label="歌词"
          onScroll={markEdge}
          onWheel={browse}
          onTouchMove={browse}
          onKeyDown={browse}
        >
          <ol>
            {!synced && <li className="xj-ls-note">{lyrics!.clip ? '试听片段,歌词不跟随播放' : '歌词不跟随播放'}</li>}
            {lines.map((l, i) => (
              <li key={i} aria-current={synced && i === idx ? 'true' : undefined} data-near={synced && Math.abs(i - idx) === 1 ? '' : undefined}>
                {lyricsRoma && l.roma && <span>{l.roma}</span>}
                {l.text}
                {lyricsTrans && l.trans && <span>{l.trans}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
