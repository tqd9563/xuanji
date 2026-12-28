/**
 * Claude 登录有效期(DESIGN.md「Claude 登录有效期」):状态栏一枚 + 详情弹窗。
 * 1:1 还原获批原型 wiki/design/prototype-login-expiry.html。
 *
 * 红色阶段(不足 24 小时 / 已失效)自动弹出:不抢焦点,点空白处与 Esc 都不关,
 * 只有「知道了」或点状态栏这一枚才关;关掉后同一阶段不再自动弹。
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import type { LoginStatusReport } from '@/api/types';
import { SbIcon } from '@/components/SbIcon';
import { usePoll } from '@/lib/hooks';
import { ackOf, isAcked, isRedStage, leftLong, leftShort, loadAck, loginStage, saveAck, type LoginStage } from '@/lib/login-status';

const CMD = 'claude auth login';

const PILL: Record<LoginStage, [string, string]> = {
  ok: ['pill-done', '正常'],
  warn: ['pill-blk', '快到期'],
  crit: ['pill-err', '即将到期'],
  dead: ['pill-err', '已失效'],
  unknown: ['pill-idle', '未知'],
};

const p2 = (n: number) => String(n).padStart(2, '0');
const hm = (t: number) => `${p2(new Date(t).getHours())}:${p2(new Date(t).getMinutes())}`;
const fullDate = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} 周${'日一二三四五六'[d.getDay()]} ${hm(t)}`;
};

export function LoginWidget() {
  // 30s 一次:后端自带缓存(平时 5 分钟才真正调一次 CLI);每次返回新对象,顺带让倒计时往前走
  const { data } = usePoll(api.loginStatus, 30_000);
  const [ack, setAck] = useState(loadAck);
  const [opened, setOpened] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  const now = Date.now();
  const stage = loginStage(data, now);
  const forced = !!data && isRedStage(stage) && !isAcked(ack, data, stage);
  const open = forced || opened;

  useEffect(() => {
    if (!open || forced) return;
    const onDown = (e: MouseEvent) => {
      if (!anchor.current?.contains(e.target as Node)) setOpened(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpened(false);
      btn.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, forced]);

  const acknowledge = () => {
    if (!data) return;
    const next = ackOf(data, stage);
    saveAck(next);
    setAck(next);
    setOpened(false);
  };

  const left = data?.expiresAt ? data.expiresAt - now : 0;
  const cls = stage === 'warn' ? 'sb-item warn' : isRedStage(stage) ? 'sb-item bad' : 'sb-item';
  const expiry = data?.expiresAt ? ` · 到期 ${fullDate(data.expiresAt)}` : '';

  return (
    <span className="ram-anchor" ref={anchor}>
      <button
        ref={btn}
        className={cls}
        data-ram={stage === 'unknown' ? 'stale' : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={data ? `Claude 登录${PILL[stage][1]}${expiry} · 点击看详情` : '正在读取 Claude 登录状态…'}
        onClick={() => (forced ? acknowledge() : setOpened((o) => !o))}
      >
        <SbIcon name="login" />
        {stage === 'ok' ? (
          '登录正常'
        ) : stage === 'dead' ? (
          '登录已失效'
        ) : stage === 'unknown' ? (
          <>
            登录 <span className="n">—</span>
          </>
        ) : (
          <>
            登录剩余 <span className="n">{leftShort(left)}</span>
          </>
        )}
      </button>
      {open && data && <LoginPopover data={data} stage={stage} left={left} onAck={forced ? acknowledge : undefined} />}
    </span>
  );
}

function LoginPopover({ data, stage, left, onAck }: { data: LoginStatusReport; stage: LoginStage; left: number; onAck?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(CMD).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => undefined, // 写剪贴板被拒就不亮「已复制」
    );
  };
  const tip =
    stage === 'warn'
      ? '挑个没有会话在跑的时候重新登录。'
      : stage === 'crit'
        ? '到期后所有会话都会报认证失败,包括夜里的定时任务。'
        : stage === 'dead'
          ? `${data.failedAt ? `${hm(data.failedAt)} 有会话返回认证失败。` : ''}重新登录后,回到会话再发一次消息。`
          : null;

  return (
    <div className="ram-pop xj-login-pop" role="dialog" aria-label="Claude 登录有效期">
      <div className="ram-head">
        <b>Claude 登录</b>
        <span className={`pill ${PILL[stage][0]}`}>
          <span className="dot" />
          {PILL[stage][1]}
        </span>
        <span className="ram-ts">{hm(data.at)} 读取</span>
      </div>
      {stage === 'unknown' ? (
        <div className="ram-err">
          <code>claude auth status</code> 没有返回到期时间。可能是 CLI 版本较旧,或当前用的是 API key。
        </div>
      ) : (
        <dl className="xj-login-rows">
          <dt>剩余</dt>
          <dd>{stage === 'dead' ? '—' : leftLong(left)}</dd>
          <dt>到期时间</dt>
          <dd>{data.expiresAt ? fullDate(data.expiresAt) : '—'}</dd>
          <dt>登录方式</dt>
          <dd>{data.method ?? '—'}</dd>
        </dl>
      )}
      {tip && (
        <div className="ram-tip" data-lv={isRedStage(stage) ? 'crit' : undefined}>
          {tip}
        </div>
      )}
      <div className="xj-login-cmd">
        <span>
          在终端运行 <code>{CMD}</code>
        </span>
        <button className="btn btn-sm" onClick={copy}>
          {copied ? '已复制' : '复制命令'}
        </button>
        {onAck && (
          <button className="btn btn-sm" onClick={onAck}>
            知道了
          </button>
        )}
      </div>
    </div>
  );
}
