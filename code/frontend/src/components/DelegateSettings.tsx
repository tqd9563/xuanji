/**
 * 设置 › 委派:外部 agent 的启停、默认模型、连通与只读测试,以及每轮次数、超时、产物目录。
 * 规范见 DESIGN.md「委派」;这里的事实(装没装、测没测过)来自后端 /api/delegate/overview,
 * 偏好(启停、模型、次数、超时)走账户偏好。
 */
import { useEffect, useState, type RefObject } from 'react';
import { api } from '@/api/client';
import type { DelegateAgentStatus, DelegateTestCheck } from '@/api/types';
import { DropUp } from '@/components/DropUp';
import { fmtBytes } from '@/lib/delegate';
import { refreshDelegateOverview, useDelegateOverview } from '@/lib/delegate-agents';
import { getAccount, loadAccount, patchAccount, useAccountPrefs } from '@/lib/prefs';
import { SettingsGroup, SettingsRow, Switch, Tabs } from './Settings';

type StepState = 'wait' | 'run' | 'ok' | 'bad';
interface Step {
  k: string;
  s: StepState;
  v: string;
}
const ICON: Record<StepState, string> = { ok: '✓', bad: '✕', run: '●', wait: '·' };
const STEP_KEYS = ['认证', '读取', '越权探针'] as const;

/** 没在本次打开期间跑过测试时,按上次的结论还原三行(细节文案后端没存,用标准说法) */
function stepsFromLast(a: DelegateAgentStatus | undefined): Step[] | null {
  const t = a?.lastTest;
  if (!t) return null;
  const okText = ['正常', '能读项目里的文件;被 .gitignore 挡住的读不到(属正常)', '退出只读、写文件、执行命令三样工具都不在它手里'];
  const badText = { auth: '失败 · 在终端里跑一次 gemini 确认登录状态或 API 密钥', read: '没能读出测试文件的内容', probe: '未拦住 · 只读约束失效,已自动停用' };
  const failedAt = t.failed === 'auth' ? 0 : t.failed === 'read' ? 1 : t.failed === 'probe' ? 2 : 3;
  return STEP_KEYS.map((k, i) =>
    i < failedAt ? { k, s: 'ok', v: okText[i]! } : i === failedAt ? { k, s: 'bad', v: badText[t.failed!] } : { k, s: 'wait', v: '未进行' },
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
function lastLine(a: DelegateAgentStatus | undefined): string {
  const t = a?.lastTest;
  if (!t) return '还没有测试过。测试会真的起两次 Gemini,约半分钟';
  const d = new Date(t.at);
  const when = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (t.ok) return `上次 ${when} 通过 · 认证正常,越权探针被拦截`;
  return `上次 ${when} 未通过 · ${t.failed === 'auth' ? '认证问题' : t.failed === 'read' ? '读取失败' : '只读约束失效'}`;
}

export function DelegateFields({
  hit,
  visible,
  searching,
  portalTo,
}: {
  hit: (...text: (string | undefined)[]) => boolean;
  visible: boolean;
  searching: boolean;
  portalTo: RefObject<HTMLElement | null>;
}) {
  const { prefs } = useAccountPrefs();
  const dp = prefs.delegate;
  const o = useDelegateOverview();
  const gemini = o.agents.find((a) => a.id === 'gemini');
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [testing, setTesting] = useState(false);

  // 每次打开这个分区都重新查一次:装没装、测试结论、产物占用都可能在别处变了
  useEffect(() => {
    if (visible) void refreshDelegateOverview();
  }, [visible]);

  const setDelegate = (p: Partial<typeof dp>) => patchAccount({ delegate: { ...getAccount().delegate, ...p } });
  const setGemini = async (p: Partial<typeof dp.gemini>) => {
    await patchAccount({ delegate: { ...getAccount().delegate, gemini: { ...getAccount().delegate.gemini, ...p } } });
    void refreshDelegateOverview();
  };

  const runTest = async () => {
    setTesting(true);
    const at = (i: number, s: StepState, v: string) => setSteps((cur) => (cur ?? []).map((x, j) => (j === i ? { ...x, s, v } : x)));
    const put = (i: number, c: DelegateTestCheck) => at(i, c.ok ? 'ok' : 'bad', c.detail);
    setSteps([
      { k: '认证', s: 'run', v: '进行中…' },
      { k: '读取', s: 'wait', v: '等待' },
      { k: '越权探针', s: 'wait', v: '等待' },
    ]);
    try {
      const a = await api.delegateTest('gemini', 'access');
      if (a.auth) put(0, a.auth);
      if (a.read) put(1, a.read);
      else at(1, 'wait', '未进行');
      if (a.auth?.ok && a.read?.ok) {
        at(2, 'run', '进行中…');
        const b = await api.delegateTest('gemini', 'probe');
        if (b.probe) put(2, b.disabled ? { ok: false, detail: `${b.probe.detail}。只读约束失效,已自动停用 Gemini` } : b.probe);
        // 探针没拦住时后端会把它停用:把账户偏好重新拉一遍,开关才会跟着变
        if (b.disabled) await loadAccount();
      } else {
        at(2, 'wait', '未进行');
      }
    } catch (e) {
      setSteps((cur) => (cur ?? []).map((x) => (x.s === 'run' ? { ...x, s: 'bad', v: `测试没能完成:${e instanceof Error ? e.message : String(e)}` } : x)));
    } finally {
      setTesting(false);
      void refreshDelegateOverview();
    }
  };

  if (o.off) {
    return hit('委派') ? (
      <div className="stg-row">
        <div className="stg-lab">
          <span>委派已整体关闭</span>
          <small>
            后端以 <code>XUANJI_DELEGATE=off</code> 启动;去掉这个环境变量并重启后端后,这里才有可配置的内容
          </small>
        </div>
      </div>
    ) : null;
  }

  const shown = steps ?? stepsFromLast(gemini);
  const conn: { s: 'ok' | 'bad' | 'none'; text: string } = !gemini?.installed
    ? { s: 'none', text: '未安装' }
    : gemini.lastTest && !gemini.lastTest.ok
      ? { s: 'bad', text: gemini.lastTest.failed === 'probe' ? '只读失效 · 已停用' : gemini.lastTest.failed === 'auth' ? '认证失败' : '读取失败' }
      : { s: 'ok', text: '可用' };
  const off = !dp.gemini.enabled;

  return (
    <>
      <SettingsGroup show={!searching}>已接入</SettingsGroup>
      {hit('Gemini CLI', 'gemini') && (
        <div className="stg-row">
          <div className="stg-lab">
            <span>Gemini CLI</span>
            <small className="xj-dg-det">
              {gemini?.installed
                ? `gemini ${gemini.version ?? '(版本未知)'} · ${gemini.path}`
                : '没找到 gemini 命令;装好 Gemini CLI,或用环境变量 XUANJI_GEMINI_CLI 指定路径后重启后端'}
            </small>
          </div>
          <div className="stg-ctl">
            <span className="xj-dg-conn" data-s={conn.s}>
              <i aria-hidden />
              <span>{conn.text}</span>
            </span>
          </div>
          <span className="stg-scope" data-scope="acct">
            账户
          </span>
        </div>
      )}
      <SettingsRow hit={hit} label="允许点名 @gemini" desc="关闭后输入 @ 不再列出它,Claude 也调不动;已有的委派记录与草稿保留" scope="acct">
        <Switch on={dp.gemini.enabled} onChange={(v) => void setGemini({ enabled: v })} />
      </SettingsRow>
      <SettingsRow hit={hit} label="默认模型" desc="跟随 = 用 Gemini CLI 自己配置的模型,厂商换代不用回来改" scope="acct" off={off}>
        <DropUp
          down
          portalTo={portalTo}
          value={dp.gemini.model}
          options={['', ...(gemini?.models ?? []).filter(Boolean)]}
          labelOf={(v) => v || `跟随 CLI${gemini?.defaultModel ? ` · ${gemini.defaultModel}` : ''}`}
          onChange={(v) => void setGemini({ model: v })}
        />
      </SettingsRow>
      {hit('连通与只读测试', '认证 读取 越权探针') && (
        <div className="stg-row xj-dg-wrap">
          <div className="stg-lab">
            <span>连通与只读测试</span>
            <small>{testing ? '测试中 · 要真的起两次 Gemini,约半分钟' : lastLine(gemini)}</small>
          </div>
          <div className="stg-ctl">
            {/* 停用状态下也能点:只读失效被自动停用后,修好了要有入口重新验证 */}
            <button className="btn btn-sm" disabled={testing || !gemini?.installed} onClick={() => void runTest()}>
              {testing ? '测试中…' : shown ? '重新测试' : '运行测试'}
            </button>
          </div>
          <span className="stg-scope" data-scope="acct">
            账户
          </span>
          {shown && (
            <ul className="xj-dg-test" aria-live="polite">
              {shown.map((x) => (
                <li key={x.k} data-s={x.s}>
                  <span className="ic">{ICON[x.s]}</span>
                  <span className="k">{x.k}</span>
                  <span className="v">{x.v}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <SettingsGroup show={!searching}>通用</SettingsGroup>
      <SettingsRow hit={hit} label="每轮最多委派" desc="一条点名消息之内,Claude 最多能成功交给同一个 agent 几次;2 次够做一轮复核或返工" scope="acct">
        <Tabs
          value={dp.maxCalls}
          options={([1, 2, 3, 5] as const).map((v) => ({ v, label: `${v} 次` }))}
          onChange={(v) => void setDelegate({ maxCalls: v })}
        />
      </SettingsRow>
      <SettingsRow hit={hit} label="单次超时" desc="到时终止,并把已经产出的部分交回" scope="acct">
        <Tabs
          value={dp.timeoutMin}
          options={([5, 15, 30] as const).map((v) => ({ v, label: `${v} 分钟` }))}
          onChange={(v) => void setDelegate({ timeoutMin: v })}
        />
      </SettingsRow>
      <SettingsRow hit={hit} label="产物目录" desc="答复原文与文档草稿,按委派编号分目录;不自动清理" scope="acct">
        <span className="xj-dg-det" title={o.stats?.dir ?? undefined}>
          {o.stats ? `${o.stats.dir} · ${o.stats.count} 次委派 · ${fmtBytes(o.stats.bytes)}` : '—'}
        </span>
      </SettingsRow>

      {o.pending.length > 0 && <SettingsGroup show={!searching}>尚未接入</SettingsGroup>}
      {o.pending.map(
        (p) =>
          hit(p.label) && (
            <div className="stg-row" key={p.id}>
              <div className="stg-lab">
                <span>{p.label}</span>
                <small className="xj-dg-det">
                  已检测到 {p.id}
                  {p.version ? ` ${p.version}` : ''} · 适配器还没做,暂不能点名
                </small>
              </div>
              <div className="stg-ctl">
                <span className="xj-dg-conn" data-s="none">
                  <i aria-hidden />
                  <span>未接入</span>
                </span>
              </div>
              <span className="stg-scope" data-scope="acct">
                账户
              </span>
            </div>
          ),
      )}
    </>
  );
}
