/**
 * 网易云客户端的播放缓存目录 —— 只读文件名。文件名以歌曲原始 id 开头(`<id>-_-_320-_-_<md5>.info`),
 * 用来在曲库的多个同名条目里认出客户端真正放过的那一条。格式非公开,认不出就当没有。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const DIR = path.join(os.homedir(), 'Library/Containers/com.netease.163music/Data/Caches/online_play_cache');

export async function playedSongIds(dir = DIR): Promise<Set<number>> {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  return new Set(names.flatMap((n) => /^(\d+)-_-.*\.info$/.exec(n)?.[1] ?? []).map(Number));
}
