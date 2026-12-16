import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { calendarToCron, cronToCalendar, CronSubsetError, describeCron } from '../src/adapters/launchd-cron.js';
import { LaunchdAdapter, parseDisabled, parsePrint, tailFile, type ExecFn } from '../src/adapters/launchd.js';
import { LaunchdService, previewCron, SELF_LABEL } from '../src/services/launchd.js';
import { Storage } from '../src/storage/db.js';

const fx = (n: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'launchd', n), 'utf8');

// 本机真实 plist 的 StartCalendarInterval(2026-12-16 取样)
const HOURLY = Array.from({ length: 13 }, (_, i) => ({ Hour: 9 + i, Minute: 30 }));
const SNACK = [1, 2, 3, 4, 5].flatMap((Weekday) => [11, 13, 15, 17, 19].map((Hour) => ({ Weekday, Hour, Minute: 0 })));

describe('cron 子集 ⇄ StartCalendarInterval', () => {
  it('还原本机真实 plist:单字典 / 13 条每小时 / 25 条工作日多时刻', () => {
    expect(calendarToCron({ Hour: 10, Minute: 0 })).toBe('0 10 * * *');
    expect(calendarToCron(HOURLY)).toBe('30 9-21 * * *');
    expect(calendarToCron(SNACK)).toBe('0 11,13,15,17,19 * * 1-5');
  });

  it('展开与还原互逆,条数等于各字段笛卡尔积', () => {
    for (const expr of ['30 9-21 * * *', '0 11,13,15,17,19 * * 1-5', '0 9 * * 1-5', '15 8 1,15 * *', '0 18 * * 5']) {
      const entries = cronToCalendar(expr);
      expect(calendarToCron(entries)).toBe(expr);
    }
    expect(cronToCalendar('30 9-21 * * *')).toHaveLength(13);
    expect(cronToCalendar('0 11,13,15,17,19 * * 1-5')).toHaveLength(25);
    expect(cronToCalendar('0 10 * * *')).toEqual([{ Minute: 0, Hour: 10 }]);
  });

  it('不是笛卡尔积的组合、键不一致、非整数 → 还原不了,返回 null(界面只读)', () => {
    expect(calendarToCron([{ Hour: 9, Minute: 0 }, { Hour: 10, Minute: 30 }])).toBeNull();
    expect(calendarToCron([{ Hour: 9, Minute: 0 }, { Minute: 30 }])).toBeNull();
    expect(calendarToCron({ Hour: 'x' })).toBeNull();
    expect(calendarToCron([])).toBeNull();
  });

  it('周日 7 归一成 0', () => {
    expect(calendarToCron([{ Weekday: 7, Hour: 9, Minute: 0 }])).toBe('0 9 * * 0');
    expect(cronToCalendar('0 9 * * 7')).toEqual([{ Minute: 0, Hour: 9, Weekday: 0 }]);
  });

  it('编辑约束:分钟 * 或 */N、超 200 条、日与周同时限定、语法错误 → 拒绝', () => {
    expect(() => cronToCalendar('* 9 * * *')).toThrow(/分钟不能是/);
    expect(() => cronToCalendar('*/5 * * * *')).toThrow(/分钟不能是/);
    expect(() => cronToCalendar('0,30 * * * *')).not.toThrow(); // 48 条,不超限
    expect(cronToCalendar('0-59/5 * * * *')).toHaveLength(12); // 省略 Hour = 每小时,12 条即可
    expect(() => cronToCalendar('0-59/5 0-23 * * *')).toThrow(/超过 200/);
    expect(() => cronToCalendar('0 9 1 * 1')).toThrow(/同时限定/);
    expect(() => cronToCalendar('0 9 * *')).toThrow(CronSubsetError);
    expect(() => cronToCalendar('0 25 * * *')).toThrow(/超出范围/);
  });

  it('摘要:工作日每天 13 个时刻、写入 65 条', () => {
    const d = describeCron('0 9-21 * * 1-5');
    expect(d.summary).toBe('工作日 · 每天 13 个时刻(写入 plist 共 65 条)');
    expect(d.ticks[0]).toBe('09:00');
    expect(d.entries).toBe(65);
    expect(describeCron('0 10 * * *').summary).toBe('每天 · 1 个时刻');
  });
});

describe('launchctl 输出解析(格式无官方契约,只在 adapter 里解析)', () => {
  it('定时任务:未运行、运行 3 次、上次退出 0', () => {
    expect(parsePrint(fx('print-timer.txt'))).toEqual({ loaded: true, running: false, pid: null, runs: 3, lastExit: 0, lastSignal: null });
  });

  it('常驻任务:运行中带 PID,上次被 SIGTERM 终止', () => {
    const r = parsePrint(fx('print-daemon.txt'));
    expect(r.running).toBe(true);
    expect(r.pid).toBe(86706);
    expect(r.lastSignal).toBe('Terminated: 15');
  });

  it('print-disabled:新旧两种写法都认', () => {
    const s = parseDisabled('disabled services = {\n\t\t"com.a" => enabled\n\t\t"com.b" => disabled\n\t\t"com.c" => true\n\t\t"com.d" => false\n\t}');
    expect([...s].sort()).toEqual(['com.b', 'com.c']);
  });

  it('tailFile:只取末尾 N 行;不存在的文件 exists=false', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ld-log-')), 'a.log');
    fs.writeFileSync(f, Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n') + '\n');
    const t = tailFile(f, 200)!;
    expect(t.text.split('\n')).toHaveLength(200);
    expect(t.text.endsWith('line 299')).toBe(true);
    expect(tailFile(f + '.nope')!.exists).toBe(false);
  });
});

/** 沙盒:临时 LaunchAgents 目录 + 打桩的 plutil / launchctl,记录每一次调用 */
function sandbox(opts: { loaded?: Set<string>; disabled?: Set<string> } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-agents-'));
  const backupDir = path.join(dir, '..', path.basename(dir) + '-bak');
  const plists = new Map<string, Record<string, unknown>>();
  const loaded = opts.loaded ?? new Set<string>();
  const disabled = opts.disabled ?? new Set<string>();
  const calls: string[][] = [];
  const write = (label: string, d: Record<string, unknown>) => {
    const p = path.join(dir, `${label}.plist`);
    plists.set(p, { Label: label, ...d });
    fs.writeFileSync(p, 'x');
  };
  const exec: ExecFn = async (file, args) => {
    calls.push([file, ...args]);
    if (file === 'plutil' && args[0] === '-convert') return { stdout: JSON.stringify(plists.get(args[4]!)), stderr: '' };
    if (file === 'plutil' && args[0] === '-replace') {
      const p = args[4]!;
      plists.set(p, { ...plists.get(p), [args[1]!]: JSON.parse(args[3]!) });
      fs.writeFileSync(p, 'changed'); // 改 mtime 以外再改大小,确保缓存失效
      return { stdout: '', stderr: '' };
    }
    if (file === 'plutil') return { stdout: '', stderr: '' };
    if (args[0] === 'print-disabled') return { stdout: [...disabled].map((l) => `"${l}" => disabled`).join('\n'), stderr: '' };
    const label = (args.at(-1) ?? '').split('/').pop()!;
    if (args[0] === 'print') {
      if (!loaded.has(label)) throw Object.assign(new Error('exit 113'), { stderr: 'Could not find service' });
      return { stdout: fx('print-timer.txt'), stderr: '' };
    }
    if (args[0] === 'bootout') loaded.delete(label);
    if (args[0] === 'bootstrap') loaded.add(String(plists.get(args[2]!)?.Label));
    if (args[0] === 'disable') disabled.add(label);
    if (args[0] === 'enable') disabled.delete(label);
    return { stdout: '', stderr: '' };
  };
  const storage = new Storage(fs.mkdtempSync(path.join(os.tmpdir(), 'ld-db-')));
  const svc = new LaunchdService(new LaunchdAdapter({ agentsDir: dir, backupDir, uid: 501, exec }), storage, 'lilith');
  return { dir, backupDir, write, calls, svc, plists, loaded, disabled };
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('LaunchdService:范围与安全边界', () => {
  it('只列 label 含匹配词的任务,永远排除 com.xuanji.backend', async () => {
    const sb = sandbox({ loaded: new Set(['com.lilith.a', SELF_LABEL]) });
    sb.write('com.lilith.a', { StartCalendarInterval: { Hour: 10, Minute: 0 }, ProgramArguments: ['/bin/bash', 'a.sh'] });
    sb.write('com.google.keystone', { KeepAlive: true });
    sb.write(SELF_LABEL, { KeepAlive: true, ProgramArguments: ['node'] });
    const jobs = await sb.svc.list();
    expect(jobs.map((j) => j.label)).toEqual(['com.lilith.a']);
    expect(jobs[0]).toMatchObject({ name: 'a', kind: 'cron', cron: '0 10 * * *', on: true, program: '/bin/bash a.sh' });
    expect(jobs[0]!.nextRunAt).toBeGreaterThan(Date.now());
  });

  it('范围外 label 的写操作一律拒绝,不发任何 launchctl 写命令', async () => {
    const sb = sandbox({ loaded: new Set([SELF_LABEL]) });
    sb.write(SELF_LABEL, { KeepAlive: true });
    await expect(sb.svc.setEnabled(SELF_LABEL, false)).rejects.toThrow(/不在管理范围/);
    await expect(sb.svc.kickstart(SELF_LABEL, true)).rejects.toThrow(/不在管理范围/);
    expect(sb.calls.some((c) => ['bootout', 'disable', 'kickstart'].includes(c[1]!))).toBe(false);
  });

  it('关闭 = bootout + disable;开启 = enable + bootstrap;未加载 / 已禁用即为关', async () => {
    const sb = sandbox({ loaded: new Set(['com.lilith.a']) });
    sb.write('com.lilith.a', { StartCalendarInterval: { Hour: 10, Minute: 0 } });
    await sb.svc.setEnabled('com.lilith.a', false);
    expect((await sb.svc.list())[0]!.on).toBe(false);
    expect(sb.calls.filter((c) => c[0] === 'launchctl').map((c) => c[1])).toContain('disable');
    await sb.svc.setEnabled('com.lilith.a', true);
    expect((await sb.svc.list())[0]!.on).toBe(true);
    expect(sb.calls.find((c) => c[1] === 'bootstrap')).toEqual(['launchctl', 'bootstrap', 'gui/501', path.join(sb.dir, 'com.lilith.a.plist')]);
  });

  it('改执行时间:先备份,再 plutil 原地替换 StartCalendarInterval,已加载的重新加载', async () => {
    const sb = sandbox({ loaded: new Set(['com.lilith.h']) });
    sb.write('com.lilith.h', { StartCalendarInterval: HOURLY, ProgramArguments: ['/bin/bash', 'h.sh'] });
    const { backup } = await sb.svc.setSchedule('com.lilith.h', '0 9-21 * * 1-5');
    expect(fs.existsSync(backup)).toBe(true);
    const replace = sb.calls.find((c) => c[1] === '-replace')!;
    expect(replace.slice(0, 3)).toEqual(['plutil', '-replace', 'StartCalendarInterval']);
    expect(JSON.parse(replace[4]!)).toHaveLength(65);
    const order = sb.calls.filter((c) => c[0] === 'launchctl' && ['bootout', 'bootstrap'].includes(c[1]!)).map((c) => c[1]);
    expect(order).toEqual(['bootout', 'bootstrap']);
    expect((await sb.svc.list())[0]!.cron).toBe('0 9-21 * * 1-5');
  });

  it('改执行时间:不合约束时文件一个字节都不动;常驻任务没有执行时间', async () => {
    const sb = sandbox();
    sb.write('com.lilith.h', { StartCalendarInterval: HOURLY });
    sb.write('com.lilith.d', { KeepAlive: true });
    await expect(sb.svc.setSchedule('com.lilith.h', '*/5 * * * *')).rejects.toThrow(/分钟不能是/);
    await expect(sb.svc.setSchedule('com.lilith.d', '0 9 * * *')).rejects.toThrow(/常驻/);
    expect(sb.calls.some((c) => c[1] === '-replace')).toBe(false);
    expect(fs.existsSync(sb.backupDir)).toBe(false);
  });

  it('改执行时间:未加载(已关闭)的任务只改文件,不偷偷加载', async () => {
    const sb = sandbox({ disabled: new Set(['com.lilith.s']) });
    sb.write('com.lilith.s', { StartCalendarInterval: SNACK });
    await sb.svc.setSchedule('com.lilith.s', '0 12 * * 1-5');
    expect(sb.calls.some((c) => c[1] === 'bootstrap')).toBe(false);
    expect((await sb.svc.list())[0]).toMatchObject({ on: false, cron: '0 12 * * 1-5' });
  });

  it('显示名:只存璇玑库,不碰 plist;空串 = 清除', async () => {
    const sb = sandbox();
    sb.write('com.lilith.a', { KeepAlive: true });
    await sb.svc.setAlias('com.lilith.a', '  PGame 用量看板  ');
    expect((await sb.svc.list())[0]!.alias).toBe('PGame 用量看板');
    await sb.svc.setAlias('com.lilith.a', '');
    expect((await sb.svc.list())[0]!.alias).toBeNull();
    expect(sb.calls.some((c) => c[1] === '-replace')).toBe(false);
  });

  it('无法还原成 cron 的日历 / StartInterval:cron=null 并给出人话说明', async () => {
    const sb = sandbox();
    sb.write('com.lilith.x', { StartCalendarInterval: [{ Hour: 9, Minute: 0 }, { Hour: 10, Minute: 30 }] });
    sb.write('com.lilith.y', { StartInterval: 300 });
    const jobs = await sb.svc.list();
    expect(jobs.find((j) => j.label === 'com.lilith.x')).toMatchObject({ cron: null, scheduleText: '时间组合无法用 cron 表示' });
    expect(jobs.find((j) => j.label === 'com.lilith.y')).toMatchObject({ cron: null, scheduleText: '每 300 秒' });
  });
});

describe('previewCron(执行时间输入框实时预览)', () => {
  it('launchd 目标附加编辑约束,璇玑目标只要 croner 认', () => {
    const l = previewCron('0 9-21 * * 1-5', 'launchd');
    expect(l.ok && l.entries).toBe(65);
    expect(previewCron('*/5 * * * *', 'launchd')).toMatchObject({ ok: false });
    const x = previewCron('*/5 * * * *', 'xuanji');
    expect(x.ok).toBe(true);
    expect(previewCron('nope', 'xuanji')).toMatchObject({ ok: false });
  });
});
