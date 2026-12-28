import type { LoginStatusReport } from '@/api/types';

/** Claude 登录有效期的判定(DESIGN.md「Claude 登录有效期」)。纯函数,组件只负责呈现 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type LoginStage = 'ok' | 'warn' | 'crit' | 'dead' | 'unknown';

/** 失效看实际报错,不看倒计时:登录可能远早于到期时间就失效 */
export function loginStage(s: LoginStatusReport | null, now: number): LoginStage {
  if (!s) return 'unknown';
  if (s.failedAt !== null || s.loggedIn === false) return 'dead';
  if (s.loggedIn === null || s.expiresAt === null) return 'unknown';
  const left = s.expiresAt - now;
  if (left <= 0) return 'dead';
  if (left <= DAY) return 'crit';
  return left <= 7 * DAY ? 'warn' : 'ok';
}

/** 状态栏用的单一量级:5 天 / 9 小时 / 12 分钟 */
export function leftShort(ms: number): string {
  if (ms > DAY) return `${Math.floor(ms / DAY)} 天`;
  if (ms >= HOUR) return `${Math.floor(ms / HOUR)} 小时`;
  return `${Math.max(1, Math.floor(ms / MIN))} 分钟`;
}

/** 弹窗用的两级量级:27 天 1 小时 / 9 小时 12 分 */
export function leftLong(ms: number): string {
  if (ms > DAY) return `${Math.floor(ms / DAY)} 天 ${Math.floor((ms % DAY) / HOUR)} 小时`;
  if (ms >= HOUR) return `${Math.floor(ms / HOUR)} 小时 ${Math.floor((ms % HOUR) / MIN)} 分`;
  return leftShort(ms);
}

export const isRedStage = (stage: LoginStage) => stage === 'crit' || stage === 'dead';

/** 「知道了」的记录:同一阶段、同一次到期 / 失效只提醒一次 */
export interface LoginAck {
  stage: LoginStage;
  ref: number;
}

export function ackOf(s: LoginStatusReport, stage: LoginStage): LoginAck {
  return { stage, ref: (stage === 'dead' ? s.failedAt : null) ?? s.expiresAt ?? 0 };
}

/** 到期时间每次刷新 token 会漂几秒,按容差比较,否则点过「知道了」还会反复弹 */
export function isAcked(ack: LoginAck | null, s: LoginStatusReport, stage: LoginStage): boolean {
  if (!ack || ack.stage !== stage) return false;
  return Math.abs(ack.ref - ackOf(s, stage).ref) < 10 * MIN;
}

const ACK_KEY = 'xuanji.loginAck';

export function loadAck(): LoginAck | null {
  try {
    const v = JSON.parse(localStorage.getItem(ACK_KEY) ?? 'null') as LoginAck | null;
    return v && typeof v.stage === 'string' && typeof v.ref === 'number' ? v : null;
  } catch {
    return null;
  }
}

export function saveAck(ack: LoginAck) {
  try {
    localStorage.setItem(ACK_KEY, JSON.stringify(ack));
  } catch {
    /* 存不下只是下次刷新再提醒一遍 */
  }
}
