/**
 * 网易云官方 CLI(ncm-cli)—— 搜歌、取歌词、查登录;唯一的写操作是加 / 取消红心,只由用户点击触发。
 * 它装在璇玑所用的那份 Node 的全局目录里,且入口是 `env node` 脚本;launchd 环境的 PATH 不可靠,
 * 故直接用当前 Node 执行它,不依赖 PATH。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const BIN = path.join(path.dirname(process.execPath), 'ncm-cli');

export interface NcmSong {
  /** 加密 id,取歌词用 */
  id: string;
  name: string;
  artists: string[];
  /** 秒 */
  duration: number;
  /** 明文数字 id */
  originalId: number;
  album: string;
  liked: boolean | null;
}

export interface NcmLyric {
  lyric: string;
  trans: string;
  roma: string;
  /** 无时间轴的纯文本 */
  text: string;
  none: boolean;
}

/** missing = 没装或没配 API Key;auth = 登录失效;error = 其它(网络、限流、超时) */
export type NcmFailure = 'missing' | 'auth' | 'error';
export class NcmError extends Error {
  constructor(readonly kind: NcmFailure) {
    super(`ncm-cli: ${kind}`);
  }
}

export type NcmExec = (args: string[]) => Promise<string>;

const defaultExec: NcmExec = async (args) => {
  if (!fs.existsSync(BIN)) throw new NcmError('missing');
  try {
    return (await run(process.execPath, [BIN, ...args], { timeout: 20_000, maxBuffer: 16 * 1024 * 1024 })).stdout;
  } catch (e) {
    // 出错时说明文字可能在 stdout 或 stderr 上,交给上层按内容归类
    const { stdout = '', stderr = '' } = e as { stdout?: string; stderr?: string };
    return `${stdout}\n${stderr}`;
  }
};

/** CLI 要求查询类命令附带用户意图说明 */
const INTENT = ['--userInput', '获取正在播放歌曲的歌词'];

export function classifyFailure(out: string): NcmFailure {
  if (/API key 未设置/i.test(out)) return 'missing';
  if (/未登录|请先登录|未授权|登录(已)?(过期|失效)|重新登录/.test(out)) return 'auth';
  return 'error';
}

type Obj = Record<string, unknown>;

function dataOf(out: string): Obj {
  let d: Obj;
  try {
    d = JSON.parse(out) as Obj;
  } catch {
    throw new NcmError(classifyFailure(out));
  }
  if (d?.code !== 200 || !d.data || typeof d.data !== 'object') throw new NcmError(classifyFailure(out));
  return d.data as Obj;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export async function searchSongs(keyword: string, exec: NcmExec = defaultExec): Promise<NcmSong[]> {
  const { records } = dataOf(await exec(['search', 'song', '--keyword', keyword, ...INTENT]));
  if (!Array.isArray(records)) return [];
  return (records as Obj[]).flatMap((r) => {
    const artists = (Array.isArray(r.fullArtists) ? r.fullArtists : Array.isArray(r.artists) ? r.artists : []) as Obj[];
    if (!str(r.id) || !str(r.name)) return [];
    return [{ id: str(r.id), name: str(r.name), artists: artists.map((a) => str(a?.name)).filter(Boolean), duration: Number(r.duration) / 1000 || 0, originalId: Number(r.originalId) || 0, album: str((r.album as Obj | null)?.name), liked: typeof r.liked === 'boolean' ? r.liked : null }];
  });
}

export async function fetchLyric(id: string, exec: NcmExec = defaultExec): Promise<NcmLyric> {
  const d = dataOf(await exec(['song', 'lyric', '--songId', id, ...INTENT]));
  return { lyric: str(d.lyric), trans: str(d.transLyric), roma: str(d.romalrc), text: str(d.txtLyric), none: d.noLyric === true || d.pureMusic === true };
}

/** true = 明确成功;false = 输出看不出成败,由调用方回读确认 */
export async function setSongLiked(id: string, on: boolean, exec: NcmExec = defaultExec): Promise<boolean> {
  const out = await exec(['song', on ? 'like' : 'dislike', '--songId', id, '--userInput', on ? '红心正在播放的歌曲' : '取消红心正在播放的歌曲']);
  try {
    const d = JSON.parse(out) as Obj;
    return d.code === 200 || d.success === true;
  } catch {
    return false;
  }
}

export async function checkLogin(exec: NcmExec = defaultExec): Promise<'ok' | NcmFailure> {
  try {
    const out = await exec(['login', '--check']);
    try {
      return (JSON.parse(out) as Obj).success === true ? 'ok' : 'auth';
    } catch {
      return classifyFailure(out);
    }
  } catch (e) {
    return e instanceof NcmError ? e.kind : 'error';
  }
}
