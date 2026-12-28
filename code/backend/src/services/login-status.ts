/**
 * Claude 登录有效期(状态栏「登录」)。两个来源合成:
 * - 到期时间:`claude auth status`,带缓存,快到期 / 已失效时读得更勤;
 * - 提前失效:登录可能远早于到期时间就失效(2026-12-28 实际发生:重新登录 3 天后即失效),
 *   倒计时看不出来,只能靠派发会话实际收到的 authentication_failed。
 */
import { readClaudeAuth, type ClaudeAuth } from '../adapters/claude-auth.js';
import { config } from '../config.js';
import type { LoginStatusReport } from '../types.js';

const TTL_MS = 5 * 60_000;
const TTL_URGENT_MS = 20_000;
const WEEK = 7 * 24 * 3600_000;
/** 每次刷新 token,CLI 都按「当下 + 剩余秒数」重算到期时间,会漂几秒;差出这个量才算重新登录过 */
const RELOGIN_DELTA_MS = 10 * 60_000;

export class LoginStatusService {
  private auth: ClaudeAuth | null = null;
  private at = 0;
  private inflight: Promise<void> | null = null;
  /** 本次失效首次被发现的时刻;同一次失效里后续报错不更新它(前端靠它判断「提醒过没有」) */
  private failedAt: number | null = null;
  /** 判断「是否已重新登录」的基线:取失效前的最后读数——用失效后的第一次读数会漏掉手快的重新登录 */
  private baseline: ClaudeAuth | null = null;

  constructor(
    private read: () => Promise<ClaudeAuth | null> = () => readClaudeAuth(config.claudeDir),
    private now: () => number = Date.now,
  ) {}

  /** 会话收到认证失败 */
  reportFailure() {
    if (this.failedAt !== null) return;
    this.failedAt = this.now();
    this.baseline = this.auth;
    this.at = 0; // 下次查询立即重读
  }

  /** 会话拿到了模型的真实回复:登录必然可用 */
  reportOk() {
    if (this.failedAt === null) return;
    this.clearFailure();
    this.at = 0;
  }

  async status(): Promise<LoginStatusReport> {
    if (this.now() - this.at >= this.ttl()) {
      this.inflight ??= this.refresh().finally(() => {
        this.inflight = null;
      });
      await this.inflight;
    }
    return {
      at: this.at,
      loggedIn: this.auth?.loggedIn ?? null,
      expiresAt: this.auth?.expiresAt ?? null,
      method: this.auth?.method ?? null,
      failedAt: this.failedAt,
    };
  }

  private ttl() {
    const a = this.auth;
    const calm = this.failedAt === null && a?.loggedIn && a.expiresAt !== null && a.expiresAt - this.now() > WEEK;
    return calm ? TTL_MS : TTL_URGENT_MS;
  }

  private async refresh() {
    const next = await this.read().catch(() => null);
    this.auth = next;
    this.at = this.now();
    if (this.failedAt === null || !next) return;
    if (this.baseline && reloggedIn(this.baseline, next)) this.clearFailure();
    else if (!this.baseline || !next.loggedIn) this.baseline = next;
  }

  private clearFailure() {
    this.failedAt = null;
    this.baseline = null;
  }
}

function reloggedIn(base: ClaudeAuth, next: ClaudeAuth) {
  if (!next.loggedIn) return false;
  if (!base.loggedIn) return true;
  return base.expiresAt !== null && next.expiresAt !== null && Math.abs(next.expiresAt - base.expiresAt) > RELOGIN_DELTA_MS;
}

export const loginStatus = new LoginStatusService();

/** 派发会话的每条 assistant 消息都过一遍。合成消息(斜杠命令回显等)没有真的请求模型,不能证明登录可用 */
export function observeAssistantAuth(msg: { error?: string; message?: { model?: string } }, svc: LoginStatusService = loginStatus) {
  if (msg.error === 'authentication_failed') svc.reportFailure();
  else if (!msg.error && msg.message?.model && msg.message.model !== '<synthetic>') svc.reportOk();
}
