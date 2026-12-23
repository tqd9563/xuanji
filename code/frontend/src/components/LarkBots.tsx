/**
 * 通知机器人(DESIGN.md「定时任务飞书通知」,获批原型 wiki/design/prototype-lark-bots.html)。
 *
 * - LbAva:机器人头像,加载失败退回名字首字;「不通过飞书通知」用虚线空圈占位。
 * - NotifyBotDD:定时任务弹窗的「飞书通知」下拉(.dd.down + .lb-dd,向上展开)。
 * - NotifyBotsGroup:设置 › 飞书 的「通知机器人」组(列表 / 设为默认 / 测试发送 / 绑定 / 移除 / 添加)。
 *
 * 定位:不推送系统状态。定时任务派出的会话需要通知用户时,由 agent 经所选机器人私聊;璇玑只提供通道。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/api/client';
import type { NotifyBot, NotifyBotsList, NotifyVerifyResult } from '@/api/types';
import { confirmBox, toast } from '@/components/shared';
import { NOTIFY_BOTS_CHANGED, NOTIFY_NONE, notifyOptions, resolveNotify, shortId } from '@/lib/notify-bots';
import { cn } from '@/lib/utils';

type AvaSize = '' | 'sm' | 'xs' | 'lg';

/** 头像:底下垫名字首字,图片盖在上面;图片加载失败就撤掉 <img>,首字露出来兜底 */
export function LbAva({ bot, size = '' }: { bot: { name: string; avatar: string | null } | null; size?: AvaSize }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!bot) return <span className={cn('lb-ava none', size)} aria-hidden="true" />;
  return (
    <span className={cn('lb-ava', size)} aria-hidden="true">
      {bot.name.slice(0, 1)}
      {bot.avatar && broken !== bot.avatar && (
        <img src={bot.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(bot.avatar)} />
      )}
    </span>
  );
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* ---------- 定时任务弹窗:「飞书通知」下拉 ---------- */

export function NotifyBotDD({
  value,
  list,
  onChange,
  onManage,
}: {
  value: string;
  list: NotifyBotsList | null;
  onChange: (v: string) => void;
  /** 「管理通知机器人…」:打开设置 › 飞书 */
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // 同 DropUp:WKWebView 触摸板轻触首次 tap 常被当成 hover,改由 pointerdown 响应并吞掉随后补发的 click
  const pointerHandled = useRef(false);
  const swallow = () => {
    if (!pointerHandled.current) return false;
    pointerHandled.current = false;
    return true;
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        // 只收起下拉,别让同一次 Esc 把整个弹窗也关了
        e.stopPropagation();
      } else if (rootRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close, true);
    };
  }, [open]);

  const r = resolveNotify(value, list);
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };
  const act = (fn: () => void) => ({
    onPointerDown: () => {
      pointerHandled.current = true;
      fn();
    },
    onClick: () => {
      if (swallow()) return;
      fn();
    },
  });

  return (
    <div id="jm-lark-dd" className={cn('dd down lb-dd', open && 'open')} ref={rootRef}>
      <button className="dd-btn" aria-haspopup="listbox" aria-expanded={open} {...act(() => setOpen((o) => !o))}>
        <span className="dd-val">
          {r.kind === 'none' ? (
            <>
              <LbAva bot={null} size="sm" />
              不通过飞书通知
            </>
          ) : r.kind === 'gone' ? (
            <>
              <LbAva bot={{ name: r.goneName, avatar: null }} size="sm" />
              <span className="lb-gone">{r.goneName}(已移除)</span>
            </>
          ) : (
            <>
              <LbAva bot={r.bot} size="sm" />
              {r.bot.name}
            </>
          )}
        </span>
        <span className="caret">▾</span>
      </button>
      <div className="dd-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />
      <div className="dd-menu" role="listbox">
        {notifyOptions(list).map((o) => (
          <button
            key={o.id}
            className={cn('dd-item', o.id === value && 'sel')}
            role="option"
            aria-selected={o.id === value}
            aria-disabled={o.disabled || undefined}
            title={o.disabled ? '尚未绑定接收人,去设置 › 飞书 绑定后可选' : undefined}
            {...act(() => {
              if (!o.disabled) pick(o.id);
            })}
          >
            <span className="dd-item-label">
              <LbAva bot={o} size="sm" />
              {o.name}
              {o.isDefault && <span className="lb-sub">默认</span>}
              {o.disabled && <span className="lb-sub">未绑定</span>}
            </span>
            <span className="tick">✓</span>
          </button>
        ))}
        <div className="lb-dd-sep" role="separator" />
        <button
          className={cn('dd-item', value === NOTIFY_NONE && 'sel')}
          role="option"
          aria-selected={value === NOTIFY_NONE}
          {...act(() => pick(NOTIFY_NONE))}
        >
          <span className="dd-item-label">
            <LbAva bot={null} size="sm" />
            不通过飞书通知
          </span>
          <span className="tick">✓</span>
        </button>
        <button
          className="lb-dd-foot"
          {...act(() => {
            setOpen(false);
            onManage();
          })}
        >
          管理通知机器人…
        </button>
      </div>
    </div>
  );
}

/* ---------- 设置 › 飞书:「通知机器人」组 ---------- */

type AddState =
  | { step: 'form' | 'verifying'; appId: string; secret: string; err: Extract<NotifyVerifyResult, { ok: false }> | null }
  | { step: 'found'; appId: string; secret: string; found: Extract<NotifyVerifyResult, { ok: true }>; busy?: boolean };

const SRC_LABEL: Record<NonNullable<NotifyBot['recipient']>['source'], string> = {
  center: '飞书中控 /bind 绑定',
  cli: '取自 lark-cli 登录身份',
  bind: '/bind 绑定',
};

export function NotifyBotsGroup({
  hit,
  visible,
  searching,
}: {
  hit: (...text: (string | undefined)[]) => boolean;
  visible: boolean;
  searching: boolean;
}) {
  const [list, setList] = useState<NotifyBotsList | null>(null);
  const [add, setAdd] = useState<AddState | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const appIdRef = useRef<HTMLInputElement>(null);
  /** 上一轮各机器人是否就绪:用来认出「刚绑定成功」 */
  const readyRef = useRef<Record<string, boolean>>({});

  const apply = useCallback((l: NotifyBotsList) => {
    for (const b of l.bots) {
      if (b.ready && readyRef.current[b.id] === false) {
        setFlash(b.id);
        toast(`「${b.name}」已绑定你,可以私聊你了`);
        window.dispatchEvent(new Event(NOTIFY_BOTS_CHANGED));
      }
      readyRef.current[b.id] = b.ready;
    }
    setList(l);
  }, []);
  const refresh = useCallback(async () => {
    try {
      apply(await api.notifyBots());
    } catch {
      /* 后端暂不可用:保留上次的列表 */
    }
  }, [apply]);
  const changed = useCallback(async () => {
    await refresh();
    window.dispatchEvent(new Event(NOTIFY_BOTS_CHANGED));
  }, [refresh]);

  // 与飞书中控状态同节奏:分区可见时每 3 秒拉一次,绑定码被消费后不用手动刷新
  useEffect(() => {
    if (!visible) return;
    void refresh();
    const t = setInterval(() => void refresh(), 3000);
    return () => clearInterval(t);
  }, [visible, refresh]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1500);
    return () => clearTimeout(t);
  }, [flash]);

  const bots = list?.bots ?? [];
  const centerName = bots.find((b) => b.center)?.name ?? '璇玑';

  const setDefault = async (b: NotifyBot) => {
    try {
      apply(await api.notifyBotDefault(b.id));
      window.dispatchEvent(new Event(NOTIFY_BOTS_CHANGED));
      toast(`默认通知机器人已改为「${b.name}」,之后新建的任务预选它;已有任务不变`);
    } catch (e) {
      toast(errText(e));
    }
  };
  const test = async (b: NotifyBot) => {
    setBusy(b.id);
    const r = await api.notifyBotTest(b.id).catch((e: unknown) => ({ ok: false, error: errText(e) }));
    setBusy(null);
    toast(r.ok ? `测试消息已经「${b.name}」发出,去飞书单聊看看` : `发送失败:${r.error ?? '未知错误'}`);
    void refresh();
  };
  const bind = async (b: NotifyBot) => {
    try {
      await api.notifyBotBind(b.id);
    } catch (e) {
      toast(errText(e));
    }
    void refresh();
  };
  const remove = async (b: NotifyBot) => {
    const jobs = await api.schedules().then((r) => r.jobs, () => []);
    const refs = jobs.filter((j) => j.notifyBot === b.id).length;
    const fallback = b.isDefault ? centerName : (bots.find((x) => x.isDefault)?.name ?? centerName);
    const msg =
      `移除通知机器人「${b.name}」?\n` +
      (refs ? `引用它的 ${refs} 个定时任务将改用默认机器人(${fallback})。\n` : '') +
      (b.isDefault ? `它是当前默认,移除后默认改回「${centerName}」。\n` : '') +
      (b.managedProfile ? '璇玑为它建的 lark-cli 配置档一并删除。' : 'lark-cli 里已有的配置档不受影响。');
    if (!(await confirmBox(msg))) return;
    try {
      apply(await api.notifyBotRemove(b.id));
      window.dispatchEvent(new Event(NOTIFY_BOTS_CHANGED));
      toast(`已移除「${b.name}」`);
    } catch (e) {
      toast(errText(e));
    }
  };

  /* ----- 添加 ----- */
  const openAdd = () => {
    setAdd({ step: 'form', appId: '', secret: '', err: null });
    requestAnimationFrame(() => appIdRef.current?.focus());
  };
  const verify = async () => {
    if (!add || add.step !== 'form') return;
    const appId = add.appId.trim();
    if (!appId) {
      setAdd({ ...add, err: { ok: false, code: 'empty', error: 'app_id 与 app_secret 都要填。' } });
      return;
    }
    setAdd({ ...add, step: 'verifying', err: null });
    const r = await api
      .notifyBotVerify(appId, add.secret.trim() || undefined)
      .catch((e: unknown): NotifyVerifyResult => ({ ok: false, code: 'other', error: errText(e) }));
    // 密钥不会留在页面状态里超过这一步
    setAdd(r.ok ? { step: 'found', appId, secret: '', found: r } : { step: 'form', appId: add.appId, secret: add.secret, err: r });
  };
  const discard = (next: AddState | null) => {
    if (add?.step === 'found') void api.notifyBotDiscard(add.found.appId).catch(() => {});
    setAdd(next);
  };
  const confirmAdd = async () => {
    if (!add || add.step !== 'found' || add.busy) return;
    setAdd({ ...add, busy: true });
    try {
      const { bot } = await api.notifyBotAdd(add.found.appId);
      readyRef.current[bot.id] = bot.ready;
      setAdd(null);
      setFlash(bot.id);
      await changed();
      toast(bot.ready ? `已添加「${bot.name}」,可以在定时任务里选用了` : `已添加「${bot.name}」,绑定接收人后即可在定时任务里选用`);
    } catch (e) {
      setAdd({ ...add, busy: false });
      toast(errText(e));
    }
  };

  const addBusy = add?.step === 'verifying';
  const addErr = add && add.step !== 'found' ? add.err : null;

  return (
    <>
      {!searching && (
        <div className="stg-group" id="lb-group">
          通知机器人
        </div>
      )}
      {!searching && (
        <p className="lb-intro">
          定时任务派出的会话需要通知你时,经所选机器人私聊你。璇玑只提供发送通道,发不发、何时发由任务描述决定;不推送系统状态。
        </p>
      )}
      {bots.map((b) => {
        if (!hit(b.name, b.appId, '通知机器人')) return null;
        const binding = !b.ready && b.binding && b.binding.expiresAt > Date.now() ? b.binding : null;
        return (
          <div key={b.id} className={cn('stg-row lb-bot', flash === b.id && 'lb-flash')} data-bot={b.id}>
            <LbAva bot={b} />
            <div className="stg-lab">
              <span>
                {b.name}
                {b.appId && <code className="lb-appid">{b.appId}</code>}
                {b.isDefault && <em className="lb-def">默认</em>}
              </span>
              <small>
                {b.ready ? (
                  <i className="lb-st" data-s="ok">
                    已就绪
                  </i>
                ) : binding ? (
                  <i className="lb-st" data-s="binding">
                    等待 /bind
                  </i>
                ) : (
                  <i className="lb-st" data-s="unbound">
                    未绑定接收人
                  </i>
                )}
                <em className="lb-dotsep" aria-hidden="true">
                  ·
                </em>
                <em className="lb-src">
                  {b.ready && b.recipient
                    ? `你本人 ${shortId(b.recipient.openId)} · ${SRC_LABEL[b.recipient.source]}`
                    : binding
                      ? `在飞书里给「${b.name}」单聊发「/bind ${binding.code}」,10 分钟内有效`
                      : b.center
                        ? '飞书中控还没绑定你:在上方「白名单」生成绑定码完成绑定'
                        : '它还不知道你在它那边是谁,绑定后才能私聊你'}
                </em>
                {b.testError && <em className="lb-fail">上次测试失败:{b.testError}</em>}
                {!b.ready && !binding && b.bindError && <em className="lb-fail">{b.bindError}</em>}
              </small>
            </div>
            <div className="stg-ctl">
              {!b.isDefault && (
                <button
                  className="btn btn-sm btn-quiet"
                  disabled={!b.ready}
                  title={b.ready ? undefined : '绑定后才能设为默认'}
                  onClick={() => void setDefault(b)}
                >
                  设为默认
                </button>
              )}
              {b.ready ? (
                <button className="btn btn-sm" disabled={busy === b.id} onClick={() => void test(b)}>
                  测试发送
                </button>
              ) : binding ? (
                <code className="lark-code">{binding.code}</code>
              ) : b.center ? null : (
                <button className="btn btn-sm" onClick={() => void bind(b)}>
                  绑定
                </button>
              )}
              {!b.center && (
                <button className="btn btn-sm btn-quiet" onClick={() => void remove(b)}>
                  移除
                </button>
              )}
            </div>
            <span className="stg-scope" data-scope="acct">
              账户
            </span>
          </div>
        );
      })}
      {hit('添加机器人', '填 app_id 与 app_secret,验证后自动读出名称与头像', '通知机器人') && (
        <div className="stg-row">
          <div className="stg-lab">
            <span>添加机器人</span>
            <small>填 app_id 与 app_secret,验证后自动读出名称与头像</small>
          </div>
          <div className="stg-ctl">
            <button className="btn btn-sm" disabled={!!add} onClick={openAdd}>
              添加机器人
            </button>
          </div>
          <span className="stg-scope" data-scope="acct">
            账户
          </span>
        </div>
      )}
      {add && add.step === 'found' && (
        <div className="lb-add" id="lb-add">
          <div className="lb-found">
            <LbAva bot={add.found} size="lg" />
            <div>
              <div className="lb-found-name">{add.found.name}</div>
              <div className="lb-found-meta">
                <code>{add.found.appId}</code>
                <span className="lb-ok">✓ 凭证有效 · 机器人能力已开启</span>
              </div>
            </div>
          </div>
          <p className="lb-note">
            名称与头像由飞书返回,不需要手填。添加后还要绑定一次接收人(你在这个应用下的 open_id),它才能私聊你。
            {add.found.reused && (
              <>
                {' '}
                这个应用已在 lark-cli 中配置(配置档 <code>{add.found.profile}</code>),直接复用它的凭证,不需要 app_secret。
              </>
            )}
          </p>
          <div className="lb-add-foot">
            <span className="spacer" style={{ flex: 1 }} />
            <button
              className="btn btn-sm btn-quiet"
              disabled={add.busy}
              onClick={() => discard({ step: 'form', appId: add.appId, secret: '', err: null })}
            >
              重新填写
            </button>
            <button className="btn btn-sm btn-primary" disabled={add.busy} onClick={() => void confirmAdd()}>
              添加
            </button>
          </div>
        </div>
      )}
      {add && add.step !== 'found' && (
        <div className="lb-add" id="lb-add">
          <div className="lb-add-grid">
            <div className="mfield">
              <label htmlFor="lb-appid">App ID</label>
              <input
                ref={appIdRef}
                className="input mono"
                id="lb-appid"
                placeholder="cli_…"
                spellCheck={false}
                autoComplete="off"
                value={add.appId}
                disabled={addBusy}
                aria-invalid={addErr?.code === 'dup' || undefined}
                onChange={(e) => setAdd({ ...add, appId: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && void verify()}
              />
            </div>
            <div className="mfield">
              <label htmlFor="lb-secret">App Secret</label>
              <input
                className="input mono"
                id="lb-secret"
                type="password"
                placeholder="••••••••"
                autoComplete="off"
                value={add.secret}
                disabled={addBusy}
                aria-invalid={addErr?.code === 'secret' || addErr?.code === 'needSecret' || undefined}
                onChange={(e) => setAdd({ ...add, secret: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && void verify()}
              />
            </div>
          </div>
          <p className="lb-note">
            名称和头像要用这个应用自己的凭证调 <code>bot/v3/info</code> 才读得到,只有 app_id 不够,所以需要 app_secret。密钥交给 lark-cli
            配置档保管,璇玑不存。已在 lark-cli 中配置过的应用可以只填 app_id。
          </p>
          {addErr && (
            <div className="lb-err" role="alert">
              <span>✕</span>
              <span>{addErr.error}</span>
            </div>
          )}
          <div className="lb-add-foot">
            {addBusy && <span className="lb-busy">正在用该应用凭证读取机器人信息…</span>}
            <span className="spacer" style={{ flex: 1 }} />
            <button className="btn btn-sm btn-quiet" disabled={addBusy} onClick={() => discard(null)}>
              取消
            </button>
            <button className="btn btn-sm btn-primary" disabled={addBusy} onClick={() => void verify()}>
              {addBusy ? '验证中…' : '验证'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
