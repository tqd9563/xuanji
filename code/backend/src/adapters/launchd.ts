/**
 * launchd 适配器 —— 读 ~/Library/LaunchAgents 下的 plist 与 `launchctl print` 的运行态,并执行开关 / 改时间 / 立即运行。
 * 铁律 2 例外⑤(2026-12-16 用户批准):写的是 ~/Library/LaunchAgents 而不是 ~/.claude;
 * 范围过滤与 com.xuanji.backend 排除在 service 层做,这里只负责「怎么读、怎么写」。
 *
 * `launchctl print` 的文本格式没有官方契约,解析只在本文件里,换系统版本要改也只改这里。
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { CalendarEntry } from './launchd-cron.js';

export type ExecFn = (
  file: string,
  args: string[],
  opts: { timeout: number },
) => Promise<{ stdout: string; stderr: string }>;

const defaultExec: ExecFn = promisify(execFile) as unknown as ExecFn;

export interface LaunchdPlist {
  label: string;
  plistPath: string;
  programArgs: string[];
  cwd: string | null;
  outPath: string | null;
  errPath: string | null;
  keepAlive: boolean;
  /** StartCalendarInterval 原样(字典或字典数组) */
  calendar: unknown;
  startInterval: number | null;
  runAtLoad: boolean;
}

export interface LaunchdRuntime {
  /** 已加载进 gui/<uid> 域 */
  loaded: boolean;
  running: boolean;
  pid: number | null;
  /** 自本次加载以来的运行次数 */
  runs: number | null;
  /** 上次退出码;从未退出为 null */
  lastExit: number | null;
  /** 上次被信号终止,如 "Terminated: 15" */
  lastSignal: string | null;
}

export interface LogTail {
  path: string;
  exists: boolean;
  text: string;
  mtime: number | null;
}

/** 解析 `launchctl print gui/<uid>/<label>` 的顶层键(一个 tab 缩进的那一层) */
export function parsePrint(stdout: string): LaunchdRuntime {
  const kv = new Map<string, string>();
  for (const line of stdout.split('\n')) {
    const m = line.match(/^\t([a-z][a-z ]*?) = (.*)$/);
    if (m) kv.set(m[1]!, m[2]!.trim());
  }
  const num = (v: string | undefined) => (v != null && /^-?\d+$/.test(v) ? Number(v) : null);
  const pid = num(kv.get('pid'));
  return {
    loaded: true,
    running: kv.get('state') === 'running' && pid != null,
    pid,
    runs: num(kv.get('runs')),
    lastExit: num(kv.get('last exit code')),
    lastSignal: kv.get('last terminating signal') ?? null,
  };
}

/** 解析 `launchctl print-disabled gui/<uid>`:新系统写 enabled/disabled,旧系统写 false/true(true=禁用) */
export function parseDisabled(stdout: string): Set<string> {
  const out = new Set<string>();
  for (const m of stdout.matchAll(/"([^"]+)" => (\w+)/g)) {
    if (m[2] === 'disabled' || m[2] === 'true') out.add(m[1]!);
  }
  return out;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

export function toPlist(plistPath: string, d: Record<string, unknown>): LaunchdPlist | null {
  const label = str(d.Label);
  if (!label) return null;
  const args = Array.isArray(d.ProgramArguments) ? d.ProgramArguments.filter((a): a is string => typeof a === 'string') : [];
  const program = str(d.Program);
  return {
    label,
    plistPath,
    programArgs: args.length ? args : program ? [program] : [],
    cwd: str(d.WorkingDirectory),
    outPath: str(d.StandardOutPath),
    errPath: str(d.StandardErrorPath),
    // KeepAlive 可以是 true 或条件字典;条件字典同样意味着「由 launchd 保活」
    keepAlive: d.KeepAlive === true || (typeof d.KeepAlive === 'object' && d.KeepAlive !== null),
    calendar: d.StartCalendarInterval ?? null,
    startInterval: typeof d.StartInterval === 'number' ? d.StartInterval : null,
    runAtLoad: d.RunAtLoad === true,
  };
}

/** 读文件末尾最多 maxLines 行(只读最后 64KB,日志再大也不整个读进内存) */
export function tailFile(p: string | null, maxLines = 200): LogTail | null {
  if (!p) return null;
  try {
    const st = fs.statSync(p);
    const size = Math.min(st.size, 64 * 1024);
    const fd = fs.openSync(p, 'r');
    try {
      const buf = Buffer.alloc(size);
      fs.readSync(fd, buf, 0, size, st.size - size);
      let text = buf.toString('utf8');
      if (st.size > size) text = text.slice(text.indexOf('\n') + 1); // 丢掉被截断的半行
      const lines = text.replace(/\n$/, '').split('\n');
      return { path: p, exists: true, text: text.trim() === '' ? '' : lines.slice(-maxLines).join('\n'), mtime: st.mtimeMs };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { path: p, exists: false, text: '', mtime: null };
  }
}

export class LaunchdAdapter {
  private cache = new Map<string, { mtimeMs: number; plist: LaunchdPlist | null }>();

  constructor(
    private opts: {
      agentsDir: string;
      backupDir: string;
      uid?: number;
      exec?: ExecFn;
    },
  ) {}

  private get exec(): ExecFn {
    return this.opts.exec ?? defaultExec;
  }

  private get domain(): string {
    return `gui/${this.opts.uid ?? process.getuid?.() ?? 501}`;
  }

  private target(label: string): string {
    return `${this.domain}/${label}`;
  }

  /** 列出目录下全部 plist(按 mtime 缓存解析结果,轮询时不必每次都起 plutil) */
  async listPlists(): Promise<LaunchdPlist[]> {
    let names: string[];
    try {
      names = fs.readdirSync(this.opts.agentsDir).filter((n) => n.endsWith('.plist'));
    } catch {
      return [];
    }
    const out: LaunchdPlist[] = [];
    for (const n of names) {
      const p = path.join(this.opts.agentsDir, n);
      let mtimeMs: number;
      try {
        mtimeMs = fs.statSync(p).mtimeMs;
      } catch {
        continue;
      }
      const hit = this.cache.get(p);
      if (hit && hit.mtimeMs === mtimeMs) {
        if (hit.plist) out.push(hit.plist);
        continue;
      }
      let plist: LaunchdPlist | null = null;
      try {
        const { stdout } = await this.exec('plutil', ['-convert', 'json', '-o', '-', p], { timeout: 5_000 });
        plist = toPlist(p, JSON.parse(stdout) as Record<string, unknown>);
      } catch {
        plist = null; // 坏文件 / 二进制里有 JSON 表达不了的类型(Date/Data):跳过,不让一个坏文件拖垮列表
      }
      this.cache.set(p, { mtimeMs, plist });
      if (plist) out.push(plist);
    }
    return out;
  }

  async runtime(label: string): Promise<LaunchdRuntime> {
    try {
      const { stdout } = await this.exec('launchctl', ['print', this.target(label)], { timeout: 5_000 });
      return parsePrint(stdout);
    } catch {
      // 113 = Could not find service:未加载(停用中或从未 bootstrap)
      return { loaded: false, running: false, pid: null, runs: null, lastExit: null, lastSignal: null };
    }
  }

  async disabledLabels(): Promise<Set<string>> {
    const { stdout } = await this.exec('launchctl', ['print-disabled', this.domain], { timeout: 5_000 });
    return parseDisabled(stdout);
  }

  /** 开启:解除禁用 + 加载。已加载视为成功 */
  async enable(p: LaunchdPlist): Promise<void> {
    await this.exec('launchctl', ['enable', this.target(p.label)], { timeout: 5_000 });
    if ((await this.runtime(p.label)).loaded) return;
    await this.bootstrap(p);
  }

  /** 关闭:卸载 + 禁用(禁用写进 launchd 的持久库,重启电脑也保持关闭);plist 文件原样保留 */
  async disable(p: LaunchdPlist): Promise<void> {
    await this.bootout(p.label);
    await this.exec('launchctl', ['disable', this.target(p.label)], { timeout: 5_000 });
  }

  async kickstart(label: string, kill = false): Promise<void> {
    await this.exec('launchctl', ['kickstart', ...(kill ? ['-k'] : []), this.target(label)], { timeout: 10_000 });
  }

  /**
   * 改执行时间:先备份 plist,再用 plutil 原地替换 StartCalendarInterval(其余键一个不动),
   * 已加载的任务 bootout + bootstrap 重新加载——launchd 不会自己重读改过的 plist。
   */
  async setCalendar(p: LaunchdPlist, entries: CalendarEntry[]): Promise<{ backup: string }> {
    fs.mkdirSync(this.opts.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = path.join(this.opts.backupDir, `${p.label}.${stamp}.plist`);
    fs.copyFileSync(p.plistPath, backup);
    const value = entries.length === 1 ? entries[0] : entries;
    try {
      await this.exec('plutil', ['-replace', 'StartCalendarInterval', '-json', JSON.stringify(value), p.plistPath], { timeout: 5_000 });
      await this.exec('plutil', ['-lint', p.plistPath], { timeout: 5_000 });
    } catch (e) {
      fs.copyFileSync(backup, p.plistPath); // 写坏了原样还原,不留半截文件
      throw e;
    }
    this.cache.delete(p.plistPath);
    if ((await this.runtime(p.label)).loaded) {
      await this.bootout(p.label);
      await this.bootstrap(p);
    }
    return { backup };
  }

  private async bootout(label: string) {
    try {
      await this.exec('launchctl', ['bootout', this.target(label)], { timeout: 10_000 });
    } catch (e) {
      if ((await this.runtime(label)).loaded) throw e; // 本来就没加载 = 目标已达成
    }
  }

  /** bootout 是异步卸载,紧接着 bootstrap 可能撞上「5: Input/output error」,短暂重试 */
  private async bootstrap(p: LaunchdPlist) {
    let last: unknown;
    for (let i = 0; i < 5; i++) {
      try {
        await this.exec('launchctl', ['bootstrap', this.domain, p.plistPath], { timeout: 10_000 });
        return;
      } catch (e) {
        last = e;
        if ((await this.runtime(p.label)).loaded) return;
        await new Promise((r) => setTimeout(r, 300 * (i + 1)));
      }
    }
    throw last;
  }
}
