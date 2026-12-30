import { describe, expect, it } from 'vitest';
import type { LyricLine } from '@/api/types';
import { lineAt, positionAt, type LiveSong } from './lyrics';

const song = (o: Partial<LiveSong> = {}): LiveSong => ({ title: 't', artist: null, album: null, playing: true, duration: 100, position: { sec: 10, rate: 1 }, at: 1000, ...o });
const lines = [1, 5, 9].map((t): LyricLine => ({ t, text: String(t), trans: null, roma: null }));

describe('歌词计时', () => {
  it('从收到应答的时刻往后推算;速率 0 时停住;没有位置时为 null', () => {
    expect(positionAt(song(), 3500)).toBe(12.5);
    expect(positionAt(song({ position: { sec: 10, rate: 0 } }), 99_000)).toBe(10);
    expect(positionAt(song({ position: null }), 3500)).toBeNull();
  });
  it('当前句:第一句前为 -1,恰好到点即算,最后一句保持', () => {
    expect([0, 1, 4.99, 5, 50].map((s) => lineAt(lines, s))).toEqual([-1, 0, 0, 1, 2]);
    expect(lineAt([], 3)).toBe(-1);
  });
});
