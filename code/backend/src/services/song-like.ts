/**
 * 正在播放歌曲的红心。红心记在曲库的具体条目上,而同一首歌常有好几条(原专辑、精选集、现场……),
 * 认错条目会显示错、更会改错用户的歌单,所以必须唯一确定才给结果,否则为 null(界面不显示)。
 */
import { NcmError, searchSongs, setSongLiked, type NcmSong } from '../adapters/ncm-cli.js';
import { playedSongIds } from '../adapters/netease-cache.js';
import { norm, sameSong, SAME_VERSION_SEC, songKeyword, type SongQuery } from './lyrics.js';

/** 依次用专辑、时长、播放缓存收窄;某一步一条都不剩说明这条线索不可用,跳过它 */
export function identify(q: SongQuery, songs: NcmSong[], played: Set<number>): NcmSong | null {
  let pool = sameSong(q, songs);
  const narrow = (keep: (s: NcmSong) => boolean) => {
    const next = pool.filter(keep);
    if (next.length) pool = next;
  };
  const album = q.album ? norm(q.album) : null;
  if (album) narrow((s) => norm(s.album) === album);
  if (pool.length > 1 && q.duration !== null) narrow((s) => Math.abs(s.duration - q.duration!) <= SAME_VERSION_SEC);
  if (pool.length > 1) narrow((s) => played.has(s.originalId));
  return pool.length === 1 ? pool[0]! : null;
}

export class SongLikeService {
  constructor(
    private deps = {
      search: (k: string) => searchSongs(k),
      played: () => playedSongIds(),
      setLiked: (id: string, on: boolean) => setSongLiked(id, on),
    },
  ) {}

  /** null = 认不准或查不到 */
  async get(q: SongQuery): Promise<boolean | null> {
    try {
      return (await this.find(q))?.liked ?? null;
    } catch (e) {
      if (e instanceof NcmError) return null;
      throw e;
    }
  }

  /** 返回操作后的真实状态;认不准时不动手,返回 null */
  async set(q: SongQuery, on: boolean): Promise<boolean | null> {
    const song = await this.find(q);
    if (!song) return null;
    if (song.liked === on) return on;
    if (await this.deps.setLiked(song.id, on)) return on;
    // 没有明确成功:回读为准,不猜
    return (await this.find(q))?.liked ?? null;
  }

  private async find(q: SongQuery) {
    const [songs, played] = await Promise.all([this.deps.search(songKeyword(q)), this.deps.played()]);
    return identify(q, songs, played);
  }
}
