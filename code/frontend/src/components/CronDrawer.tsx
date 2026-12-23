/**
 * 定时任务详情抽屉(2026-12-16 原型获批):点列表行打开,详情与编辑同处一屏。
 * 璇玑任务可改名称 / Prompt / 目录 / 模型 / 执行时间 / 权限 / 预算 / 飞书通知,下接运行历史;
 * launchd 任务可改显示名(只存璇玑库)与执行时间(备份后改写 plist 并重新加载),命令只读,下接日志。
 * 开关不在这里——列表行尾是唯一入口。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/api/client';
import type { CronPreview, LaunchdLogTail, NotifyBotsList, ScheduledJob, ScheduledRun } from '@/api/types';
import { confirmBox, Drawer, toast } from '@/components/shared';
import { DropUp } from '@/components/DropUp';
import { NotifyBotDD } from '@/components/LarkBots';
import { OPEN_SETTINGS_EVENT, resolveNotify } from '@/lib/notify-bots';
import {
  BUDGETS,
  DRAWER_CRON_CHIPS,
  fmtNext,
  fmtStamp,
  KIND_LABEL,
  MODELS,
  PERM_LABEL,
  PERMS,
  SRC_LABEL,
  type CronRow,
} from '@/lib/crons';

export interface ReplayTarget {
  sessionId: string;
  cwd: string;
  status: string;
  dispatchId: string | null;
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** datetime-local 需要的本地时间串(无时区后缀) */
function toLocalInput(ts: number | null): string {
  if (ts == null) return '';
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- 执行时间字段:快捷选项 + 表达式 + 后端实时预览(展开规则只在后端一处) ----------

function CronField({
  value,
  onChange,
  target,
  onValidity,
}: {
  value: string;
  onChange: (v: string) => void;
  target: 'launchd' | 'xuanji';
  onValidity: (ok: boolean) => void;
}) {
  const [pv, setPv] = useState<CronPreview | null>(null);
  const cb = useRef(onValidity);
  cb.current = onValidity;
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api
        .cronPreview(value, target)
        .then((r) => {
          if (!alive) return;
          setPv(r);
          cb.current(r.ok);
        })
        .catch(() => {
          /* 预览失败不拦保存:后端保存时还会再校验一次 */
        });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [value, target]);
  const bad = pv && !pv.ok;
  return (
    <div className="pl-field" style={{ marginTop: 16 }}>
      <label htmlFor="crn-f-cron">执行时间</label>
      <div className="time-chips">
        {DRAWER_CRON_CHIPS.map(([x, l]) => (
          <button key={x} className={value.trim() === x ? 'active' : ''} onClick={() => onChange(x)}>
            {l}
          </button>
        ))}
      </div>
      <input
        id="crn-f-cron"
        className="input crn-expr"
        value={value}
        aria-invalid={!!bad}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
      {pv && !pv.ok && (
        <div className="crn-err" role="alert">
          ⚠ {pv.error}
        </div>
      )}
      {pv && pv.ok && (
        <div className="crn-expand">
          {pv.summary && `${pv.summary} · `}下次 <b style={{ color: 'var(--jade)' }}>{fmtNext(pv.nextRunAt)}</b>
          {target === 'launchd' && pv.ticks.length > 0 && (
            <div className="crn-ticks">
              {pv.ticks.slice(0, 14).map((t) => (
                <span key={t}>{t}</span>
              ))}
              {pv.ticks.length > 14 && <em>… 共 {pv.ticks.length} 个</em>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- 璇玑任务 ----------

interface XjDraft {
  name: string;
  prompt: string;
  cwd: string;
  model: string;
  perm: string;
  budget: string;
  cron: string;
  runAt: string;
  notify: string;
}

const xjInit = (j: ScheduledJob): XjDraft => ({
  name: j.name,
  prompt: j.prompt,
  cwd: j.cwd,
  model: j.model ?? MODELS[0]!,
  perm: j.permissionMode,
  budget: String(j.maxBudgetUsd ?? 'unlimited'),
  cron: j.cronExpr ?? '',
  runAt: toLocalInput(j.runAt),
  notify: j.notifyBot ?? 'none',
});

function RunsTable({ job, onReplay }: { job: ScheduledJob; onReplay: (t: ReplayTarget) => void }) {
  const [data, setData] = useState<{ runs: ScheduledRun[]; total: number } | null>(null);
  const load = (limit?: number) =>
    api
      .scheduleRuns(job.id, limit)
      .then(setData)
      .catch(() => {
        /* 静默:兜底展示「尚未运行」 */
      });
  useEffect(() => {
    void load(7);
    // 状态变化(跑完一期)时重拉
  }, [job.id, job.status, job.updatedAt]);
  if (!data || data.runs.length === 0) {
    return <div style={{ fontSize: '0.75rem', color: 'var(--faint)' }}>尚未运行,无历史记录。</div>;
  }
  const PILL: Record<ScheduledRun['status'], [string, string]> = {
    done: ['pill-done', '成功'],
    running: ['pill-run', '运行中'],
    blocked: ['pill-blk', '审批中'],
    missed: ['pill-blk', '错过'],
    error: ['pill-err', '失败'],
  };
  return (
    <>
      <table className="runs">
        <thead>
          <tr>
            <th>{job.kind === 'cron' ? '计划时间' : '时间'}</th>
            <th>耗时</th>
            <th>成本</th>
            <th>结果会话</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {data.runs.map((r) => (
            <tr key={r.id}>
              <td>
                {fmtStamp(r.scheduledFor)}
                {r.error && <div style={{ color: 'var(--red)', fontSize: '0.6875rem', marginTop: 2 }}>{r.error}</div>}
              </td>
              <td>{r.durationMs != null ? `${(r.durationMs / 1000).toFixed(1)}s` : r.status === 'running' ? '进行中' : '—'}</td>
              <td>{r.costUsd != null ? `$${r.costUsd.toFixed(2)}` : '—'}</td>
              <td>
                {r.sessionId ? (
                  <button
                    className="sid"
                    onClick={() => onReplay({ sessionId: r.sessionId!, cwd: job.cwd, status: r.status, dispatchId: r.liveDispatchId ?? null })}
                  >
                    {r.sessionId.slice(0, 8)}
                  </button>
                ) : (
                  '—'
                )}
              </td>
              <td>
                <span className={`pill ${PILL[r.status][0]}`}>
                  <span className="dot" />
                  {PILL[r.status][1]}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.total > data.runs.length && (
        <button className="runs-more" onClick={() => void load(data.total)}>
          查看全部 {data.total} 期运行 →
        </button>
      )}
    </>
  );
}

// ---------- launchd 日志 ----------

function LaunchdLogs({ label, refreshKey }: { label: string; refreshKey: string }) {
  const [logs, setLogs] = useState<{ out: LaunchdLogTail | null; err: LaunchdLogTail | null } | null>(null);
  const [tab, setTab] = useState<'out' | 'err' | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .launchdLogs(label)
      .then((r) => alive && setLogs(r))
      .catch(() => alive && setLogs({ out: null, err: null }));
    return () => {
      alive = false;
    };
  }, [label, refreshKey]);
  if (!logs) return null;
  const same = logs.out?.path != null && logs.out.path === logs.err?.path;
  // 默认看有内容的那份:stderr 有字先看 stderr(Python 的 logging 默认写 stderr)
  const cur = same ? 'out' : (tab ?? (logs.err?.text ? 'err' : 'out'));
  const t = cur === 'out' ? logs.out : logs.err;
  return (
    <div className="drawer-sec">
      <div className="crn-log-head">
        <h3>日志</h3>
        {same ? (
          <span style={{ fontSize: '0.6875rem', color: 'var(--faint)' }}>stdout / stderr 同一文件</span>
        ) : (
          <span className="crn-tabs">
            <button aria-pressed={cur === 'out'} onClick={() => setTab('out')}>
              stdout
            </button>
            <button aria-pressed={cur === 'err'} onClick={() => setTab('err')}>
              stderr
            </button>
          </span>
        )}
        {t && (
          <span className="mono" title={t.path}>
            {t.path}
          </span>
        )}
      </div>
      {!t ? (
        <div className="crn-log empty">plist 没有配置这份输出(StandardOutPath / StandardErrorPath)。</div>
      ) : !t.exists ? (
        <div className="crn-log empty">日志文件不存在(任务未加载或从未运行)。</div>
      ) : t.text === '' ? (
        <div className="crn-log empty">
          文件为空{t.mtime ? `,最近写入 ${fmtStamp(t.mtime)}` : ''}。脚本可能把输出写到了别处。
        </div>
      ) : (
        <div className="crn-log" tabIndex={0}>
          {t.text}
        </div>
      )}
    </div>
  );
}

// ---------- 抽屉本体 ----------

export function CronDrawer({
  row,
  open,
  onClose,
  onChanged,
  cwdOptions,
  bots,
  onReplay,
}: {
  row: CronRow | null;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  cwdOptions: string[];
  bots: NotifyBotsList | null;
  onReplay: (t: ReplayTarget) => void;
}) {
  const xj = row?.xj;
  const ld = row?.ld;
  const [xd, setXd] = useState<XjDraft | null>(null);
  const [ldAlias, setLdAlias] = useState('');
  const [ldCron, setLdCron] = useState('');
  const [cronOk, setCronOk] = useState(true);
  const [busy, setBusy] = useState(false);

  // 换了一行才重置草稿;同一行被轮询刷新时保留正在编辑的内容。
  // 在渲染期同步重置(派生状态),不放 effect:effect 晚一帧,首帧会拿空串去请求预览、闪一下「需要 5 段」的红字
  const [draftKey, setDraftKey] = useState<string | null>(null);
  if (row && row.key !== draftKey) {
    setDraftKey(row.key);
    setXd(xj ? xjInit(xj) : null);
    setLdAlias(ld?.alias ?? '');
    setLdCron(ld?.cron ?? '');
    setCronOk(true);
  }

  const ended = !!row?.ended;
  const xjDirty = !!(xj && xd && JSON.stringify(xd) !== JSON.stringify(xjInit(xj)));
  const aliasDirty = !!ld && ldAlias.trim() !== (ld.alias ?? '');
  const cronDirty = !!ld && ld.kind === 'cron' && ld.cron != null && ldCron.trim() !== ld.cron;
  const dirty = xjDirty || aliasDirty || cronDirty;
  const xjLocked = !!xj && (xj.status === 'running' || xj.status === 'blocked');
  const timeBad = (xj?.kind === 'cron' || cronDirty) && !cronOk;
  const canSave = dirty && !busy && !timeBad && !xjLocked && (!xd || xd.name.trim() !== '');

  const save = async () => {
    if (!row || !canSave) return;
    setBusy(true);
    try {
      if (xj && xd) {
        await api.updateSchedule(xj.id, {
          name: xd.name.trim(),
          prompt: xd.prompt,
          cwd: xd.cwd,
          model: xd.model,
          permissionMode: xd.perm,
          maxBudgetUsd: xd.budget === 'unlimited' ? null : Number(xd.budget),
          ...(xj.kind === 'cron' ? { cronExpr: xd.cron.trim() } : { runAt: xd.runAt ? new Date(xd.runAt).getTime() : null }),
          notifyBot: xd.notify,
        });
        toast('已保存');
      } else if (ld) {
        if (cronDirty) {
          const ok = await confirmBox(
            `修改「${row.name}」的执行时间?\n${ld.cron} → ${ldCron.trim()}\n\n会先备份 plist 到 ~/.xuanji/launchd-backup/,改写 StartCalendarInterval 后重新加载。`,
          );
          if (!ok) return;
        }
        await api.updateLaunchd(ld.label, {
          ...(cronDirty ? { cron: ldCron.trim() } : {}),
          ...(aliasDirty ? { alias: ldAlias.trim() || null } : {}),
        });
        toast(cronDirty ? '已保存并重新加载' : '已保存显示名');
      }
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  // ⌘Enter / Ctrl+Enter 保存
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void saveRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const guardedClose = async () => {
    if (dirty && !(await confirmBox(`「${row?.name}」有未保存的修改,放弃?`))) return;
    onClose();
  };

  const runNow = async () => {
    if (!row) return;
    try {
      if (xj) await api.runScheduleNow(xj.id);
      else if (ld) await api.launchdOp(ld.label, 'kickstart');
      toast(ld ? `已触发 launchctl kickstart · ${row.name}` : `已触发一次立即运行 · ${row.name}`);
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const restart = async () => {
    if (!ld || !(await confirmBox(`重启常驻任务「${row?.name}」?\n进程被终止后由 launchd 立即拉起(kickstart -k)。`))) return;
    try {
      await api.launchdOp(ld.label, 'restart');
      toast('已重启');
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const remove = async () => {
    if (!xj || !(await confirmBox(`删除任务「${xj.name}」?\n定义与运行历史一并删除,不可恢复。`))) return;
    try {
      await api.deleteSchedule(xj.id);
      toast('已删除');
      onClose();
      onChanged();
    } catch (e) {
      toast(errMsg(e));
    }
  };

  const nr = useMemo(() => resolveNotify(xd?.notify ?? 'none', bots), [xd?.notify, bots]);

  if (!row) return null;

  const notice = (() => {
    if (xj?.status === 'blocked' && xj.resultSessionId)
      return (
        <div className="crn-amber">
          <span>◷</span>
          <span>已挂起等审批:{xj.lastError || '会话正在等待权限确认'}。</span>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => onReplay({ sessionId: xj.resultSessionId!, cwd: xj.cwd, status: 'blocked', dispatchId: xj.liveDispatchId ?? null })}
          >
            去审批
          </button>
        </div>
      );
    if (xj?.status === 'fused')
      return (
        <div className="crn-red">
          <span>⚠</span>
          <span>
            连续 {xj.consecutiveFailures} 次失败,已自动关闭{xj.lastError ? `:${xj.lastError}` : ''}。修好后在列表里把开关拨回即可恢复。
          </span>
        </div>
      );
    if (xj?.status === 'missed')
      return (
        <div className="crn-amber">
          <span>◷</span>
          <span>电脑睡眠错过触发,且超出 30 分钟补跑宽限期。</span>
          <button className="btn btn-sm" onClick={() => void runNow()}>
            立即补跑
          </button>
        </div>
      );
    if (xj?.status === 'error' && xj.lastError)
      return (
        <div className="crn-red">
          <span>⚠</span>
          <span>运行失败:{xj.lastError}</span>
        </div>
      );
    if (ld?.kind === 'daemon' && ld.on && !ld.running)
      return (
        <div className="crn-red">
          <span>⚠</span>
          <span>常驻进程已退出(退出码 {ld.lastExit ?? '?'}),launchd 正按 ThrottleInterval 节流重启;启动即崩通常看 stderr 就够了。</span>
        </div>
      );
    if (ld?.kind === 'cron' && ld.on && !ld.running && ld.lastExit != null && ld.lastExit !== 0)
      return (
        <div className="crn-red">
          <span>⚠</span>
          <span>上次运行以退出码 {ld.lastExit} 结束,见下方日志。</span>
        </div>
      );
    return null;
  })();

  const kindTag = (
    <>
      <span className={`crn-src ${row.src}`}>{SRC_LABEL[row.src]}</span>
      <span className={`crn-kind ${row.kind}`}>{KIND_LABEL[row.kind]}</span>
    </>
  );
  const title = ld ? ldAlias.trim() || ld.name : row.name;

  const xjBody = xj && xd && (
    <>
      {notice}
      {ended && (
        <div className="crn-mute">
          <span>◌</span>
          <span>一次性任务已结束,内容只读。要再跑一次用底部「立即运行」。</span>
        </div>
      )}
      {xjLocked && (
        <div className="crn-mute">
          <span>◌</span>
          <span>本期正在运行,结束后才能编辑。</span>
        </div>
      )}
      <div className="pl-field">
        <label htmlFor="crn-f-name">名称</label>
        <input id="crn-f-name" className="input" style={{ width: '100%' }} value={xd.name} disabled={ended} onChange={(e) => setXd({ ...xd, name: e.target.value })} />
      </div>
      <div className="pl-field">
        <label htmlFor="crn-f-prompt">Prompt(发给 Claude 的指令)</label>
        <textarea
          id="crn-f-prompt"
          className="pl-body"
          style={{ minHeight: 120 }}
          value={xd.prompt}
          disabled={ended}
          onChange={(e) => setXd({ ...xd, prompt: e.target.value })}
        />
      </div>
      <div className="pl-row">
        <div className="pl-field">
          <label>工作目录(cwd)</label>
          {ended ? (
            <input className="input mono" style={{ width: '100%' }} value={xd.cwd} disabled />
          ) : (
            <DropUp id="crn-f-cwd" down value={xd.cwd} options={cwdOptions.includes(xd.cwd) ? cwdOptions : [xd.cwd, ...cwdOptions]} onChange={(v) => setXd({ ...xd, cwd: v })} />
          )}
        </div>
        <div className="pl-field">
          <label>模型</label>
          {ended ? (
            <input className="input mono" style={{ width: '100%' }} value={xd.model} disabled />
          ) : (
            <DropUp id="crn-f-model" down value={xd.model} options={MODELS} onChange={(v) => setXd({ ...xd, model: v })} />
          )}
        </div>
      </div>
      {xj.kind === 'cron' ? (
        <CronField value={xd.cron} onChange={(v) => setXd({ ...xd, cron: v })} target="xuanji" onValidity={setCronOk} />
      ) : (
        <div className="pl-field" style={{ marginTop: 16 }}>
          <label htmlFor="crn-f-at">执行时间</label>
          <input id="crn-f-at" className="input mono" type="datetime-local" value={xd.runAt} disabled={ended} onChange={(e) => setXd({ ...xd, runAt: e.target.value })} />
        </div>
      )}
      <div className="pl-row" style={{ marginTop: 16 }}>
        <div className="pl-field">
          <label>权限模式</label>
          {ended ? (
            <input className="input" style={{ width: '100%' }} value={PERM_LABEL[xd.perm] ?? xd.perm} disabled />
          ) : (
            <DropUp id="crn-f-perm" down value={xd.perm} options={PERMS} labelOf={(v) => PERM_LABEL[v] ?? v} onChange={(v) => setXd({ ...xd, perm: v })} />
          )}
        </div>
        <div className="pl-field">
          <label>预算上限</label>
          {ended ? (
            <input className="input" style={{ width: '100%' }} value={BUDGETS.find(([, b]) => String(b ?? 'unlimited') === xd.budget)?.[0] ?? xd.budget} disabled />
          ) : (
            <DropUp
              id="crn-f-budget"
              down
              value={xd.budget}
              options={BUDGETS.map(([, b]) => String(b ?? 'unlimited'))}
              labelOf={(v) => BUDGETS.find(([, b]) => String(b ?? 'unlimited') === v)?.[0] ?? v}
              onChange={(v) => setXd({ ...xd, budget: v })}
            />
          )}
        </div>
      </div>
      {!ended && (
        <div className="pl-field lb-notify" style={{ marginTop: 16 }}>
          <label>飞书通知</label>
          <NotifyBotDD
            value={xd.notify}
            list={bots}
            onChange={(v) => setXd({ ...xd, notify: v })}
            onManage={() => {
              onClose();
              window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { sec: 'lark' } }));
            }}
          />
          {nr.kind === 'gone' && (
            <div className="notice-amber">
              <span>⚠</span>
              <span>
                所选机器人「{nr.goneName}」已移除,将改用默认({nr.bot?.name ?? '璇玑'})。
              </span>
            </div>
          )}
        </div>
      )}
      <div className="drawer-sec">
        <h3>运行历史</h3>
        <RunsTable job={xj} onReplay={onReplay} />
      </div>
    </>
  );

  const ldBody = ld && (
    <>
      {notice}
      {!ld.on && (
        <div className="crn-mute">
          <span>◌</span>
          <span>已关闭:launchd 不会加载这个任务,重启电脑后也保持关闭;plist 原样保留。</span>
        </div>
      )}
      <div className="pl-field">
        <label htmlFor="crn-f-alias">显示名</label>
        <input id="crn-f-alias" className="input" style={{ width: '100%' }} value={ldAlias} placeholder={ld.name} onChange={(e) => setLdAlias(e.target.value)} />
      </div>
      <div className="pl-field">
        <label>
          命令<span className="crn-ro">只读</span>
        </label>
        <div className="crn-cmd">{ld.program || '—'}</div>
      </div>
      {ld.kind === 'daemon' ? (
        <div className="pl-field" style={{ marginTop: 16 }}>
          <label>执行方式</label>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>KeepAlive 常驻,无执行时间;退出后由 launchd 自动拉起。</div>
        </div>
      ) : ld.cron != null ? (
        <CronField value={ldCron} onChange={setLdCron} target="launchd" onValidity={setCronOk} />
      ) : (
        <div className="pl-field" style={{ marginTop: 16 }}>
          <label>
            执行时间<span className="crn-ro">只读</span>
          </label>
          <div style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{ld.scheduleText ?? '—'},这里不支持修改,请直接编辑 plist。</div>
        </div>
      )}
      <div className="drawer-sec">
        <h3>plist</h3>
        <div className="crn-kv">
          <span>Label</span>
          <b>{ld.label}</b>
          <span>文件</span>
          <b>{ld.plistPath}</b>
          {ld.cwd && (
            <>
              <span>工作目录</span>
              <b>{ld.cwd}</b>
            </>
          )}
          <span>自加载起</span>
          <b>{ld.runs == null ? '未加载' : `运行 ${ld.runs} 次`}</b>
          <span>上次退出</span>
          <b>
            {ld.lastSignal
              ? `${ld.lastSignal}(被信号终止)`
              : ld.lastExit == null
                ? '从未退出'
                : ld.lastExit === 0
                  ? '0 · 成功'
                  : `${ld.lastExit} · 失败`}
          </b>
        </div>
      </div>
      <LaunchdLogs label={ld.label} refreshKey={`${ld.runs}-${ld.running}-${ld.lastExit}`} />
    </>
  );

  const dirtyText = timeBad
    ? '执行时间不合法'
    : xjLocked
      ? '运行中不能编辑'
      : dirty
        ? ld && !cronDirty
          ? '有未保存的修改 · 只改显示名,不动 plist'
          : '有未保存的修改'
        : ended
          ? ''
          : '尚未修改';

  return (
    <Drawer
      className="crn-drawer"
      open={open}
      onClose={() => void guardedClose()}
      title={title}
      meta={
        <>
          {kindTag}
          {row.pill && (
            <span className={`pill ${row.pill.cls}`}>
              <span className="dot" />
              {row.pill.txt}
            </span>
          )}
          {ld && <span className="mono" style={{ color: 'var(--faint)' }}>{ld.label}</span>}
          <span>{ended ? '已结束' : row.on ? '已开启' : '已关闭'}</span>
        </>
      }
      foot={
        <>
          {xj && (
            <button className="btn btn-sm btn-danger" onClick={() => void remove()}>
              删除
            </button>
          )}
          <span className={`crn-dirty ${dirty ? 'on' : ''}`}>{dirtyText}</span>
          <span style={{ flex: 1 }} />
          {ld?.kind === 'daemon' ? (
            <button className="btn btn-sm" disabled={!ld.on} onClick={() => void restart()}>
              重启
            </button>
          ) : (
            <button className="btn btn-sm" disabled={!!ld && !ld.on} title={ld && !ld.on ? '任务关闭时不能立即运行' : undefined} onClick={() => void runNow()}>
              立即运行
            </button>
          )}
          {!ended && (
            <button className="btn btn-sm btn-primary" disabled={!canSave} onClick={() => void save()}>
              {cronDirty ? '保存并重新加载' : '保存'}(⌘Enter)
            </button>
          )}
        </>
      }
    >
      <div className="crn-drawer-body">{xjBody || ldBody}</div>
    </Drawer>
  );
}
