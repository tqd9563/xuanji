/**
 * launchd 任务管理(铁律 2 例外⑤):把 adapter 读到的 plist + 运行态拼成界面用的 LaunchdJob,
 * 并守住三条边界——只管 label 含匹配词的任务、永远排除璇玑自己的后端、显示名只存璇玑库不写 plist。
 */
import { Cron } from 'croner';
import { LaunchdAdapter, tailFile, type LaunchdPlist, type LogTail } from '../adapters/launchd.js';
import { calendarToCron, cronToCalendar, CronSubsetError, describeCron } from '../adapters/launchd-cron.js';
import type { Storage } from '../storage/db.js';
import type { LaunchdJob } from '../types.js';

/** 璇玑后端的宿主 label:关掉它 = 关掉璇玑自己,任何范围配置下都不列出、不可操作 */
export const SELF_LABEL = 'com.xuanji.backend';

function shortName(label: string): string {
  return label.replace(/^com\.lilith(games)?\./, '');
}

function nextRun(cron: string | null): number | null {
  if (!cron) return null;
  try {
    // launchd 按本机时区触发,这里同样不指定时区
    return new Cron(cron, { paused: true }).nextRun()?.getTime() ?? null;
  } catch {
    return null;
  }
}

function execMessage(e: unknown): string {
  const err = e as { stderr?: string; message?: string };
  return (err.stderr || err.message || String(e)).trim().split('\n').filter(Boolean).slice(-2).join(' ');
}

export class LaunchdService {
  constructor(
    private adapter: LaunchdAdapter,
    private storage: Storage,
    readonly match: string,
  ) {}

  private inScope(label: string): boolean {
    return label !== SELF_LABEL && label.includes(this.match);
  }

  private async scoped(): Promise<LaunchdPlist[]> {
    return (await this.adapter.listPlists()).filter((p) => this.inScope(p.label));
  }

  /** 按 label 找到范围内的 plist;范围外一律当作不存在,写操作因此到不了别的任务 */
  private async find(label: string): Promise<LaunchdPlist> {
    const p = (await this.scoped()).find((x) => x.label === label);
    if (!p) throw new Error(`不在管理范围内或不存在:${label}`);
    return p;
  }

  async list(): Promise<LaunchdJob[]> {
    const plists = await this.scoped();
    const [disabled, runtimes] = await Promise.all([
      this.adapter.disabledLabels(),
      Promise.all(plists.map((p) => this.adapter.runtime(p.label))),
    ]);
    const aliases = this.storage.launchdAliases();
    return plists.map((p, i) => {
      const rt = runtimes[i]!;
      const cron = p.calendar ? calendarToCron(p.calendar) : null;
      const kind: LaunchdJob['kind'] = p.keepAlive ? 'daemon' : 'cron';
      const on = rt.loaded && !disabled.has(p.label);
      return {
        label: p.label,
        name: shortName(p.label),
        alias: aliases.get(p.label) ?? null,
        kind,
        cron,
        scheduleText: cron
          ? null
          : p.calendar
            ? '时间组合无法用 cron 表示'
            : p.startInterval
              ? `每 ${p.startInterval} 秒`
              : kind === 'daemon'
                ? null
                : p.runAtLoad
                  ? '仅登录时运行'
                  : '按需启动',
        on,
        loaded: rt.loaded,
        running: rt.running,
        pid: rt.pid,
        runs: rt.runs,
        lastExit: rt.lastExit,
        lastSignal: rt.lastSignal,
        nextRunAt: on && kind === 'cron' ? nextRun(cron) : null,
        program: p.programArgs.join(' '),
        cwd: p.cwd,
        plistPath: p.plistPath,
        outPath: p.outPath,
        errPath: p.errPath,
      };
    });
  }

  async logs(label: string): Promise<{ out: LogTail | null; err: LogTail | null }> {
    const p = await this.find(label);
    const out = tailFile(p.outPath);
    return { out, err: p.errPath === p.outPath ? out : tailFile(p.errPath) };
  }

  async setEnabled(label: string, enable: boolean): Promise<void> {
    const p = await this.find(label);
    try {
      if (enable) await this.adapter.enable(p);
      else await this.adapter.disable(p);
    } catch (e) {
      throw new Error(`launchctl ${enable ? '开启' : '关闭'}失败:${execMessage(e)}`);
    }
  }

  async kickstart(label: string, restart: boolean): Promise<void> {
    const p = await this.find(label);
    try {
      await this.adapter.kickstart(p.label, restart);
    } catch (e) {
      throw new Error(`launchctl kickstart 失败:${execMessage(e)}(任务关闭时不能立即运行)`);
    }
  }

  async setSchedule(label: string, cron: string): Promise<{ backup: string }> {
    const p = await this.find(label);
    if (p.keepAlive) throw new Error('常驻任务没有执行时间');
    const entries = cronToCalendar(cron); // 不合约束直接抛 CronSubsetError,文件一个字节都不动
    try {
      return await this.adapter.setCalendar(p, entries);
    } catch (e) {
      throw new Error(`改写 plist 失败:${execMessage(e)}`);
    }
  }

  async setAlias(label: string, alias: string | null): Promise<void> {
    await this.find(label);
    const v = alias?.trim() || null;
    this.storage.setLaunchdAlias(label, v);
  }
}

/** 执行时间输入框的实时预览;target=launchd 时附加 launchd 的编辑约束 */
export function previewCron(
  expr: string,
  target: 'launchd' | 'xuanji',
): { ok: true; summary: string; ticks: string[]; entries: number; nextRunAt: number | null } | { ok: false; error: string } {
  try {
    if (target === 'launchd') cronToCalendar(expr);
    let nextRunAt: number | null;
    try {
      nextRunAt =
        new Cron(expr.trim(), { paused: true, ...(target === 'xuanji' ? { timezone: 'Asia/Shanghai' } : {}) }).nextRun()?.getTime() ?? null;
    } catch (e) {
      return { ok: false, error: `cron 表达式不合法:${e instanceof Error ? e.message : String(e)}` };
    }
    let d: { summary: string; ticks: string[]; entries: number } = { summary: '', ticks: [], entries: 0 };
    try {
      d = describeCron(expr);
    } catch {
      /* croner 认、子集解析不认的写法(如 L / 名称):不给摘要,只给下次时间 */
    }
    return { ok: true, ...d, nextRunAt };
  } catch (e) {
    if (e instanceof CronSubsetError) return { ok: false, error: e.message };
    throw e;
  }
}
