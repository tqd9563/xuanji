import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { NcmError, setSongLiked, type NcmSong } from '../src/adapters/ncm-cli.js';
import { playedSongIds } from '../src/adapters/netease-cache.js';
import { identify, SongLikeService } from '../src/services/song-like.js';

const s = (originalId: number, album: string, duration: number, liked = false): NcmSong => ({ id: `E${originalId}`, originalId, name: 'Sweet Fantasy', artists: ['Fire Bomber'], album, duration, liked });
// 真实案例:七个同名条目只有一条被红心,且它不是时长最接近的那条
const songs = [s(1, "Let's Fire!!", 238, true), s(2, 'LIVE FIRE!!', 212), s(3, 'BEST COLLECTION', 238), s(4, 'ULTRA FIRE !!', 237.9), s(5, 'Song Collection 2002', 238.4)];
const q = { title: 'Sweet Fantasy', artist: 'Fire Bomber', album: "Let's Fire!!", duration: 238.47 };
const none = new Set<number>();

describe('identify', () => {
  it('专辑优先于时长', () => expect(identify(q, songs, none)?.originalId).toBe(1));
  it('专辑对不上时,时长收窄后仍多条,再看播放缓存', () => {
    const x = { ...q, album: '别的写法' };
    expect(identify(x, songs, none)).toBeNull();
    expect(identify(x, songs, new Set([3]))?.originalId).toBe(3);
    expect(identify(x, songs, new Set([3, 4]))).toBeNull();
  });
  it('播放缓存里的其它版本不能压过专辑', () => expect(identify(q, songs, new Set([2]))?.originalId).toBe(1));
  it('试听片段时长对不上任何条目,仍可凭专辑认出', () => expect(identify({ ...q, duration: 30 }, songs, none)?.originalId).toBe(1));
  it('歌手不同不认', () => expect(identify({ ...q, artist: '别人' }, songs, none)).toBeNull());
});

describe('SongLikeService', () => {
  const make = (ok = true, list = songs) => {
    const deps = { search: vi.fn(async () => list), played: vi.fn(async () => none), setLiked: vi.fn(async () => ok) };
    return { deps, svc: new SongLikeService(deps) };
  };
  it('只改认准的那一条', async () => {
    const { deps, svc } = make();
    expect(await svc.get(q)).toBe(true);
    expect(await svc.set(q, false)).toBe(false);
    expect(deps.setLiked.mock.calls).toEqual([['E1', false]]);
  });
  it('认不准时不动手', async () => {
    const { deps, svc } = make();
    expect(await svc.set({ ...q, album: null }, true)).toBeNull();
    expect(deps.setLiked).not.toHaveBeenCalled();
  });
  it('已经是目标状态就不重复提交', async () => {
    const { deps, svc } = make();
    expect(await svc.set(q, true)).toBe(true);
    expect(deps.setLiked).not.toHaveBeenCalled();
  });
  it('没有明确成功时以回读为准', async () => {
    const { deps, svc } = make(false);
    expect(await svc.set(q, false)).toBe(true); // 回读仍是已红心
    expect(deps.search).toHaveBeenCalledTimes(2);
  });
  it('查询失败当作不知道', async () => {
    const { deps, svc } = make();
    deps.search.mockRejectedValue(new NcmError('auth'));
    expect(await svc.get(q)).toBeNull();
  });
});

describe('适配器', () => {
  it('加 / 取消红心用对应命令,只有明确成功才算', async () => {
    const exec = vi.fn(async () => '{"code":200,"data":true}');
    expect(await setSongLiked('E1', true, exec)).toBe(true);
    expect(await setSongLiked('E1', false, exec)).toBe(true);
    expect(exec.mock.calls.map((c) => (c as unknown as [string[]])[0].slice(0, 4))).toEqual([['song', 'like', '--songId', 'E1'], ['song', 'dislike', '--songId', 'E1']]);
    expect(await setSongLiked('E1', true, async () => '{"code":500}')).toBe(false);
    expect(await setSongLiked('E1', true, async () => '请先登录')).toBe(false);
  });
  it('从缓存文件名取歌曲 id;目录不存在时为空', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncm-'));
    for (const f of ['27616293-_-_320-_-_ab.info', '27616293-_-_320-_-_ab.uc!', '9-_-_128-_-_cd.idx!', 'x.info']) fs.writeFileSync(path.join(dir, f), '');
    expect([...(await playedSongIds(dir))]).toEqual([27616293]);
    expect((await playedSongIds(path.join(dir, 'none'))).size).toBe(0);
    fs.rmSync(dir, { recursive: true });
  });
});
