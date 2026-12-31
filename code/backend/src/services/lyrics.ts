/**
 * 正在播放歌曲的歌词。系统只给歌名 / 歌手 / 时长,先搜到曲库里的那一首再取词。
 * 每首歌通常两次请求(账号有总量限制),取到后落库,同一首不再请求。
 */
import { checkLogin, fetchLyric, NcmError, searchSongs, type NcmFailure, type NcmLyric, type NcmSong } from '../adapters/ncm-cli.js';
import type { LyricLine, LyricsReport } from '../types.js';

export interface SongQuery {
  title: string;
  artist: string | null;
  album?: string | null;
  /** 秒 */
  duration: number | null;
}

export interface LyricsCache {
  getLyrics(key: string): string | null;
  setLyrics(key: string, json: string): void;
}

/** 时长差在此以内才认为是同一个版本,可以按时间滚动 */
export const SAME_VERSION_SEC = 3;
/** 会员歌的试听片段:系统报的时长约 30 秒,而曲库里是完整时长 */
const CLIP_MAX_SEC = 61;
/** 没找到 / 出错的结果只在内存里短暂记住,避免页面反复来问时重复请求 */
const MISS_TTL_MS = 10 * 60_000;
const FAIL_TTL_MS = 60_000;

export const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

export const songKeyword = (q: SongQuery) => [q.title, q.artist].filter(Boolean).join(' ');

/** 歌名一致、歌手对上任意一位的条目 */
export function sameSong(q: SongQuery, songs: NcmSong[]): NcmSong[] {
  const t = norm(q.title);
  // 整串或按分隔符拆开后逐个比对,必须全等:「Beast」不能认成「Beasty」
  const names = q.artist ? new Set([q.artist, ...q.artist.split(/[/&,、;]/)].map(norm).filter(Boolean)) : null;
  return songs.filter((s) => norm(s.name) === t && (!names || s.artists.some((x) => names.has(norm(x)))));
}

/**
 * 候选按可信度排序:歌名须一致,歌手对上任意一位(系统可能只报其中一位)。
 * 有时长对得上的就只要这些(差得少的在前);都对不上(试听片段、改版)就信搜索排序。
 */
export function rankSongs(q: SongQuery, songs: NcmSong[]): NcmSong[] {
  const same = sameSong(q, songs);
  const d = q.duration;
  if (d === null) return same;
  const gap = (s: NcmSong) => Math.abs(s.duration - d);
  const close = same.filter((s) => gap(s) <= SAME_VERSION_SEC).sort((x, y) => gap(x) - gap(y));
  return close.length ? close : same;
}

/** 曲库里同一首歌常有多个条目,有的没收录歌词:依次试前几条 */
const MAX_TRIES = 3;

const STAMP = /\[(\d+):(\d+(?:\.\d+)?)\]/g;

/** LRC → [秒, 文本];一行可带多个时间;空行与元信息行丢弃 */
export function parseLrc(lrc: string): [number, string][] {
  const out: [number, string][] = [];
  for (const line of lrc.split('\n')) {
    const text = line.replace(STAMP, '').trim();
    if (!text) continue;
    for (const m of line.matchAll(STAMP)) out.push([Number(m[1]) * 60 + Number(m[2]), text]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

export function toLines(l: NcmLyric): { lines: LyricLine[]; timed: boolean } {
  const main = parseLrc(l.lyric);
  if (main.length) {
    const trans = new Map(parseLrc(l.trans));
    const roma = new Map(parseLrc(l.roma));
    return { timed: true, lines: main.map(([t, text]) => ({ t, text, trans: trans.get(t) ?? null, roma: roma.get(t) ?? null })) };
  }
  const plain = (l.text || l.lyric).split('\n').map((s) => s.trim()).filter(Boolean);
  return { timed: false, lines: plain.map((text) => ({ t: 0, text, trans: null, roma: null })) };
}

type Found = Pick<LyricsReport, 'status' | 'synced' | 'clip' | 'lines'>;
const empty = (status: LyricsReport['status']): Found => ({ status, synced: false, clip: false, lines: [] });

export class LyricsService {
  private recent = new Map<string, { until: number; r: Found }>();
  private inflight = new Map<string, Promise<Found>>();

  constructor(
    private cache: LyricsCache,
    private ncm = { searchSongs: (k: string) => searchSongs(k), fetchLyric: (id: string) => fetchLyric(id), checkLogin: () => checkLogin() },
    private now: () => number = Date.now,
  ) {}

  async find(q: SongQuery): Promise<Found> {
    const key = [norm(q.title), norm(q.artist ?? ''), Math.round(q.duration ?? 0)].join('|');
    const hit = this.recent.get(key);
    if (hit && this.now() < hit.until) return hit.r;
    const saved = this.cache.getLyrics(key);
    if (saved) return JSON.parse(saved) as Found;
    let p = this.inflight.get(key);
    if (!p) {
      p = this.lookup(q)
        .then((r) => {
          if (r.status === 'ok') this.cache.setLyrics(key, JSON.stringify(r));
          else this.remember(key, r, MISS_TTL_MS);
          return r;
        })
        .catch((e: unknown) => {
          const r = empty(e instanceof NcmError ? e.kind : 'error');
          this.remember(key, r, FAIL_TTL_MS);
          return r;
        })
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    return p;
  }

  /** 设置页查登录;恢复正常后清掉失败记录,当前这首不必等过期就能重新取 */
  async login(): Promise<'ok' | NcmFailure> {
    const s = await this.ncm.checkLogin();
    if (s === 'ok') for (const [k, v] of this.recent) if (v.r.status !== 'none') this.recent.delete(k);
    return s;
  }

  private remember(key: string, r: Found, ttl: number) {
    if (this.recent.size > 200) this.recent.clear();
    this.recent.set(key, { until: this.now() + ttl, r });
  }

  private async lookup(q: SongQuery): Promise<Found> {
    const songs = rankSongs(q, await this.ncm.searchSongs(songKeyword(q)));
    for (const song of songs.slice(0, MAX_TRIES)) {
      const raw = await this.ncm.fetchLyric(song.id);
      const { lines, timed } = toLines(raw);
      if (raw.none || !lines.length) continue;
      const same = q.duration === null || Math.abs(song.duration - q.duration) <= SAME_VERSION_SEC;
      return { status: 'ok', synced: timed && same, clip: !same && q.duration !== null && q.duration < CLIP_MAX_SEC && song.duration > q.duration, lines };
    }
    return empty('none');
  }
}
