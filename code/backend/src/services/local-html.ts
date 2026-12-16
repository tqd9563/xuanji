import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * 「回答里的本地 HTML 路径点了在浏览器打开」的后端兜底:浏览器禁止 http 页面打开 file://,
 * 前端把路径交过来,由后端 `open <路径>` 用系统默认浏览器打开。
 * 只放行真实存在的 .html/.htm 文件,其他一律拒绝——`open` 对可执行文件、.app、.command
 * 等会直接运行,不能把任意路径交给它。
 */
export type LocalHtmlResult = { ok: true; path: string } | { ok: false; status: 400 | 404; error: string };

export function resolveLocalHtml(raw: unknown, home = os.homedir()): LocalHtmlResult {
  let p = String(raw ?? '').trim();
  if (/^file:/i.test(p)) {
    p = p.replace(/^file:(\/\/)?/i, '');
    try {
      p = decodeURIComponent(p);
    } catch {
      /* 非法编码按原样处理 */
    }
  }
  if (p === '~' || p.startsWith('~/')) p = path.join(home, p.slice(1));
  if (!path.isAbsolute(p)) return { ok: false, status: 400, error: '需要绝对路径' };
  p = path.normalize(p);
  if (!/\.html?$/i.test(p)) return { ok: false, status: 400, error: '只允许打开 .html/.htm 文件' };
  let st: fs.Stats;
  try {
    st = fs.statSync(p); // 跟随软链:目标若不是普通文件(如目录)照样拒绝
  } catch {
    return { ok: false, status: 404, error: `文件不存在: ${p}` };
  }
  if (!st.isFile()) return { ok: false, status: 400, error: '不是普通文件' };
  return { ok: true, path: p };
}
