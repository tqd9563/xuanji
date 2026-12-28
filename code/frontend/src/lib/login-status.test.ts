import { describe, expect, it } from 'vitest';
import type { LoginStatusReport } from '@/api/types';
import { ackOf, isAcked, leftLong, leftShort, loginStage } from './login-status';

const H = 3_600_000;
const D = 24 * H;
const NOW = 1_800_000_000_000;
const rep = (o: Partial<LoginStatusReport> = {}): LoginStatusReport => ({ at: NOW, loggedIn: true, expiresAt: NOW + 27 * D, method: null, failedAt: null, ...o });

describe('loginStage', () => {
  it('按 7 天 / 24 小时分档', () => {
    const at = (left: number) => loginStage(rep({ expiresAt: NOW + left }), NOW);
    expect(at(7 * D + 1)).toBe('ok');
    expect(at(7 * D)).toBe('warn');
    expect(at(D + 1)).toBe('warn');
    expect(at(D)).toBe('crit');
    expect(at(0)).toBe('dead');
  });
  it('会话报过认证失败或未登录 → 失效,不管倒计时;读不到 → 未知', () => {
    expect(loginStage(rep({ failedAt: NOW }), NOW)).toBe('dead');
    expect(loginStage(rep({ loggedIn: false }), NOW)).toBe('dead');
    expect(loginStage(rep({ expiresAt: null }), NOW)).toBe('unknown');
    expect(loginStage(rep({ loggedIn: null, expiresAt: null }), NOW)).toBe('unknown');
    expect(loginStage(null, NOW)).toBe('unknown');
  });
});

describe('剩余时间文案', () => {
  it('红色阶段(≤ 24 小时)一律用小时或分钟', () => {
    expect(leftShort(5 * D + 3 * H)).toBe('5 天');
    expect(leftShort(D)).toBe('24 小时');
    expect(leftShort(9 * H + 1)).toBe('9 小时');
    expect(leftShort(12 * 60_000)).toBe('12 分钟');
    expect(leftShort(1)).toBe('1 分钟');
    expect(leftLong(27 * D + H)).toBe('27 天 1 小时');
    expect(leftLong(9 * H + 12 * 60_000)).toBe('9 小时 12 分');
  });
});

describe('「知道了」只管同一阶段的同一次', () => {
  const crit = rep({ expiresAt: NOW + 9 * H });
  it('到期时间漂几秒仍算已读;进入失效、或下一轮到期要重新提醒', () => {
    const ack = ackOf(crit, 'crit');
    expect(isAcked(null, crit, 'crit')).toBe(false);
    expect(isAcked(ack, { ...crit, expiresAt: crit.expiresAt! + 5_000 }, 'crit')).toBe(true);
    expect(isAcked(ack, { ...crit, failedAt: NOW }, 'dead')).toBe(false);
    expect(isAcked(ack, { ...crit, expiresAt: NOW + 30 * D }, 'crit')).toBe(false);
  });
  it('两次不同的失效各提醒一次', () => {
    const ack = ackOf(rep({ failedAt: NOW }), 'dead');
    expect(isAcked(ack, rep({ failedAt: NOW }), 'dead')).toBe(true);
    expect(isAcked(ack, rep({ failedAt: NOW + D }), 'dead')).toBe(false);
  });
});
