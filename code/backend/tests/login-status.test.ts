import { describe, expect, it, vi } from 'vitest';
import { parseClaudeAuth, readClaudeAuth, type ClaudeAuth } from '../src/adapters/claude-auth.js';
import { LoginStatusService, observeAssistantAuth } from '../src/services/login-status.js';

const DAY = 86_400_000;

describe('claude auth status 解析', () => {
  const raw = { loggedIn: true, authMethod: 'claude.ai', loginExpiresAt: '2027-01-24T07:37:19.229Z', planTier: 'max_20x', subscriptionType: 'max', email: 'someone@example.com', orgName: 'Org' };

  it('取到期时间与登录方式,不带出邮箱和组织', () => {
    expect(parseClaudeAuth(JSON.stringify(raw))).toEqual({ loggedIn: true, expiresAt: Date.parse(raw.loginExpiresAt), method: 'claude.ai · Max 20x' });
  });

  it('没有到期时间 → expiresAt 为 null;输出不是 JSON → null', () => {
    expect(parseClaudeAuth('{"loggedIn":true}')).toEqual({ loggedIn: true, expiresAt: null, method: null });
    expect(parseClaudeAuth('')).toBeNull();
    expect(parseClaudeAuth('null')).toBeNull();
  });

  it('未登录时 CLI 非 0 退出,仍从 stdout 读出 loggedIn=false', async () => {
    const r = await readClaudeAuth('/tmp/x', async () => {
      throw Object.assign(new Error('exit 1'), { stdout: '{"loggedIn":false}' });
    });
    expect(r?.loggedIn).toBe(false);
  });
});

describe('LoginStatusService', () => {
  const setup = () => {
    const st = { now: 1_000 * DAY, auth: { loggedIn: true, expiresAt: 1_027 * DAY, method: null } as ClaudeAuth | null };
    const read = vi.fn(async () => (st.auth ? { ...st.auth } : null));
    return { st, read, svc: new LoginStatusService(read, () => st.now) };
  };

  it('健康时 5 分钟内不重复起 CLI,快到期时读得更勤;并发查询合流', async () => {
    const { st, read, svc } = setup();
    await Promise.all([svc.status(), svc.status()]);
    st.now += 60_000;
    await svc.status();
    expect(read).toHaveBeenCalledTimes(1);
    st.auth!.expiresAt = st.now + DAY;
    st.now += 5 * 60_000;
    await svc.status();
    st.now += 30_000;
    await svc.status();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('认证失败后保持失效:倒计时还很长、到期时间漂几秒都不算恢复,重复报错不改首次时刻', async () => {
    const { st, svc } = setup();
    await svc.status();
    svc.reportFailure();
    const first = st.now;
    st.now += 60_000;
    svc.reportFailure();
    st.auth!.expiresAt! += 3_000;
    expect((await svc.status()).failedAt).toBe(first);
  });

  it('重新登录(到期时间明显变化)即清除,失效后马上重新登录也认得出', async () => {
    const { st, svc } = setup();
    await svc.status();
    svc.reportFailure();
    st.auth!.expiresAt! += 3 * DAY;
    expect((await svc.status()).failedAt).toBeNull();
  });

  it('CLI 先报未登录、再报已登录,到期时间没变也算重新登录', async () => {
    const { st, svc } = setup();
    await svc.status();
    svc.reportFailure();
    st.auth!.loggedIn = false;
    expect((await svc.status()).failedAt).not.toBeNull();
    st.auth!.loggedIn = true;
    st.now += 30_000;
    expect((await svc.status()).failedAt).toBeNull();
  });

  it('会话消息:认证失败置失效;合成消息与其它错误不算恢复,真实回复才算', async () => {
    const { svc } = setup();
    const failed = async () => (await svc.status()).failedAt !== null;
    observeAssistantAuth({ error: 'rate_limit', message: { model: '<synthetic>' } }, svc);
    expect(await failed()).toBe(false);
    observeAssistantAuth({ error: 'authentication_failed', message: { model: '<synthetic>' } }, svc);
    expect(await failed()).toBe(true);
    observeAssistantAuth({ message: { model: '<synthetic>' } }, svc);
    expect(await failed()).toBe(true);
    observeAssistantAuth({ message: { model: 'claude-opus-5-6' } }, svc);
    expect(await failed()).toBe(false);
  });

  it('读不到时如实返回 null', async () => {
    const { st, svc } = setup();
    st.auth = null;
    expect(await svc.status()).toMatchObject({ loggedIn: null, expiresAt: null, failedAt: null });
  });
});
