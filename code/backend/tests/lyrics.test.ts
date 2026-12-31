import { describe, expect, it, vi } from 'vitest';
import { checkLogin, classifyFailure, fetchLyric, NcmError, searchSongs, type NcmLyric, type NcmSong } from '../src/adapters/ncm-cli.js';
import { LyricsService, parseLrc, rankSongs, toLines } from '../src/services/lyrics.js';

const s = (o: Partial<NcmSong>): NcmSong => ({ id: 'X', name: '夜航灯', artists: ['示例乐队'], duration: 200, originalId: 1, album: '近海', liked: false, ...o });
const q = { title: '夜航灯', artist: '示例乐队', duration: 200 };
const lyr = (o: Partial<NcmLyric> = {}): NcmLyric => ({ lyric: '[00:01.00]第一句\n[00:05.50]第二句', trans: '', roma: '', text: '', none: false, ...o });

describe('ncm-cli 输出', () => {
  it('按内容区分没配置、登录失效、其它', () => {
    expect(classifyFailure('[错误] API key 未设置,请…')).toBe('missing');
    expect(classifyFailure('请先登录')).toBe('auth');
    expect(classifyFailure('请求总量超限')).toBe('error');
  });
  it('搜索与歌词解析;非 200 或非 JSON 抛出分类后的错误', async () => {
    const ok = JSON.stringify({ code: 200, data: { records: [{ id: 'A', name: 'n', duration: 1500, fullArtists: [{ name: 'x' }, { name: 'y' }] }, { name: '缺 id' }] } });
    expect(await searchSongs('k', async () => ok)).toEqual([{ id: 'A', name: 'n', artists: ['x', 'y'], duration: 1.5, originalId: 0, album: '', liked: null }]);
    expect(await fetchLyric('A', async () => JSON.stringify({ code: 200, data: { lyric: 'L', noLyric: true, transLyric: null } }))).toEqual({ lyric: 'L', trans: '', roma: '', text: '', none: true });
    await expect(searchSongs('k', async () => '请先登录')).rejects.toMatchObject({ kind: 'auth' });
    await expect(searchSongs('k', async () => '{"code":500,"message":"请求总量超限"}')).rejects.toMatchObject({ kind: 'error' });
  });
  it('登录检查', async () => {
    expect(await checkLogin(async () => '{"success":true}')).toBe('ok');
    expect(await checkLogin(async () => '{"success":false}')).toBe('auth');
    expect(await checkLogin(async () => '[错误] API key 未设置')).toBe('missing');
  });
});

describe('rankSongs', () => {
  it('同名同歌手里挑时长最接近的版本', () => {
    expect(rankSongs(q, [s({ id: '现场版', duration: 260 }), s({ id: '原版', duration: 200.4 })]).map((x) => x.id)).toEqual(['原版']);
  });
  it('歌手对上任意一位即可,大小写与空格不计', () => {
    expect(rankSongs({ ...q, title: 'Late Train', artist: 'THE Examples' }, [s({ name: 'late  train', artists: ['Other', 'The Examples'] })])).toHaveLength(1);
    expect(rankSongs({ ...q, artist: '甲/乙' }, [s({ artists: ['乙'] })])).toHaveLength(1);
  });
  it('歌手名只是互相包含的不算同一人;名字本身带分隔符的仍能对上', () => {
    expect(rankSongs({ ...q, artist: 'Beast' }, [s({ artists: ['Beasty'] })])).toEqual([]);
    expect(rankSongs({ ...q, artist: 'Beasty' }, [s({ artists: ['Beast'] })])).toEqual([]);
    expect(rankSongs({ ...q, artist: 'Simon & Garfunkel' }, [s({ artists: ['Simon & Garfunkel'] })])).toHaveLength(1);
  });
  it('歌名或歌手不一致就不认,宁可没有歌词', () => {
    expect(rankSongs(q, [s({ name: '夜航灯(伴奏)' }), s({ artists: ['别人'] })])).toEqual([]);
  });
  it('时长都对不上时取搜索排第一的', () => {
    expect(rankSongs({ ...q, duration: 30 }, [s({ id: '1', duration: 240 }), s({ id: '2', duration: 200 })]).map((x) => x.id)).toEqual(['1', '2']);
  });
});

describe('歌词解析', () => {
  it('多时间戳拆开并排序,空行与元信息丢弃', () => {
    expect(parseLrc('[ti:x]\n[00:10.00]\n[01:02.50][00:03.00]副歌')).toEqual([[3, '副歌'], [62.5, '副歌']]);
  });
  it('翻译与罗马音按时间并入;没有时间轴时退回纯文本', () => {
    expect(toLines(lyr({ trans: '[00:05.50]second', roma: '[00:01.00]di yi ju' })).lines).toEqual([
      { t: 1, text: '第一句', trans: null, roma: 'di yi ju' },
      { t: 5.5, text: '第二句', trans: 'second', roma: null },
    ]);
    expect(toLines(lyr({ lyric: '', text: '甲\n\n乙' }))).toMatchObject({ timed: false, lines: [{ text: '甲' }, { text: '乙' }] });
  });
});

describe('LyricsService', () => {
  const make = (songs: NcmSong[] = [s({})], l = lyr()) => {
    const store = new Map<string, string>();
    const ncm = { searchSongs: vi.fn(async () => songs), fetchLyric: vi.fn(async () => l), checkLogin: vi.fn(async () => 'ok' as const) };
    let now = 0;
    const svc = new LyricsService({ getLyrics: (k) => store.get(k) ?? null, setLyrics: (k, v) => void store.set(k, v) }, ncm, () => now);
    return { svc, ncm, store, pass: (ms: number) => (now += ms) };
  };

  it('取到后落库,同一首不再请求;并发只查一次', async () => {
    const { svc, ncm } = make();
    const [a, b] = await Promise.all([svc.find(q), svc.find(q)]);
    expect(a).toMatchObject({ status: 'ok', synced: true, clip: false });
    expect(b).toEqual(a);
    expect(await svc.find(q)).toEqual(a);
    expect(ncm.searchSongs).toHaveBeenCalledTimes(1);
  });
  it('试听片段与版本不一致都不滚动,只有前者标为试听', async () => {
    expect(await make().svc.find({ ...q, duration: 30 })).toMatchObject({ status: 'ok', synced: false, clip: true });
    expect(await make().svc.find({ ...q, duration: 150 })).toMatchObject({ status: 'ok', synced: false, clip: false });
  });
  it('最接近的条目没有歌词时,换同版本的下一条', async () => {
    const { svc, ncm } = make([s({ id: '空', duration: 200 }), s({ id: '有', duration: 200.5 })]);
    ncm.fetchLyric.mockResolvedValueOnce(lyr({ none: true }));
    expect(await svc.find(q)).toMatchObject({ status: 'ok', synced: true });
    expect(ncm.fetchLyric.mock.calls).toEqual([['空'], ['有']]);
  });
  it('没匹配上、纯音乐 → none,十分钟内不重查', async () => {
    const { svc, ncm, store, pass } = make([]);
    expect((await svc.find(q)).status).toBe('none');
    await svc.find(q);
    expect(ncm.searchSongs).toHaveBeenCalledTimes(1);
    expect(store.size).toBe(0);
    pass(10 * 60_000);
    await svc.find(q);
    expect(ncm.searchSongs).toHaveBeenCalledTimes(2);
    expect((await make(undefined, lyr({ none: true })).svc.find(q)).status).toBe('none');
  });
  it('登录失效短暂记住;重新登录后立即可重取', async () => {
    const { svc, ncm } = make();
    ncm.searchSongs.mockRejectedValueOnce(new NcmError('auth'));
    expect((await svc.find(q)).status).toBe('auth');
    expect((await svc.find(q)).status).toBe('auth');
    await svc.login();
    expect((await svc.find(q)).status).toBe('ok');
  });
});
