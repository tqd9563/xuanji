/**
 * macOS「正在播放」—— 经系统私有框架 MediaRemote 只读读取(与控制中心那张卡片同源)。
 * 用系统自带的 osascript 承载,不编译也不分发二进制;起一次约 0.26s CPU,所以常驻一个进程
 * 每秒读一次(实测约 0.5% 单核),内容变了才往 stdout 写一行 JSON。
 * 后端被强杀时收不到通知,脚本靠「父进程变了」自行退出,不留孤儿。
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface RawNowPlaying {
  app: string | null;
  playing: boolean;
  title: string | null;
  artist: string | null;
  album: string | null;
}

/** 每轮套一个 NSAutoreleasePool:读到的字典里带封面图,不及时释放会随时间堆积 */
export const WATCH_SCRIPT = `
ObjC.import('Foundation'); ObjC.import('unistd');
function run(argv) {
  const gap = Number(argv[0]) || 1, max = Number(argv[1]) || Infinity;
  $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/MediaRemote.framework/').load;
  const R = $.NSClassFromString('MRNowPlayingRequest');
  const out = $.NSFileHandle.fileHandleWithStandardOutput;
  const parent = $.getppid();
  const str = (v) => { const s = ObjC.unwrap(v); return typeof s === 'string' && s ? s : null; };
  const read = () => {
    const item = R.localNowPlayingItem;
    if (item.isNil()) return null;
    const info = item.nowPlayingInfo;
    if (info.isNil()) return null;
    const get = (k) => str(info.valueForKey('kMRMediaRemoteNowPlayingInfo' + k));
    return { app: str(R.localNowPlayingPlayerPath.client.bundleIdentifier), playing: !!R.localIsPlaying, title: get('Title'), artist: get('Artist'), album: get('Album') };
  };
  let last;
  for (let n = 0; n < max && $.getppid() === parent; n++) {
    let line;
    try { line = JSON.stringify(read()); } catch (e) { line = 'null'; }
    if (line !== last) { last = line; out.writeData($(line + '\\n').dataUsingEncoding(4)); }
    $.NSThread.sleepForTimeInterval(gap);
  }
}`;

/** 一行输出 → 播放信息;null = 当前没有播放源;undefined = 不认识的行,忽略 */
export function parseNowPlayingLine(line: string): RawNowPlaying | null | undefined {
  let d: Record<string, unknown> | null;
  try {
    d = JSON.parse(line) as Record<string, unknown> | null;
  } catch {
    return undefined;
  }
  if (d === null) return null;
  if (typeof d !== 'object' || typeof d.playing !== 'boolean') return undefined;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return { app: str(d.app), playing: d.playing, title: str(d.title), artist: str(d.artist), album: str(d.album) };
}

/** 开始读取;返回停止函数。onExit 只在进程自行退出(而非被停止)时触发 */
export function watchNowPlaying(onChange: (v: RawNowPlaying | null) => void, onExit: () => void): () => void {
  let stopped = false;
  let ended = false;
  const end = () => {
    if (stopped || ended) return;
    ended = true;
    onExit();
  };
  const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', WATCH_SCRIPT], { stdio: ['ignore', 'pipe', 'ignore'] });
  child.on('error', end);
  child.on('exit', end);
  createInterface({ input: child.stdout }).on('line', (l) => {
    const v = parseNowPlayingLine(l);
    if (!stopped && v !== undefined) onChange(v);
  });
  return () => {
    stopped = true;
    child.kill();
  };
}
