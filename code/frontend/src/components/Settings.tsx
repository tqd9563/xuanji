/**
 * 设置对话框:全站唯一的偏好入口(DESIGN.md「设置」组件)。
 *
 * 每一行都必须标注存储范围——「本机」只存这台浏览器,「账户」落后端并跨设备同步。
 * 个人工具在 Mac 与手机上共用一套数据,不标清楚就会反复出现「我在这边改了那边没变」。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api/client';
import type { LarkStatus, MonitorPrefs } from '@/api/types';
import { EffortLabel } from './EffortLabel';
import { DropUp } from '@/components/DropUp';
import { confirmBox, toast } from '@/components/shared';
import { Live2dFields } from '@/components/Live2dSettings';
import { LyricsFields } from '@/components/LyricsSettings';
import { NotifyBotsGroup } from '@/components/LarkBots';
import { DelegateFields } from '@/components/DelegateSettings';
import { WallpaperFields } from '@/components/WallpaperSettings';
import { type Live2dState } from '@/lib/live2d';
import {
  DEFAULT_ACCOUNT,
  DEFAULT_LOCAL,
  getAccount,
  patchAccount,
  patchLocal,
  useAccountPrefs,
  useLocalPrefs,
} from '@/lib/prefs';
import {
  FIXED_KEYS,
  KEYMAP_DEFAULTS,
  KEY_ACTIONS,
  actionLabel,
  comboOf,
  findConflict,
  formatCombo,
  formatKeys,
  type ActionId,
} from '@/lib/keymap';
import { EFFORT_LEVELS } from '@/lib/effort';
import { STOW_OPTS, stowLabel } from '@/lib/stow';
import { modelDetail, modelLabel, primaryModels, useModelCatalog } from '@/lib/models';
import { WALL_DEFAULTS, type WallState } from '@/lib/wallpaper';
import { cn } from '@/lib/utils';
import { api as termApi } from '@/api/client';
import type { GhosttyInfo, TermTheme } from '@/api/types';
import {
  BUILTIN_THEMES,
  clearTermImage,
  editLook,
  getTerm,
  keyConflicts,
  LOOK_DEFAULTS,
  resolveLook,
  saveTermImage,
  setLook,
  setTerm,
  useTerm,
  type CursorStyle,
} from '@/lib/terminal';

type SecId = 'dispatch' | 'look' | 'keys' | 'notify' | 'lark' | 'delegate' | 'monitor' | 'term' | 'adv';

/**
 * 这四个组件必须定义在 Settings 之外。
 *
 * 定义在组件内部时,每次渲染都是新的函数引用,React 会当成不同的组件类型,
 * 把整棵子树卸载重建——搜索框每敲一个字,所有行的 DOM 全被换掉。
 * 后果不只是性能:壁纸那一行藏着 `input[type=file]`,重建会把已经打开的
 * 系统文件选择器一并关掉(2026-09-03 实测行确实被重建)。
 */
interface RowProps {
  label: string;
  desc?: string;
  scope: 'local' | 'acct';
  children: React.ReactNode;
  off?: boolean;
  /** 标签区下方的附加内容(如即时预览小样) */
  extra?: React.ReactNode;
  /** 当前搜索词的命中判定;不命中即整行不渲染 */
  hit: (...text: (string | undefined)[]) => boolean;
}

/** 一行设置。scope 决定行尾那枚标记,是这个组件的语义核心 */
export function SettingsRow({ label, desc, scope, children, off, extra, hit }: RowProps) {
  if (!hit(label, desc)) return null;
  return (
    <div className={cn('stg-row', off && 'is-off')}>
      <div className="stg-lab">
        <span>{label}</span>
        {desc && <small>{desc}</small>}
        {extra}
      </div>
      <div className="stg-ctl">{children}</div>
      <span className="stg-scope" data-scope={scope}>
        {scope === 'local' ? '本机' : '账户'}
      </span>
    </div>
  );
}

/** 分组小标题。搜索态下所有分区摊平,分组标题失去意义,故隐去 */
export function SettingsGroup({ children, show }: { children: string; show: boolean }) {
  return show ? <div className="stg-group">{children}</div> : null;
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <span
      className={cn('switch', on && 'on')}
      role="switch"
      aria-checked={on}
      tabIndex={0}
      onClick={() => onChange(!on)}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          onChange(!on);
        }
      }}
    />
  );
}

export function Tabs<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { v: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="filter-tabs" role="group">
      {options.map((o) => (
        <button
          key={String(o.v)}
          className={value === o.v ? 'active' : ''}
          onClick={() => onChange(o.v)}
          aria-pressed={value === o.v}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const SECTIONS: { id: SecId; label: string; icon: string; title: string; desc: string }[] = [
  {
    id: 'dispatch',
    label: '派发',
    icon: 'M3 12l18-8-6 18-3-7z',
    title: '派发',
    desc: '新会话的初始参数;派发页底栏仍可临时改,只影响当次',
  },
  {
    id: 'look',
    label: '外观',
    icon: 'M3 4h18v16H3zM7 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4 17l4.5-4.5 3 3 4-5 4.5 5',
    title: '外观',
    desc: '只存本机;手机和 Mac 各自一套',
  },
  {
    id: 'keys',
    label: '快捷键',
    icon: 'M2 6h20v12H2zM6 10h1M10 10h1M14 10h1M18 10h1M7 14h10',
    title: '快捷键',
    desc: '点「改键」后按下新组合;与已有键位冲突会标黄,不会静默覆盖',
  },
  {
    id: 'notify',
    label: '通知',
    icon: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0',
    title: '通知',
    desc: '范围与事件取与——两者都开才会通知',
  },
  {
    id: 'lark',
    label: '飞书',
    icon: 'M7 2.5h10v19H7zM10.5 18.5h3',
    title: '飞书',
    desc: 'Mac 锁屏时,把需要你处理的事推到飞书单聊;从飞书发起的会话始终推送',
  },
  {
    id: 'delegate',
    label: '委派',
    icon: 'M4 4h7v6H4zM13 14h7v6h-7zM7.5 10v3a4 4 0 0 0 4 4H13',
    title: '委派',
    desc: '消息里点名(如 @gemini)时,Claude 可把只读的活交给外部 agent,并核实它交回的结果',
  },
  {
    id: 'monitor',
    label: '系统监控',
    icon: 'M3 4h18v12H3zM7 12l3-3 2 2 5-4M8 20h8M12 16v4',
    title: '系统监控',
    desc: '状态栏内存 / CPU 指示与会话卡片上的占用数字;采样在后端跑,只读系统信息',
  },
  {
    id: 'term',
    label: '终端',
    icon: 'M3 5h18v14H3zM7 9l3 3-3 3M12 15h5',
    title: '终端',
    desc: '⌘` 呼出的全局终端;外观默认读本机 Ghostty 配置,只读,不改 Ghostty',
  },
  { id: 'adv', label: '高级', icon: 'M4 6h16M4 12h16M4 18h16M8 4v4M14 10v4M10 16v4', title: '高级', desc: '不常动的东西' },
];

/** 读单例上的最新值再合并:同一帧里连点两项时,闭包里的 prefs 还是旧的,会把前一项覆盖回去 */
function setMon(p: Partial<MonitorPrefs>) {
  void patchAccount({ monitor: { ...getAccount().monitor, ...p } });
}

const INTERVAL_TABS = ([5, 10, 30, 60] as const).map((v) => ({ v, label: `${v}s` }));
const IDLE_EXIT_TABS = ([0, 10, 30, 60, 120] as const).map((v) => ({ v, label: v ? `${v} 分钟` : '关闭' }));
const DEBOUNCE_TABS = ([1, 2, 3] as const).map((v) => ({ v, label: `${v} 次` }));
const CARD_TABS = [
  { v: 'always' as const, label: '始终' },
  { v: 'high' as const, label: '偏高时' },
  { v: 'off' as const, label: '不显示' },
];
const MD_HL_TABS = [
  { v: 'off' as const, label: '关' },
  { v: 'on' as const, label: '开' },
];

/**
 * CPU 黄/红阈值:滑杆草稿态。黄 ≥ 红时说明转 amber 并不保存(判色继续用上次合法值),
 * 否则拖动即落账户偏好——后端 sanitize 同样拒绝非法组合,两侧口径一致。
 */
function CpuThresholdRows({ hit, off }: { hit: RowProps['hit']; off: boolean }) {
  const { prefs } = useAccountPrefs();
  const m = prefs.monitor;
  const [draft, setDraft] = useState({ warn: m.cpuWarn, crit: m.cpuCrit });
  useEffect(() => setDraft({ warn: m.cpuWarn, crit: m.cpuCrit }), [m.cpuWarn, m.cpuCrit]);
  const bad = draft.warn >= draft.crit;
  const set = (next: { warn: number; crit: number }) => {
    setDraft(next);
    if (next.warn < next.crit) setMon({ cpuWarn: next.warn, cpuCrit: next.crit });
  };
  return (
    <>
      <SettingsRow hit={hit} off={off} scope="acct" label="压力警告(黄)"
        desc="整体占用 = 用户 + 系统;超过性能核的量(本机约 45%)后开始挤到能效核">
        <input type="range" min={30} max={95} value={draft.warn} aria-label="CPU 黄色阈值"
          onChange={(e) => set({ ...draft, warn: Number(e.target.value) })} />
        <span className="stg-val">{draft.warn}%</span>
      </SettingsRow>
      <SettingsRowCustom hit={hit} off={off} label="压力严重(红)"
        desc={bad ? `必须高于黄色阈值(当前黄 ${draft.warn}% ≥ 红 ${draft.crit}%,未保存,仍按上次有效值判色)` : '必须高于黄色阈值'}
        invalid={bad}>
        <input type="range" min={35} max={99} value={draft.crit} aria-label="CPU 红色阈值"
          onChange={(e) => set({ ...draft, crit: Number(e.target.value) })} />
        <span className="stg-val">{draft.crit}%</span>
      </SettingsRowCustom>
    </>
  );
}

/** 与 SettingsRow 同形,只多一个「说明转 amber」的校验态 */
function SettingsRowCustom({ label, desc, children, off, hit, invalid }: Omit<RowProps, 'scope'> & { invalid: boolean }) {
  if (!hit(label, desc)) return null;
  return (
    <div className={cn('stg-row', off && 'is-off')}>
      <div className="stg-lab">
        <span>{label}</span>
        {desc && <small className={invalid ? 'mon-invalid' : undefined}>{desc}</small>}
      </div>
      <div className="stg-ctl">{children}</div>
      <span className="stg-scope" data-scope="acct">账户</span>
    </div>
  );
}

/* ---------- 飞书中控(设置 › 飞书) ---------- */

const LARK_PUSH_TABS = [
  { v: 'locked' as const, label: '锁屏时' },
  { v: 'off' as const, label: '关闭' },
];

const LARK_CONN: Record<LarkStatus['state'], string> = {
  ok: '已连接',
  connecting: '连接中…',
  unset: '未配置',
  fail: '连接失败',
  off: '已停用',
};

/** open_id 只露头尾,够认出是不是自己即可 */
const shortId = (id: string) => (id.length > 12 ? `${id.slice(0, 7)}…${id.slice(-4)}` : id);

/**
 * 「飞书」分区。连接状态每 3 秒拉一次(只在分区可见时),让「启用 / 重试 / 绑定」之后
 * 的结果不用手动刷新就能看到。白名单只能经绑定码建立:在飞书单聊里发 `/bind 码`。
 */
function LarkFields({
  hit,
  visible,
  searching,
  gotoNotify,
}: {
  hit: RowProps['hit'];
  visible: boolean;
  searching: boolean;
  gotoNotify: () => void;
}) {
  const { prefs } = useAccountPrefs();
  const lark = prefs.lark;
  const [st, setSt] = useState<LarkStatus | null>(null);
  const refresh = useCallback(async () => {
    try {
      setSt(await api.larkStatus());
    } catch {
      setSt(null);
    }
  }, []);
  useEffect(() => {
    if (!visible) return;
    void refresh();
    const t = setInterval(() => void refresh(), 3000);
    return () => clearInterval(t);
  }, [visible, refresh, lark.enabled]);

  const off = !lark.enabled;
  // 验收环境里后端被环境变量关掉飞书时,偏好仍可能是开着的:以后端回报为准
  const state: LarkStatus['state'] = off ? 'off' : (st?.state ?? 'connecting');
  const connText = state === 'ok' && st?.bot ? `${LARK_CONN.ok} · ${st.bot.name}` : LARK_CONN[state];
  const connDesc =
    state === 'ok' ? (
      'lark-cli 配置档 xuanji · 长连接接收,不需要公网地址'
    ) : state === 'connecting' ? (
      '正在与飞书建立长连接'
    ) : state === 'unset' ? (
      <>
        在终端执行 <code>lark-cli config init --name xuanji --app-id … --app-secret-stdin</code> 登记凭证后点重试
      </>
    ) : state === 'fail' ? (
      (st?.error ?? '连接失败') + '。一个飞书应用只能有一个接收方,确认没有别的服务占着同一个机器人'
    ) : (
      // 环境级关闭(验收环境)时后端会给出原因,优先展示
      (st?.error ?? '飞书中控已关闭,长连接已断开')
    );
  const pushDesc =
    lark.push === 'off'
      ? '不主动推送;仍可在飞书里查看、派发与续接,从飞书发起的回合照常回推'
      : st?.locked
        ? 'Mac 当前已锁屏 · 正在推送'
        : 'Mac 当前未锁屏 · 网页派发的会话暂不推送';
  const bind = st?.bindCode && st.bindCode.expiresAt > Date.now() ? st.bindCode : null;

  const setLark = (p: Partial<typeof lark>) => void patchAccount({ lark: { ...getAccount().lark, ...p } });

  return (
    <>
      <SettingsGroup show={!searching}>连接</SettingsGroup>
      {hit('机器人', typeof connDesc === 'string' ? connDesc : '') && (
        <div className="stg-row">
          <div className="stg-lab">
            <span>机器人</span>
            <small>{connDesc}</small>
          </div>
          <div className="stg-ctl">
            <span className="lark-conn" data-state={state}>
              <span className="lark-conn-dot" aria-hidden />
              {connText}
            </span>
            {(state === 'fail' || state === 'unset') && (
              <button
                className="btn btn-sm"
                onClick={async () => {
                  try {
                    setSt(await api.larkReconnect());
                  } catch (e) {
                    toast(e instanceof Error ? e.message : String(e));
                  }
                }}
              >
                重试
              </button>
            )}
          </div>
          <span className="stg-scope" data-scope="acct">
            账户
          </span>
        </div>
      )}
      <SettingsRow hit={hit} label="启用飞书中控" desc="关闭即断开长连接,飞书里的消息与卡片按钮都不再生效" scope="acct">
        <Switch on={lark.enabled} onChange={(v) => setLark({ enabled: v })} />
      </SettingsRow>
      <SettingsRow
        hit={hit}
        off={off}
        label="白名单"
        desc={
          bind
            ? `在飞书里给机器人单聊发「/bind ${bind.code}」完成绑定,10 分钟内有效`
            : '只接受名单内用户的单聊消息与卡片点击;群聊与其他人一律不回应'
        }
        scope="acct"
      >
        {st?.owner ? (
          <>
            <span className="lark-who">你本人</span>
            <code className="lark-id" title={st.owner.openId}>
              {shortId(st.owner.openId)}
            </code>
            <button
              className="btn btn-sm"
              disabled={off}
              onClick={async () => {
                if (!(await confirmBox('解除绑定?解除后飞书里的消息与卡片按钮都不再生效,需重新生成绑定码。'))) return;
                await api.larkUnbind().catch(() => {});
                void refresh();
              }}
            >
              解除绑定
            </button>
          </>
        ) : bind ? (
          <code className="lark-code">{bind.code}</code>
        ) : (
          <button
            className="btn btn-sm"
            disabled={off || state !== 'ok'}
            onClick={async () => {
              await api.larkBindCode().catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
              void refresh();
            }}
          >
            生成绑定码
          </button>
        )}
      </SettingsRow>
      <SettingsGroup show={!searching}>推送</SettingsGroup>
      <SettingsRow hit={hit} off={off} label="推送时机" desc={pushDesc} scope="acct">
        <Tabs value={lark.push} options={LARK_PUSH_TABS} onChange={(v) => setLark({ push: v })} />
      </SettingsRow>
      <SettingsRow hit={hit} off={off} label="推送范围与事件" desc="与 macOS 横幅共用「通知」分区的两组开关,不另设一套" scope="acct">
        <button className="btn btn-sm" onClick={gotoNotify}>
          去「通知」
        </button>
      </SettingsRow>
      <SettingsRow hit={hit} off={off} label="测试推送" desc="立即发一张测试卡片到飞书单聊,不受锁屏限制" scope="acct">
        <button
          className="btn btn-sm"
          disabled={off || state !== 'ok' || !st?.owner}
          onClick={async () => {
            const r = await api.larkTest().catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
            toast(r.ok ? '测试卡片已发送,去飞书单聊看看' : `发送失败:${r.error ?? '未知错误'}`);
          }}
        >
          发送测试卡片
        </button>
      </SettingsRow>
      <NotifyBotsGroup hit={hit} visible={visible} searching={searching} />
    </>
  );
}

const CURSOR_TABS: { v: CursorStyle; label: string }[] = [
  { v: 'bar', label: '竖线' },
  { v: 'block', label: '方块' },
  { v: 'underline', label: '下划线' },
];
const CWD_MODE_TABS = [
  { v: 'session' as const, label: '跟随会话' },
  { v: 'last' as const, label: '上次目录' },
  { v: 'home' as const, label: '家目录' },
];
const NAV_MODE_TABS = [
  { v: 'keep' as const, label: '保持' },
  { v: 'hide' as const, label: '收起' },
];

function ThemeCard({ th, on, tag, onPick }: { th: TermTheme; on: boolean; tag?: string; onPick: () => void }) {
  return (
    <button className="tty-theme" role="radio" aria-checked={on} onClick={onPick}>
      <span className="tty-theme-sw" style={{ background: th.background, color: th.foreground }}>
        ❯
        {th.palette.slice(1, 7).map((c, i) => (
          <i key={i} style={{ background: c }} />
        ))}
      </span>
      <span className="tty-theme-name">
        {th.name}
        {tag && <span> · {tag}</span>}
      </span>
    </button>
  );
}

/** 设置 › 终端。外观(本机)改任一项即转「自定义」;行为(账户)走 AccountPrefs.terminal */
function TerminalFields({ hit, searching, onGoKeys }: { hit: RowProps['hit']; searching: boolean; onGoKeys: () => void }) {
  const t = useTerm();
  const local = useLocalPrefs();
  const { prefs } = useAccountPrefs();
  const g: GhosttyInfo | null = t.info?.ghostty ?? null;
  const look = t.look;
  const r = resolveLook(look, g);
  const edit = (p: Parameters<typeof editLook>[2]) => setLook(editLook(look, g, p));
  const fileRef = useRef<HTMLInputElement>(null);
  const [rereading, setRereading] = useState(false);
  const combo = local.keymap['global.terminal'];
  const conflicts = keyConflicts(combo, g, t.info?.systemHotkeys ?? []);
  const themes = g?.theme && !BUILTIN_THEMES.some((x) => x.name === g.theme!.name) ? [g.theme, ...BUILTIN_THEMES] : BUILTIN_THEMES;

  const reread = async () => {
    setRereading(true);
    try {
      const info = await termApi.termInfo();
      setTerm({ info });
      toast(info.ghostty ? '已重新读取 Ghostty 配置' : '没找到 Ghostty 配置');
    } catch {
      toast('读取失败:后端不可达');
    } finally {
      setRereading(false);
    }
  };

  if (t.info && !t.info.local)
    return <p className="stg-storage">终端只对本机直连开放;当前是经远程(手机 / Tailscale)访问,这一节不可用。</p>;

  return (
    <>
      {!searching && (
        <div className="tty-src">
          <span className={cn('tty-src-dot', !g && 'off')} />
          <span>
            {g ? (
              <>
                已读取 Ghostty {g.version ?? ''} 配置 <code>{g.configPath.replace(/^\/Users\/[^/]+/, '~')}</code>
              </>
            ) : (
              '没找到 Ghostty 配置,外观跟随时用璇玑默认(玉色主题、不透明、无模糊)'
            )}
          </span>
          <button className="btn btn-quiet" disabled={rereading} onClick={() => void reread()}>
            {rereading ? '读取中…' : '重新读取'}
          </button>
        </div>
      )}
      <SettingsGroup show={!searching}>外观</SettingsGroup>
      <SettingsRow hit={hit} scope="local" label="外观来源">
        <Tabs value={look.mode} options={[{ v: 'ghostty', label: '跟随 Ghostty' }, { v: 'custom', label: '自定义' }]}
          onChange={(v) => setLook(v === 'ghostty' ? { ...look, mode: 'ghostty' } : editLook(look, g, {}))} />
      </SettingsRow>
      {hit('主题', '配色') && (
        <div className="stg-row tty-wide">
          <div className="stg-lab">
            <span>主题</span>
          </div>
          <span className="stg-scope" data-scope="local">本机</span>
          <div className="stg-ctl tty-themes" role="radiogroup" aria-label="终端主题">
            {themes.map((th) => (
              <ThemeCard key={th.name} th={th} on={r.theme.name === th.name} tag={g?.theme?.name === th.name ? 'Ghostty' : undefined}
                onPick={() => edit({ theme: th.name, bg: null })} />
            ))}
          </div>
        </div>
      )}
      <SettingsGroup show={!searching}>背景</SettingsGroup>
      <SettingsRow hit={hit} scope="local" label="背景颜色">
        <label className="tty-color">
          <input type="color" value={r.background} aria-label="终端背景颜色" onChange={(e) => edit({ bg: e.target.value })} />
          <span>{r.background}</span>
        </label>
        {look.mode === 'custom' && look.bg && (
          <button className="btn btn-sm" onClick={() => edit({ bg: null })}>跟随配色</button>
        )}
      </SettingsRow>
      <SettingsRow hit={hit} scope="local" label="背景不透明度">
        <input type="range" min={30} max={100} value={r.opacity} aria-label="终端背景不透明度" onChange={(e) => edit({ opacity: Number(e.target.value) })} />
        <span className="stg-val">{r.opacity}%</span>
      </SettingsRow>
      <SettingsRow hit={hit} scope="local" label="背景模糊">
        <input type="range" min={0} max={40} value={r.blur} aria-label="终端背景模糊" onChange={(e) => edit({ blur: Number(e.target.value) })} />
        <span className="stg-val">{r.blur}px</span>
      </SettingsRow>
      <SettingsRow hit={hit} scope="local" label="背景图片">
        <Tabs value={r.hasImg && t.imgUrl ? 'file' : 'none'} options={[{ v: 'none', label: '无' }, { v: 'file', label: '本地图片…' }]}
          onChange={(v) => {
            if (v === 'file') fileRef.current?.click();
            else {
              void clearTermImage();
              edit({ hasImg: false });
            }
          }} />
        <input ref={fileRef} type="file" accept="image/*" hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            void saveTermImage(f).then(() => edit({ hasImg: true }));
          }} />
      </SettingsRow>
      {r.hasImg && t.imgUrl && (
        <SettingsRow hit={hit} scope="local" label="图片不透明度">
          <span className="tty-img-thumb" style={{ backgroundImage: `url("${t.imgUrl}")` }} />
          <input type="range" min={5} max={100} value={r.imgOpacity} aria-label="终端背景图不透明度" onChange={(e) => edit({ imgOpacity: Number(e.target.value) })} />
          <span className="stg-val">{r.imgOpacity}%</span>
        </SettingsRow>
      )}
      <SettingsGroup show={!searching}>文字与光标</SettingsGroup>
      <SettingsRow hit={hit} scope="local" label="字体">
        <span className="tty-font-val">{r.fontName}</span>
      </SettingsRow>
      <SettingsRow hit={hit} scope="local" label="字号">
        <input type="range" min={11} max={20} value={r.fontSize} aria-label="终端字号" onChange={(e) => edit({ fontSize: Number(e.target.value) })} />
        <span className="stg-val">{r.fontSize}px</span>
      </SettingsRow>
      <SettingsRow hit={hit} scope="local" label="光标">
        <Tabs value={r.cursorStyle} options={CURSOR_TABS} onChange={(v) => edit({ cursorStyle: v })} />
        <span title="闪烁">
          <Switch on={r.cursorBlink} onChange={(v) => edit({ cursorBlink: v })} />
        </span>
      </SettingsRow>
      <SettingsGroup show={!searching}>行为</SettingsGroup>
      {hit('呼出 / 收起', '快捷键 冲突') && (
        <div className="stg-row">
          <div className="stg-lab">
            <span>呼出 / 收起</span>
            {/* 只在真有上游占用时出一行琥珀提示;没有冲突不写说明 */}
            {conflicts.map((c) => (
              <small key={c.who} className="tty-warn">
                {c.who} 也占用了 {formatCombo(combo)},系统层优先,璇玑收不到。{c.fix}
              </small>
            ))}
          </div>
          <div className="stg-ctl">
            <kbd className={cn(conflicts.length > 0 && 'tty-kbd-warn')}>{formatCombo(combo)}</kbd>
            <button className="btn btn-sm" onClick={onGoKeys}>改键</button>
          </div>
          <span className="stg-scope" data-scope="local">本机</span>
        </div>
      )}
      <SettingsRow hit={hit} scope="acct" label="新终端默认目录">
        <Tabs value={prefs.terminal.cwdMode} options={CWD_MODE_TABS}
          onChange={(v) => void patchAccount({ terminal: { ...prefs.terminal, cwdMode: v } })} />
      </SettingsRow>
      <SettingsRow hit={hit} scope="acct" label="切换视图时">
        <Tabs value={prefs.terminal.navMode} options={NAV_MODE_TABS}
          onChange={(v) => void patchAccount({ terminal: { ...prefs.terminal, navMode: v } })} />
      </SettingsRow>
    </>
  );
}

const STOW_TABS = STOW_OPTS.map((v) => ({ v, label: stowLabel(v) }));

const EFFORT_OPTS = ['', ...EFFORT_LEVELS];
const PERM_OPTS = ['default', 'acceptEdits', 'bypassPermissions', 'plan'];
const PERM_LABEL: Record<string, string> = {
  default: 'default(逐项审批)',
  acceptEdits: 'acceptEdits',
  bypassPermissions: 'bypassPermissions(免审批)',
  plan: 'plan',
};

export function Settings({
  open,
  initialSec,
  onClose,
  cwdOptions,
  wall,
  patchWall,
  live2d,
  patchLive2d,
}: {
  open: boolean;
  /** 打开时直接落到的分区(终端浮层的 ⚙);null/缺省 = 停在上次的分区 */
  initialSec?: SecId | null;
  onClose: () => void;
  cwdOptions: string[];
  wall: WallState;
  patchWall: (p: Partial<WallState>) => void;
  live2d: Live2dState;
  patchLive2d: (p: Partial<Live2dState>) => void;
}) {
  const [sec, setSec] = useState<SecId>('dispatch');
  const [q, setQ] = useState('');
  const local = useLocalPrefs();
  const { prefs } = useAccountPrefs();
  /** 模型候选来自后端目录(CLI /model 面板那份);已存的值不在目录里(手输 id)也要显示出来 */
  const { models } = useModelCatalog();
  const modelOpts = useMemo(() => {
    const vals = ['', ...primaryModels(models).map((m) => m.value)];
    return prefs.model && !vals.includes(prefs.model) ? [...vals, prefs.model] : vals;
  }, [models, prefs.model]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  /** 正在录入新键位的动作;null = 没有 */
  const [recording, setRecording] = useState<ActionId | null>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setRecording(null);
    if (initialSec) setSec(initialSec);
    const t = setTimeout(() => searchRef.current?.focus(), 60);
    return () => clearTimeout(t);
  }, [open, initialSec]);

  /** 面板内键盘:录入态优先吃掉一切按键,其次 Esc 关闭、⌘F 聚焦搜索 */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (recording) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setRecording(null);
          return;
        }
        const combo = comboOf(e);
        if (!combo) return; // 只按了修饰键,继续等
        patchLocal({ keymap: { ...local.keymap, [recording]: combo } });
        setRecording(null);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        e.stopPropagation();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, recording, local.keymap, onClose]);

  const searching = q.trim().length > 0;
  const hit = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (...text: (string | undefined)[]) =>
      !s || text.some((t) => (t ?? '').toLowerCase().includes(s));
  }, [q]);

  if (!open) return null;

  const resetSec = async (id: SecId) => {
    if (id === 'dispatch') {
      const { model, effort, autoEffort, perm, cwd, quickAskCwd, bg, wrapupPrompt } = DEFAULT_ACCOUNT;
      await patchAccount({ model, effort, autoEffort, perm, cwd, quickAskCwd, bg, wrapupPrompt });
    } else if (id === 'look') {
      patchLocal({
        fontScale: DEFAULT_LOCAL.fontScale,
        turnHead: DEFAULT_LOCAL.turnHead,
        reduceMotion: DEFAULT_LOCAL.reduceMotion,
        stowIdle: DEFAULT_LOCAL.stowIdle,
        stowDone: DEFAULT_LOCAL.stowDone,
        mdHighlight: DEFAULT_LOCAL.mdHighlight,
        lyrics: DEFAULT_LOCAL.lyrics,
        lyricsOpacity: DEFAULT_LOCAL.lyricsOpacity,
        lyricsTrans: DEFAULT_LOCAL.lyricsTrans,
        lyricsRoma: DEFAULT_LOCAL.lyricsRoma,
      });
      patchWall(WALL_DEFAULTS);
    } else if (id === 'keys') {
      patchLocal({ keymap: { ...KEYMAP_DEFAULTS } });
    } else if (id === 'notify') {
      await patchAccount({ notify: DEFAULT_ACCOUNT.notify });
    } else if (id === 'lark') {
      // 只复位推送时机;启用与白名单是「接没接上」的事实,不是偏好
      await patchAccount({ lark: { ...getAccount().lark, push: DEFAULT_ACCOUNT.lark.push } });
    } else if (id === 'delegate') {
      // 只复位偏好(次数、超时、模型);启停是「让不让用」的决定,测试结论是事实,都不动
      const cur = getAccount().delegate;
      await patchAccount({ delegate: { ...DEFAULT_ACCOUNT.delegate, gemini: { ...DEFAULT_ACCOUNT.delegate.gemini, enabled: cur.gemini.enabled } } });
    } else if (id === 'term') {
      setLook({ ...LOOK_DEFAULTS, height: getTerm().look.height });
      void clearTermImage();
      await patchAccount({ terminal: DEFAULT_ACCOUNT.terminal });
    } else if (id === 'monitor') {
      patchLocal({ cardMem: DEFAULT_LOCAL.cardMem, cardCpu: DEFAULT_LOCAL.cardCpu });
      await patchAccount({ monitor: DEFAULT_ACCOUNT.monitor });
    }
    toast(`「${SECTIONS.find((x) => x.id === id)!.title}」已恢复默认`);
  };

  const SecHead = ({ id }: { id: SecId }) => {
    const s = SECTIONS.find((x) => x.id === id)!;
    return (
      <div className="stg-sec-head">
        <h3>{s.title}</h3>
        <p>{s.desc}</p>
        {id !== 'adv' && (
          <button className="btn btn-quiet" onClick={() => void resetSec(id)}>
            恢复默认
          </button>
        )}
      </div>
    );
  };

  /* ---- 快捷键行 ---- */
  const KeyRow = ({ id }: { id: ActionId }) => {
    const a = KEY_ACTIONS.find((x) => x.id === id)!;
    if (!hit(a.label, a.hint)) return null;
    const combo = local.keymap[id];
    const conflict = findConflict(local.keymap, combo, id);
    const rec = recording === id;
    return (
      <tr className={cn(rec && 'rec', conflict && 'conflict')}>
        <td>
          {a.label}
          {a.hint && <small>{a.hint}</small>}
        </td>
        <td className="k">
          {rec ? null : (
            <>
              {combo ? <kbd>{formatCombo(combo)}</kbd> : <span className="xj-key-none">未设置</span>}
              {conflict && <span className="stg-conf">⚠ 与「{actionLabel(conflict)}」冲突</span>}
            </>
          )}
        </td>
        <td className="a">
          <button onClick={() => setRecording(rec ? null : id)}>{rec ? '取消' : '改键'}</button>
        </td>
      </tr>
    );
  };

  const FixedRow = ({ f }: { f: (typeof FIXED_KEYS)[number] }) =>
    hit(f.label, f.hint) ? (
      <tr className="stg-fixed">
        <td>
          {f.label}
          {f.hint && <small>{f.hint}</small>}
        </td>
        <td className="k">
          {formatKeys(f.keys).map((k, i) => (
            <kbd key={i}>{k}</kbd>
          ))}
        </td>
        <td className="a">
          {f.label === '发送 / 换行' && (
            <button onClick={() => setSec('dispatch')}>去设置</button>
          )}
        </td>
      </tr>
    ) : null;

  const keyGroups = ['全局', '派发', '会话看板'] as const;
  const keysTable = keyGroups.map((g) => {
    const acts = KEY_ACTIONS.filter((a) => a.group === g);
    const fixed = FIXED_KEYS.filter((f) => f.group === g);
    const rows = [
      ...acts.map((a) => <KeyRow key={a.id} id={a.id} />),
      ...fixed.map((f, i) => <FixedRow key={`f${i}`} f={f} />),
    ].filter(Boolean);
    return { g, rows };
  });

  const secShown = (id: SecId) => (searching ? true : sec === id);

  /* 搜索态下把所有分区都摊开,由每行自己决定显隐;命中为零时给空态 */
  const panes = (
    <>
      <section className="stg-sec" hidden={!secShown('dispatch')}>
        {!searching && <SecHead id="dispatch" />}
        <SettingsRow hit={hit}
          label="默认模型"
          desc="现在是「上次用过的」,这里改成固定值后不再随上次漂移"
          scope="acct"
        >
          <DropUp
            down
            portalTo={bodyRef}
            value={prefs.model}
            options={modelOpts}
            labelOf={(v) => (v ? `${modelLabel(models, v)} · ${modelDetail(models, v)}` : '沿用上次用过的')}
            onChange={(v) => void patchAccount({ model: v })}
          />
        </SettingsRow>
        <SettingsRow hit={hit}
          label="默认思考深度"
          desc="新会话的起始档位;会话开始后可在派发页单独调整"
          scope="acct"
        >
          <DropUp
            down
            className="dim"
            portalTo={bodyRef}
            value={prefs.effort}
            options={EFFORT_OPTS}
            labelOf={(v) => v || `自动(${prefs.autoEffort})`}
            renderOf={(v) => <EffortLabel level={v || prefs.autoEffort} text={v || `自动(${prefs.autoEffort})`} />}
            onChange={(v) => void patchAccount({ effort: v })}
          />
        </SettingsRow>
        <SettingsRow hit={hit}
          label="自动思考深度"
          desc="思考深度选「自动」时实际使用的档位,对所有模型生效"
          scope="acct"
        >
          <DropUp
            down
            className="dim"
            portalTo={bodyRef}
            value={prefs.autoEffort}
            options={[...EFFORT_LEVELS]}
            renderOf={(v) => <EffortLabel level={v} />}
            onChange={(v) => void patchAccount({ autoEffort: v })}
          />
        </SettingsRow>
        <SettingsRow hit={hit} label="默认权限模式" desc="后台派发(--bg)固定为 default,不受此项影响" scope="acct">
          <DropUp
            down
            className="dim"
            portalTo={bodyRef}
            value={prefs.perm}
            options={PERM_OPTS}
            labelOf={(v) => PERM_LABEL[v] ?? v}
            onChange={(v) => void patchAccount({ perm: v })}
          />
        </SettingsRow>
        <SettingsRow hit={hit}
          label="默认工作目录"
          desc="候选来自 ~/.claude/projects;不设则用最近一次派发的目录"
          scope="acct"
        >
          <DropUp
            down
            portalTo={bodyRef}
            value={prefs.cwd}
            options={['', ...cwdOptions]}
            labelOf={(v) => v || '最近一次派发的目录'}
            onChange={(v) => void patchAccount({ cwd: v })}
          />
        </SettingsRow>
        <SettingsRow hit={hit}
          label="快速提问目录"
          desc="新会话未选目录时的落点,不绑仓库;留空则退回「候选列表首项」"
          scope="acct"
        >
          <input
            className="input"
            type="text"
            defaultValue={prefs.quickAskCwd}
            spellCheck={false}
            placeholder="~/scratch"
            onBlur={(e) => {
              const raw = e.target.value.trim();
              if (raw === prefs.quickAskCwd) return;
              // 留空 = 关闭该默认,不必校验
              if (!raw) return void patchAccount({ quickAskCwd: '' });
              // 存绝对路径:候选列表里的其它目录都是绝对路径,存 `~` 会让「是否同一个目录」
              // 的比较失败,快速提问标记就再也点不亮
              void api
                .resolvePath(raw)
                .then((r) => {
                  if (!r.isDir) {
                    toast('目录不存在,未保存');
                    e.target.value = prefs.quickAskCwd;
                    return;
                  }
                  e.target.value = r.path;
                  return patchAccount({ quickAskCwd: r.path });
                })
                .catch(() => {
                  toast('路径解析失败,未保存');
                  e.target.value = prefs.quickAskCwd;
                });
            }}
          />
        </SettingsRow>
        <SettingsRow hit={hit} label="默认转后台(--bg)" desc="开启后新会话默认勾选「转后台」" scope="acct">
          <Switch on={prefs.bg} onChange={(v) => void patchAccount({ bg: v })} />
        </SettingsRow>
        <SettingsGroup show={!searching}>输入框</SettingsGroup>
        <SettingsRow hit={hit}
          label="发送键"
          desc="IME 候选中的回车不会触发发送;Ctrl+⏎ 始终等同 ⌘⏎"
          scope="local"
        >
          <Tabs
            value={local.sendKey}
            options={[
              { v: 'mod' as const, label: '⌘⏎ 发送 · Enter 换行' },
              { v: 'enter' as const, label: 'Enter 发送 · ⇧⏎ 换行' },
            ]}
            onChange={(v) => patchLocal({ sendKey: v })}
          />
        </SettingsRow>
        <SettingsRow hit={hit} label="任务总结触发语" desc="输入 /wrapup 时实际发给会话的话" scope="acct">
          <input
            className="input"
            type="text"
            defaultValue={prefs.wrapupPrompt}
            spellCheck={false}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== prefs.wrapupPrompt) void patchAccount({ wrapupPrompt: v });
              else e.target.value = prefs.wrapupPrompt;
            }}
          />
        </SettingsRow>
      </section>

      <section className="stg-sec" hidden={!secShown('look')}>
        {!searching && <SecHead id="look" />}
        <SettingsGroup show={!searching}>壁纸</SettingsGroup>
        <WallpaperFields wall={wall} patch={patchWall} hit={hit} />
        <SettingsGroup show={!searching}>阅读</SettingsGroup>
        <SettingsRow hit={hit} label="正文字号" scope="local">
          <Tabs
            value={local.fontScale}
            options={[
              { v: 'sm' as const, label: '小' },
              { v: 'md' as const, label: '标准' },
              { v: 'lg' as const, label: '大' },
            ]}
            onChange={(v) => patchLocal({ fontScale: v })}
          />
        </SettingsRow>
        <SettingsRow
          hit={hit}
          label="回答高亮"
          desc="给 Claude 回答里的标题与加粗上色,正文与链接不变"
          scope="local"
          extra={
            <div className="stg-peek" aria-hidden="true">
              <div className="md">
                <h2>标题</h2>
                <p>
                  正文里的<strong>加粗</strong>与 <code>行内码</code>,<a>链接</a>
                </p>
              </div>
            </div>
          }
        >
          <Tabs value={local.mdHighlight} options={MD_HL_TABS} onChange={(v) => patchLocal({ mdHighlight: v })} />
        </SettingsRow>
        <SettingsRow hit={hit} label="吸顶轮次头" desc="提问滚出视口后在顶部显示当前轮" scope="local">
          <Switch on={local.turnHead} onChange={(v) => patchLocal({ turnHead: v })} />
        </SettingsRow>
        <SettingsRow hit={hit} label="减少动效" desc="默认跟随系统 prefers-reduced-motion" scope="local">
          <Tabs
            value={local.reduceMotion}
            options={[
              { v: 'system' as const, label: '跟随系统' },
              { v: 'on' as const, label: '开' },
              { v: 'off' as const, label: '关' },
            ]}
            onChange={(v) => patchLocal({ reduceMotion: v })}
          />
        </SettingsRow>
        <SettingsGroup show={!searching}>会话看板</SettingsGroup>
        <SettingsRow hit={hit} label="「空闲」默认展示" desc="折叠态显示最近几张,更早的点列头展开" scope="local">
          <Tabs value={local.stowIdle} options={STOW_TABS} onChange={(v) => patchLocal({ stowIdle: v })} />
        </SettingsRow>
        <SettingsRow hit={hit} label="「已完成」默认展示" desc="同上;归档列通常最长,调大会拉长页面" scope="local">
          <Tabs value={local.stowDone} options={STOW_TABS} onChange={(v) => patchLocal({ stowDone: v })} />
        </SettingsRow>
        <SettingsGroup show={!searching}>歌词</SettingsGroup>
        <LyricsFields hit={hit} />
        <SettingsGroup show={!searching}>看板娘</SettingsGroup>
        <Live2dFields state={live2d} patch={patchLive2d} hit={hit} />
      </section>

      <section className="stg-sec" hidden={!secShown('keys')}>
        {!searching && <SecHead id="keys" />}
        {keysTable.map(({ g, rows }) =>
          rows.length ? (
            <div key={g}>
              <SettingsGroup show={!searching}>{g}</SettingsGroup>
              <table className="stg-keys">
                <tbody>{rows}</tbody>
              </table>
            </div>
          ) : null,
        )}
      </section>

      <section className="stg-sec" hidden={!secShown('notify')}>
        {!searching && <SecHead id="notify" />}
        <SettingsGroup show={!searching}>范围</SettingsGroup>
        <SettingsRow hit={hit} label="璇玑派发的会话" scope="acct">
          <Switch
            on={prefs.notify.dispatched}
            onChange={(v) => void patchAccount({ notify: { ...prefs.notify, dispatched: v } })}
          />
        </SettingsRow>
        <SettingsRow hit={hit} label="定时任务" scope="acct">
          <Switch
            on={prefs.notify.scheduled}
            onChange={(v) => void patchAccount({ notify: { ...prefs.notify, scheduled: v } })}
          />
        </SettingsRow>
        {/* 后端目前只对派发会话与定时任务发通知,终端会话没有产生通知的路径。
            开关照实置灰:一个打开后什么也不会发生的开关,比没有这个开关更糟。 */}
        <SettingsRow hit={hit}
          label="终端里的交互会话"
          desc="后端暂不向终端会话发通知,此项待后续接入"
          scope="acct"
          off
        >
          <Switch on={prefs.notify.terminal} onChange={() => {}} />
        </SettingsRow>
        <SettingsGroup show={!searching}>事件</SettingsGroup>
        <SettingsRow hit={hit} label="需要审批 / blocked" scope="acct">
          <Switch
            on={prefs.notify.blocked}
            onChange={(v) => void patchAccount({ notify: { ...prefs.notify, blocked: v } })}
          />
        </SettingsRow>
        <SettingsRow hit={hit} label="回合结束" scope="acct">
          <Switch
            on={prefs.notify.turnEnd}
            onChange={(v) => void patchAccount({ notify: { ...prefs.notify, turnEnd: v } })}
          />
        </SettingsRow>
        <SettingsRow hit={hit} label="出错退出" scope="acct">
          <Switch
            on={prefs.notify.error}
            onChange={(v) => void patchAccount({ notify: { ...prefs.notify, error: v } })}
          />
        </SettingsRow>
      </section>

      <section className="stg-sec" hidden={!secShown('lark')}>
        {!searching && <SecHead id="lark" />}
        <LarkFields
          hit={hit}
          visible={secShown('lark')}
          searching={searching}
          gotoNotify={() => {
            setQ('');
            setSec('notify');
          }}
        />
      </section>

      <section className="stg-sec" hidden={!secShown('delegate')}>
        {!searching && <SecHead id="delegate" />}
        <DelegateFields hit={hit} visible={secShown('delegate')} searching={searching} portalTo={bodyRef} />
      </section>

      <section className="stg-sec" hidden={!secShown('monitor')}>
        {!searching && <SecHead id="monitor" />}
        <SettingsGroup show={!searching}>指示器</SettingsGroup>
        <SettingsRow hit={hit} scope="acct" label="启用内存监控"
          desc="内存压力等级直接取内核 memorystatus 信号(与活动监视器同源),故不提供阈值设置">
          <Switch on={prefs.monitor.mem} onChange={(v) => setMon({ mem: v })} />
        </SettingsRow>
        <SettingsRow hit={hit} scope="acct" label="启用 CPU 监控" desc="关闭后状态栏不显示 CPU,卡片也不显示 CPU 数字">
          <Switch on={prefs.monitor.cpu} onChange={(v) => setMon({ cpu: v })} />
        </SettingsRow>
        <SettingsGroup show={!searching}>采样</SettingsGroup>
        <SettingsRow hit={hit} scope="acct" label="采样间隔" desc="越短越及时,top 双采样本身约占 1 秒 CPU">
          <Tabs value={prefs.monitor.interval} options={INTERVAL_TABS}
            onChange={(v) => setMon({ interval: v })} />
        </SettingsRow>
        <SettingsRow hit={hit} scope="acct" label="变色防抖"
          desc={`连续 ${prefs.monitor.debounce} 次超阈值才变色 ≈ ${prefs.monitor.debounce * prefs.monitor.interval} 秒`}>
          <Tabs value={prefs.monitor.debounce} options={DEBOUNCE_TABS}
            onChange={(v) => setMon({ debounce: v })} />
        </SettingsRow>
        <SettingsRow hit={hit} scope="acct" label="无人查看时暂停采样" desc="所有璇玑页面都在后台时停采,回到前台立即补采一次">
          <Switch on={prefs.monitor.pauseIdle} onChange={(v) => setMon({ pauseIdle: v })} />
        </SettingsRow>
        <SettingsGroup show={!searching}>派发会话</SettingsGroup>
        <SettingsRow hit={hit} scope="acct" label="空闲自动退出"
          desc={prefs.monitor.idleExit
            ? `验收中 / 空闲的派发会话 ${prefs.monitor.idleExit} 分钟无新消息即结束进程;仅结束进程,卡片与记录保留,下次发消息自动接上(冷启动几秒)`
            : '已关闭:派发会话回合结束后进程常驻,直到在看板上关闭或后端重启'}>
          <Tabs value={prefs.monitor.idleExit} options={IDLE_EXIT_TABS} onChange={(v) => setMon({ idleExit: v })} />
        </SettingsRow>
        <SettingsGroup show={!searching}>CPU 阈值</SettingsGroup>
        <CpuThresholdRows hit={hit} off={!prefs.monitor.cpu} />
        <SettingsGroup show={!searching}>会话卡片</SettingsGroup>
        <SettingsRow hit={hit} scope="local" label="显示内存" desc="偏高 = 进程树 ≥ 1G" off={!prefs.monitor.mem}>
          <Tabs value={local.cardMem} options={CARD_TABS} onChange={(v) => patchLocal({ cardMem: v })} />
        </SettingsRow>
        <SettingsRow hit={hit} scope="local" label="显示 CPU" off={!prefs.monitor.cpu}
          desc={`偏高 = 占整机 ≥ 黄色阈值 ${prefs.monitor.cpuWarn}%,或单会话 ≥ 50%(半个核)`}>
          <Tabs value={local.cardCpu} options={CARD_TABS} onChange={(v) => patchLocal({ cardCpu: v })} />
        </SettingsRow>
      </section>

      <section className="stg-sec" hidden={!secShown('term')}>
        {!searching && <SecHead id="term" />}
        <TerminalFields hit={hit} searching={searching} onGoKeys={() => setSec('keys')} />
      </section>

      <section className="stg-sec" hidden={!secShown('adv')}>
        {!searching && <SecHead id="adv" />}
        <SettingsRow hit={hit}
          label="清空本机偏好"
          desc="外观、快捷键、发送键回到默认;账户偏好与壁纸图片不受影响"
          scope="local"
        >
          <button
            className="btn btn-sm btn-danger"
            onClick={async () => {
              if (!(await confirmBox('清空本机偏好?外观、快捷键、发送键将回到默认。'))) return;
              patchLocal(DEFAULT_LOCAL);
              toast('本机偏好已清空');
            }}
          >
            清空…
          </button>
        </SettingsRow>
        {!searching && (
          <div className="stg-storage">
            本机偏好存 <code>localStorage</code> 的 <code>xuanji.prefs</code>,壁纸另存{' '}
            <code>xuanji.wall</code> 与 IndexedDB <code>xuanji/wallpaper</code>;账户偏好存后端
            SQLite <code>meta</code> 表,经 <code>GET/PUT /api/prefs</code>。两者都不写{' '}
            <code>~/.claude</code>。后端端口与数据目录由环境变量 <code>XUANJI_PORT</code>、
            <code>XUANJI_DATA_DIR</code> 决定,不在此处。
          </div>
        )}
      </section>
    </>
  );

  return (
    <>
      <div className="backdrop show" onClick={onClose} />
      <div className="modal stg-modal show" role="dialog" aria-modal="true" aria-label="设置">
        <div className="stg-head">
          <h2>设置</h2>
          <div className="stg-search">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <circle cx="7" cy="7" r="4.5" />
              <path d="M10.5 10.5L14 14" strokeLinecap="round" />
            </svg>
            <input
              ref={searchRef}
              className="input"
              type="search"
              placeholder="搜索设置项…(如 模型、发送、壁纸)"
              aria-label="搜索设置项"
              spellCheck={false}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <kbd>⌘F</kbd>
          </div>
          <button className="x-btn" aria-label="关闭" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="stg-body" ref={bodyRef}>
          <nav className="stg-nav" aria-label="设置分区">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                className={!searching && sec === s.id ? 'active' : ''}
                onClick={() => {
                  setQ('');
                  setSec(s.id);
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                  <path d={s.icon} />
                </svg>
                {s.label}
              </button>
            ))}
            <div className="stg-nav-foot">
              <span className="stg-legend">
                <span className="stg-scope" data-scope="local">
                  本机
                </span>
                仅此浏览器
              </span>
              <span className="stg-legend">
                <span className="stg-scope" data-scope="acct">
                  账户
                </span>
                跨设备同步
              </span>
            </div>
          </nav>
          <div className="stg-pane">{panes}</div>
        </div>
      </div>
    </>
  );
}
