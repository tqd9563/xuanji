import { describe, expect, it } from 'vitest';
import type { LaunchdJob, ScheduledJob } from '@/api/types';
import { fmtNext, ldRow, sortRows, xjEnded, xjRow } from './crons';

const NOW = new Date(2026, 11, 16, 11, 24).getTime(); // 2026-12-16 周三 11:24
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

const xj = (p: Partial<ScheduledJob>): ScheduledJob => ({
  id: 'x', kind: 'cron', name: '每日晨报', prompt: 'p', cwd: '~/scratch', model: 'sonnet', permissionMode: 'default',
  maxBudgetUsd: 50, runAt: null, cronExpr: '0 10 * * *', status: 'pending', consecutiveFailures: 0, resultSessionId: null,
  lastError: null, createdAt: 0, updatedAt: 0, nextRunAt: at(17, 10), notifyBot: 'none', ...p,
});
const ld = (p: Partial<LaunchdJob>): LaunchdJob => ({
  label: 'com.lilith.xiezhi-hourly', name: 'xiezhi-hourly', alias: null, kind: 'cron', cron: '30 9-21 * * *', scheduleText: null,
  on: true, loaded: true, running: false, pid: null, runs: 5, lastExit: 0, lastSignal: null, nextRunAt: at(16, 11, 30),
  program: '/bin/bash hourly.sh', cwd: null, plistPath: '/p', outPath: null, errPath: null, ...p,
});

describe('状态收敛:开关管开关,胶囊只报例外', () => {
  it('健康的周期任务没有胶囊,时间列写下次触发', () => {
    const r = xjRow(xj({}), NOW);
    expect(r).toMatchObject({ on: true, pill: null, clock: '0 10 * * *', rel: '下次 明天 10:00' });
  });

  it('暂停 = 开关关,不出胶囊', () => {
    expect(xjRow(xj({ status: 'paused' }), NOW)).toMatchObject({ on: false, pill: null, rel: '不会触发' });
  });

  it('熔断 = 开关自动关 + 失败胶囊 + 写明原因', () => {
    const r = xjRow(xj({ status: 'fused', consecutiveFailures: 3 }), NOW);
    expect(r).toMatchObject({ on: false, rel: '连续 3 次失败,已自动关闭' });
    expect(r.pill?.txt).toBe('失败');
  });

  it('周期任务上一期失败但还没熔断:开着 + 失败胶囊', () => {
    const r = xjRow(xj({ consecutiveFailures: 1 }), NOW);
    expect(r.on).toBe(true);
    expect(r.pill?.txt).toBe('失败');
  });

  it('运行中 / 需审批', () => {
    expect(xjRow(xj({ status: 'running' }), NOW).pill?.txt).toBe('运行中');
    expect(xjRow(xj({ status: 'blocked' }), NOW).pill?.txt).toBe('需审批');
  });

  it('一次性任务:终态与「关着且过了宽限期」都算已结束,带结果胶囊', () => {
    const once = (p: Partial<ScheduledJob>) => xj({ kind: 'once', cronExpr: null, runAt: at(10, 20, 11), ...p });
    expect(xjRow(once({ status: 'done' }), NOW)).toMatchObject({ ended: true, clock: '12/10 20:11', rel: '' });
    expect(xjRow(once({ status: 'missed' }), NOW).pill?.txt).toBe('已错过');
    expect(xjEnded(once({ status: 'paused' }), NOW)).toBe(true);
    // 关着但执行时间还没到:仍在主列表,能再打开
    expect(xjRow(once({ status: 'paused', runAt: at(16, 20) }), NOW)).toMatchObject({ ended: false, on: false, rel: '不会执行' });
  });
});

describe('launchd 行', () => {
  it('显示名优先,原名留作小字', () => {
    expect(ldRow(ld({ alias: '獬豸 · 每小时汇总' }), NOW)).toMatchObject({ name: '獬豸 · 每小时汇总', orig: 'xiezhi-hourly' });
    expect(ldRow(ld({}), NOW)).toMatchObject({ name: 'xiezhi-hourly', orig: null, rel: '下次 今天 11:30' });
  });

  it('定时任务上次非零退出 = 失败;关闭 = 不会触发', () => {
    expect(ldRow(ld({ lastExit: 1 }), NOW).pill?.txt).toBe('失败');
    expect(ldRow(ld({ on: false, loaded: false }), NOW)).toMatchObject({ pill: null, rel: '不会触发' });
  });

  it('常驻:运行中显示 PID 不出胶囊;开着却没在跑 = 失败', () => {
    const d = (p: Partial<LaunchdJob>) => ld({ kind: 'daemon', cron: null, nextRunAt: null, ...p });
    expect(ldRow(d({ running: true, pid: 61799 }), NOW)).toMatchObject({ pill: null, clock: 'PID 61799', rel: '常驻' });
    expect(ldRow(d({ running: false, lastExit: 1 }), NOW)).toMatchObject({ clock: '退出码 1', rel: '节流重启中' });
    expect(ldRow(d({ on: false }), NOW)).toMatchObject({ pill: null, rel: '已停止' });
  });

  it('还原不了 cron 的时间:时钟位显示人话', () => {
    expect(ldRow(ld({ cron: null, scheduleText: '每 300 秒', nextRunAt: null }), NOW).clock).toBe('每 300 秒');
  });
});

describe('排序', () => {
  it('例外置顶 → 开着按下次触发升序(常驻在定时之后)→ 关着垫底;不分来源', () => {
    const rows = sortRows([
      ldRow(ld({ label: 'off', name: 'off', on: false }), NOW),
      ldRow(ld({ label: 'd', name: 'd', kind: 'daemon', running: true, pid: 1, nextRunAt: null }), NOW),
      xjRow(xj({ id: 'tmr' }), NOW),
      ldRow(ld({ label: 'soon', name: 'soon' }), NOW),
      xjRow(xj({ id: 'run', name: 'run', status: 'running' }), NOW),
    ]);
    expect(rows.map((r) => r.key)).toEqual(['xj:run', 'ld:soon', 'xj:tmr', 'ld:d', 'ld:off']);
  });
});

describe('fmtNext', () => {
  it('今天 / 明天 / 日期 + 周几', () => {
    expect(fmtNext(at(16, 17), NOW)).toBe('今天 17:00');
    expect(fmtNext(at(17, 10), NOW)).toBe('明天 10:00');
    expect(fmtNext(at(20, 9), NOW)).toBe('12/20 周日 09:00');
  });
});
