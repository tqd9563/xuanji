/**
 * 定时任务(M3):璇玑任务(croner 调度,到点创建真实派发会话)与本机 launchd 任务(铁律 2 例外⑤)同列一张表。
 * 行尾开关管开 / 关,点行打开详情抽屉(components/CronDrawer.tsx)编辑;新建仍走居中模态。
 * 失败/需审批排查走只读回放(同会话看板同一份组件),不新开会话问 Claude——
 * 架构铁律:非公开格式(session jsonl)解析只在 Adapter 层,前端只消费后端已归一化的 Replay。
 */
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import type { NotifyBotsList, Replay, ScheduledJob, ScheduledRun } from '@/api/types';
import { CronDrawer, type ReplayTarget } from '@/components/CronDrawer';
import { BUDGETS, KIND_LABEL, ldRow, MODELS, PERM_LABEL, PERMS, sortEnded, sortRows, SRC_LABEL, xjRow, type CronRow } from '@/lib/crons';
import { usePoll } from '@/lib/hooks';
import { setDispatchIntent } from '@/lib/dispatch';
import { CompactionCard, confirmBox, Drawer, Empty, Md, PrLinkCard, toast, ToolCard } from '@/components/shared';
import { DropUp } from '@/components/DropUp';
import { NotifyBotDD } from '@/components/LarkBots';
import { initialNotify, NOTIFY_BOTS_CHANGED, OPEN_SETTINGS_EVENT, resolveNotify } from '@/lib/notify-bots';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Filter = 'all' | 'xj' | 'ld';

/**
 * 回放抽屉的上下文。定时会话不进「会话」看板(续接并发过消息后才回去),这里是它们唯一的入口,
 * 所以每期都能续接;dispatchId 非空 = 会话仍在后端进程内,走 attach 而不是再起一个 --resume 进程。
 */
interface ReplayMeta {
  sessionId: string;
  cwd: string;
  status: string;
  dispatchId: string | null;
}

function fmtDateTime(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

const TIME_CHIPS: [string, string][] = [
  ['20', '今晚 20:00'],
  ['22', '今晚 22:00'],
  ['tmr9', '明早 09:00'],
];
const CRON_CHIPS: [string, string][] = [
  ['0 9 * * *', '每天 09:00'],
  ['0 18 * * 5', '每周五 18:00'],
  ['0 8 * * 1', '每周一 08:00'],
];

function timeChipDate(key: string): Date {
  const now = new Date();
  const d = new Date(now);
  if (key === 'tmr9') {
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d;
  }
  d.setHours(key === '20' ? 20 : 22, 0, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

/** datetime-local input 需要的本地时间字符串(无时区后缀) */
function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- 新建/编辑任务模态 ----------

interface ModalState {
  kind: 'once' | 'cron';
  name: string;
  prompt: string;
  cwd: string;
  model: string;
  permissionMode: string;
  budget: number | undefined;
  timeChip: string;
  customDate: string;
  cronChip: string;
  cronExpr: string;
  /** 飞书通知:机器人 id 或 'none';null = 新建且机器人列表还没到,到了按当前默认预选 */
  notify: string | null;
}

function initialModalState(cwdOptions: string[], bots: NotifyBotsList | null, job?: ScheduledJob): ModalState {
  if (job) {
    const isKnownCron = job.cronExpr ? CRON_CHIPS.some(([c]) => c === job.cronExpr) : false;
    return {
      kind: job.kind,
      name: job.name,
      prompt: job.prompt,
      cwd: job.cwd,
      model: job.model ?? MODELS[0]!,
      permissionMode: job.permissionMode,
      budget: job.maxBudgetUsd ?? undefined,
      timeChip: 'custom',
      customDate: job.runAt ? toLocalInputValue(new Date(job.runAt)) : '',
      cronChip: isKnownCron ? job.cronExpr! : 'custom',
      cronExpr: job.cronExpr ?? CRON_CHIPS[0]![0],
      notify: job.notifyBot ?? 'none',
    };
  }
  return {
    kind: 'once',
    name: '',
    prompt: '',
    cwd: cwdOptions[0] ?? '',
    model: MODELS[0]!,
    permissionMode: 'acceptEdits',
    budget: 50,
    timeChip: '20',
    customDate: '',
    cronChip: '0 9 * * *',
    cronExpr: '0 9 * * *',
    notify: bots ? initialNotify(bots) : null,
  };
}

const labelStyle = {
  display: 'block',
  fontSize: '0.6875rem',
  fontWeight: 600,
  color: 'var(--faint)',
  textTransform: 'uppercase' as const,
  letterSpacing: '0.04em',
  marginBottom: 6,
};

function JobModal({
  job,
  cwdOptions,
  bots,
  onClose,
  onSaved,
}: {
  job: ScheduledJob | 'new';
  cwdOptions: string[];
  bots: NotifyBotsList | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = job !== 'new';
  const [s, setS] = useState<ModalState>(() => initialModalState(cwdOptions, bots, editing ? job : undefined));
  // 新建时预选当前默认机器人;列表晚到就等它到了再定,用户已经动过则不覆盖
  const notify = s.notify ?? initialNotify(bots);
  const nr = resolveNotify(notify, bots);
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<ModalState>) => setS((prev) => ({ ...prev, ...p }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const runAt = useMemo(() => {
    if (s.timeChip === 'custom') return s.customDate ? new Date(s.customDate).getTime() : undefined;
    return timeChipDate(s.timeChip).getTime();
  }, [s.timeChip, s.customDate]);
  const cronExpr = s.cronChip === 'custom' ? s.cronExpr : s.cronChip;

  const whenLabel =
    s.kind === 'once'
      ? s.timeChip === 'custom'
        ? s.customDate
          ? fmtDateTime(new Date(s.customDate).getTime())
          : '选择时间'
        : (TIME_CHIPS.find(([k]) => k === s.timeChip)?.[1] ?? '')
      : `cron ${cronExpr}`;

  const save = async () => {
    if (!s.name.trim() || !s.prompt.trim() || !s.cwd.trim()) {
      toast('名称 / Prompt / 工作目录不能为空');
      return;
    }
    if (s.kind === 'once' && !runAt) {
      toast('请选择执行时间');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await api.updateSchedule(job.id, {
          name: s.name.trim(),
          prompt: s.prompt.trim(),
          cwd: s.cwd.trim(),
          model: s.model,
          permissionMode: s.permissionMode,
          maxBudgetUsd: s.budget ?? null,
          runAt: s.kind === 'once' ? (runAt ?? null) : null,
          cronExpr: s.kind === 'cron' ? cronExpr : null,
          notifyBot: notify,
        });
        toast('任务已更新');
      } else {
        await api.createSchedule({
          kind: s.kind,
          name: s.name.trim(),
          prompt: s.prompt.trim(),
          cwd: s.cwd.trim(),
          model: s.model,
          permissionMode: s.permissionMode,
          maxBudgetUsd: s.budget,
          runAt: s.kind === 'once' ? runAt : undefined,
          cronExpr: s.kind === 'cron' ? cronExpr : undefined,
          notifyBot: notify,
        });
        toast('任务已保存,到点后端自动执行 ✓');
      }
      onSaved();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="backdrop show" onClick={onClose} />
      <div className="modal show" role="dialog" aria-modal="true" aria-label={editing ? '编辑定时任务' : '新建定时任务'}>
        <div className="modal-head">
          <h2>{editing ? '编辑定时任务' : '新建定时任务'}</h2>
          <span className="spacer" />
          <button className="x-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="modal-body">
          <div className="mfield">
            <label>任务类型</label>
            <div className="seg">
              <button className={s.kind === 'once' ? 'active' : ''} disabled={editing} onClick={() => patch({ kind: 'once' })}>
                一次性
              </button>
              <button className={s.kind === 'cron' ? 'active' : ''} disabled={editing} onClick={() => patch({ kind: 'cron' })}>
                周期
              </button>
            </div>
          </div>

          <div className="mfield">
            <label>任务名称</label>
            <Input placeholder="例:今晚汇总本周周报草稿" value={s.name} onChange={(e) => patch({ name: e.target.value })} />
          </div>

          <div className="mfield">
            <label>Prompt(发给 Claude 的指令)</label>
            <textarea
              className="input"
              rows={4}
              placeholder="汇总本周会话产出与 git log,按组周报模板生成草稿,存到 drafts/ 等待人工审阅。"
              value={s.prompt}
              onChange={(e) => patch({ prompt: e.target.value })}
            />
          </div>

          <div className="mfield two-col">
            <div>
              <label style={labelStyle}>工作目录(cwd)</label>
              <DropUp
                id="jm-cwd-dd"
                className="down"
                value={s.cwd}
                options={cwdOptions.length ? cwdOptions : [s.cwd]}
                onChange={(v) => patch({ cwd: v })}
              />
            </div>
            <div>
              <label style={labelStyle}>模型</label>
              <DropUp id="jm-model-dd" className="down" value={s.model} options={MODELS} onChange={(v) => patch({ model: v })} />
            </div>
          </div>

          {s.kind === 'once' ? (
            <div className="mfield">
              <label>执行时间</label>
              <div className="time-chips">
                {TIME_CHIPS.map(([k, label]) => (
                  <button key={k} className={s.timeChip === k ? 'active' : ''} onClick={() => patch({ timeChip: k })}>
                    {label}
                  </button>
                ))}
                <button className={s.timeChip === 'custom' ? 'active' : ''} onClick={() => patch({ timeChip: 'custom' })}>
                  自定义
                </button>
              </div>
              {s.timeChip === 'custom' && (
                <Input type="datetime-local" value={s.customDate} onChange={(e) => patch({ customDate: e.target.value })} />
              )}
              <div className="hint">
                将在 <b style={{ color: 'var(--jade)' }}>{whenLabel}</b> 执行一次
              </div>
            </div>
          ) : (
            <div className="mfield">
              <label>周期(cron 表达式)</label>
              <div className="time-chips">
                {CRON_CHIPS.map(([expr, label]) => (
                  <button key={expr} className={s.cronChip === expr ? 'active' : ''} onClick={() => patch({ cronChip: expr })}>
                    {label}
                  </button>
                ))}
                <button className={s.cronChip === 'custom' ? 'active' : ''} onClick={() => patch({ cronChip: 'custom' })}>
                  自定义
                </button>
              </div>
              {s.cronChip === 'custom' && <Input className="mono" value={s.cronExpr} onChange={(e) => patch({ cronExpr: e.target.value })} />}
              <div className="hint">croner 解析,支持时区(Asia/Shanghai)</div>
            </div>
          )}

          <div className="mfield two-col">
            <div>
              <label style={labelStyle}>权限模式</label>
              <DropUp
                id="jm-perm-dd"
                className="down"
                value={s.permissionMode}
                options={PERMS}
                labelOf={(v) => PERM_LABEL[v] ?? v}
                onChange={(v) => patch({ permissionMode: v })}
              />
              <div className="hint">保守模式被卡时会弹审批横幅并挂起,你可以随时继续</div>
            </div>
            <div>
              <label style={labelStyle}>预算上限</label>
              <DropUp
                id="jm-budget-dd"
                className="down"
                value={String(s.budget ?? 'unlimited')}
                options={BUDGETS.map(([, v]) => String(v ?? 'unlimited'))}
                labelOf={(v) => BUDGETS.find(([, bv]) => String(bv ?? 'unlimited') === v)?.[0] ?? v}
                onChange={(v) => patch({ budget: v === 'unlimited' ? undefined : Number(v) })}
              />
              <div className="hint">超限自动停,防无人值守跑飞</div>
            </div>
          </div>

          <div className="mfield lb-notify">
            <label>飞书通知</label>
            <NotifyBotDD
              value={notify}
              list={bots}
              onChange={(v) => patch({ notify: v })}
              onManage={() => {
                onClose();
                window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { sec: 'lark' } }));
              }}
            />
            {nr.kind === 'gone' ? (
              <div className="notice-amber">
                <span>⚠</span>
                <span>
                  所选机器人「{nr.goneName}」已移除,将改用默认({nr.bot?.name ?? '璇玑'})。
                </span>
              </div>
            ) : nr.kind === 'none' ? (
              <div className="hint">会话拿不到飞书发送通道;任务描述里写了「提醒我」也发不出去</div>
            ) : (
              <div className="hint">会话需要通知你时,经「{nr.bot.name}」私聊你;发不发、何时发由任务描述决定</div>
            )}
          </div>
        </div>
        <div className="modal-foot">
          <span className="msummary">
            {s.kind === 'once' ? '一次性' : '周期'} · <b>{whenLabel}</b> · {s.cwd} · {s.model}
          </span>
          <span className="spacer" />
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy}>
            保存任务
          </Button>
        </div>
      </div>
    </>
  );
}

// ---------- 主视图 ----------

export function Crons() {
  const { data, refresh } = usePoll(api.schedules, 15_000);
  const { data: ldData, refresh: refreshLd } = usePoll(api.launchdJobs, 15_000);
  const { data: projectsData } = usePoll(api.projects, 60_000);
  // 通知机器人列表:抽屉「飞书通知」与新建弹窗下拉共用;设置里改了之后立即重拉
  const { data: bots, refresh: refreshBots } = usePoll(api.notifyBots, 30_000);
  useEffect(() => {
    window.addEventListener(NOTIFY_BOTS_CHANGED, refreshBots);
    return () => window.removeEventListener(NOTIFY_BOTS_CHANGED, refreshBots);
  }, [refreshBots]);
  const cwdOptions = useMemo(() => (projectsData?.projects ?? []).map((p) => p.path), [projectsData]);

  const [filter, setFilter] = useState<Filter>('all');
  const [endedOpen, setEndedOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selKey, setSelKey] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  /** 周期任务折叠行上的近 7 期状态点 */
  const [runline, setRunline] = useState<Record<string, ScheduledRun[]>>({});

  const [replay, setReplay] = useState<Replay | null>(null);
  const [replayMeta, setReplayMeta] = useState<ReplayMeta | null>(null);
  const [replayOpen, setReplayOpen] = useState(false);

  const refreshAll = () => {
    refresh();
    refreshLd();
  };

  const xjJobs = data?.jobs ?? [];
  const rows: CronRow[] = [...xjJobs.map((j) => xjRow(j)), ...(ldData?.jobs ?? []).map((j) => ldRow(j))];
  const visible = rows.filter((r) => filter === 'all' || r.src === filter);
  const live = sortRows(visible.filter((r) => !r.ended));
  const ended = sortEnded(visible.filter((r) => r.ended));
  const sel = rows.find((r) => r.key === selKey) ?? null;
  const count = (src: 'xj' | 'ld') => rows.filter((r) => r.src === src).length;

  // 近 7 期:每个周期任务跑完一期(updatedAt 变了)才重拉
  const cronSig = xjJobs
    .filter((j) => j.kind === 'cron')
    .map((j) => `${j.id}:${j.updatedAt}`)
    .join(',');
  useEffect(() => {
    for (const j of xjJobs.filter((x) => x.kind === 'cron')) {
      api
        .scheduleRuns(j.id, 7)
        .then((r) => setRunline((prev) => ({ ...prev, [j.id]: r.runs })))
        .catch(() => {
          /* 静默:不画状态点 */
        });
    }
  }, [cronSig]);

  /** 行尾开关:关任何任务都确认;开 launchd 任务也确认(改的是系统配置),开璇玑任务不确认 */
  const flip = async (r: CronRow) => {
    const to = !r.on;
    const n = r.name;
    let msg: string | null = null;
    if (!to) {
      msg =
        r.kind === 'daemon'
          ? `停止常驻任务「${n}」?\n进程会被终止,KeepAlive 不再拉起,重启电脑后也保持停止。`
          : r.src === 'ld'
            ? `关闭「${n}」?\n到点不再触发,重启电脑后也保持关闭;plist 原样保留。`
            : r.kind === 'once'
              ? `关闭一次性任务「${n}」?\n到点不会执行;在执行时间之前随时可以再打开。`
              : `关闭周期任务「${n}」?\n到点不再触发,随时可再打开。`;
    } else if (r.src === 'ld') {
      msg = r.kind === 'daemon' ? `启动常驻任务「${n}」?` : `开启「${n}」?\n按 ${r.ld?.cron ?? r.clock} 恢复触发。`;
    }
    if (msg && !(await confirmBox(msg))) return;
    try {
      if (r.xj) await (to ? api.resumeSchedule(r.xj.id) : api.pauseSchedule(r.xj.id));
      else if (r.ld) await api.launchdOp(r.ld.label, to ? 'enable' : 'disable');
      toast(to ? (r.kind === 'daemon' ? '已启动' : '已开启') : r.kind === 'daemon' ? '已停止' : '已关闭');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
    refreshAll();
  };

  const openDetail = (r: CronRow) => {
    setSelKey(r.key);
    setDetailOpen(true);
  };

  /** 运行历史里的结果会话 → 只读回放;回放抽屉关掉后回到原来的详情抽屉 */
  const openReplay = async (t: ReplayTarget) => {
    setDetailOpen(false);
    setReplayOpen(true);
    setReplay(null);
    setReplayMeta(t);
    try {
      setReplay(await api.replay(t.sessionId));
    } catch {
      toast('回放不可用:会话记录不存在或已清理');
      closeReplay();
    }
  };
  const closeReplay = () => {
    setReplayOpen(false);
    if (selKey) setDetailOpen(true);
  };

  /** 进派发页继续这个会话:进程内还在 → attach 接回原事件流;否则 --resume 冷启动续接 */
  const resumeToDispatch = (jobName: string, meta: ReplayMeta) => {
    setReplayOpen(false);
    const { sessionId, cwd, dispatchId } = meta;
    const target = { sessionId, name: jobName, cwd, project: cwd.split('/').filter(Boolean).pop() ?? cwd };
    setDispatchIntent(dispatchId ? { attach: { dispatchId, ...target } } : { resume: target });
    location.hash = 'dispatch';
  };

  const rowEl = (r: CronRow) => {
    const runs = r.xj && r.kind === 'cron' ? runline[r.xj.id] : undefined;
    return (
      <div
        key={r.key}
        className={`crn-row ${!r.ended && !r.on ? 'crn-off' : ''} ${detailOpen && r.key === selKey ? 'crn-sel' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`打开 ${r.name} 详情`}
        onClick={() => openDetail(r)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          openDetail(r);
        }}
      >
        <span className="crn-tags">
          <span className={`crn-src ${r.src}`}>{SRC_LABEL[r.src]}</span>
          <span className={`crn-kind ${r.kind}`}>{KIND_LABEL[r.kind]}</span>
        </span>
        <span className="crn-name" title={r.ld?.label ?? r.name}>
          {r.name}
        </span>
        {r.orig && <span className="crn-orig">{r.orig}</span>}
        <span className="crn-right">
          {runs && runs.length > 0 && (
            <span className="runline" title="近 7 期运行状态(左旧右新)">
              {[...runs]
                .slice(0, 7)
                .reverse()
                .map((x) => (
                  <i key={x.id} className={x.status === 'done' ? 'g' : x.status === 'error' ? 'r' : 'a'} />
                ))}
            </span>
          )}
          {r.pill && (
            <span className={`pill ${r.pill.cls}`}>
              <span className="dot" />
              {r.pill.txt}
            </span>
          )}
          <span className="crn-clock">{r.clock}</span>
          {/* 已结束的一次性任务不留相对时间与开关的空位,时刻右缘贴齐上方开关右缘 */}
          {!r.ended && (
            <>
              <span className="crn-rel">{r.rel}</span>
              <span className="crn-sw">
                <span
                  className={`switch ${r.on ? 'on' : ''}`}
                  role="switch"
                  tabIndex={0}
                  aria-checked={r.on}
                  aria-label={`${r.on ? '关闭' : '开启'} ${r.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void flip(r);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    e.stopPropagation();
                    void flip(r);
                  }}
                />
              </span>
            </>
          )}
        </span>
      </div>
    );
  };

  return (
    <>
      <div className="view-head">
        <h1>定时任务</h1>
        <span className="spacer" />
        <div className="filter-tabs">
          {(
            [
              ['all', '全部', null],
              ['xj', '璇玑', count('xj')],
              ['ld', 'launchd', count('ld')],
            ] as [Filter, string, number | null][]
          ).map(([f, label, n]) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {label}
              {n != null && (
                <span className="mono" style={{ color: 'var(--faint)', marginLeft: 4 }}>
                  {f === 'ld' && ldData?.error ? '!' : n}
                </span>
              )}
            </button>
          ))}
        </div>
        <Button variant="primary" onClick={() => setCreating(true)}>
          ＋ 新建任务
        </Button>
      </div>

      <div className="panel">
        {ldData?.error && filter !== 'xj' && (
          <div className="crn-warn">
            <span>⚠</span>
            <span>launchd 读取失败({ldData.error}),下面只有璇玑任务。</span>
            <button className="btn btn-sm" onClick={refreshLd}>
              重试
            </button>
          </div>
        )}
        {live.map(rowEl)}
        {live.length === 0 && ended.length === 0 && (
          <Empty>
            <p>
              {filter === 'ld'
                ? `~/Library/LaunchAgents 里没有 label 含「${ldData?.match ?? 'lilith'}」的任务。`
                : filter === 'xj'
                  ? '还没有璇玑定时任务。'
                  : '还没有定时任务。'}
            </p>
          </Empty>
        )}
        {ended.length > 0 && (
          <>
            <button className="crn-group" aria-expanded={endedOpen} onClick={() => setEndedOpen((v) => !v)}>
              <span className="caret">▸</span>已结束的一次性任务 <span className="n">{ended.length}</span>
            </button>
            {endedOpen && ended.map(rowEl)}
          </>
        )}
      </div>

      {creating && <JobModal job="new" cwdOptions={cwdOptions} bots={bots} onClose={() => setCreating(false)} onSaved={refresh} />}

      <CronDrawer
        row={sel}
        open={detailOpen && !!sel}
        onClose={() => setDetailOpen(false)}
        onChanged={refreshAll}
        cwdOptions={cwdOptions}
        bots={bots}
        onReplay={(t) => void openReplay(t)}
      />

      <Drawer
        open={replayOpen}
        onClose={closeReplay}
        title={replay?.title ?? '定时任务运行'}
        meta={
          replayMeta && (
            <>
              <span className="tag">◷ 定时触发</span>
              <span className="mono">{replayMeta.cwd}</span>
              <span className="mono">session {replayMeta.sessionId}</span>
            </>
          )
        }
        foot={
          <>
            {replayMeta && (
              <button className="btn btn-sm btn-primary" onClick={() => resumeToDispatch(replay?.title ?? sel?.name ?? '定时任务', replayMeta)}>
                {replayMeta.status === 'blocked' ? '去处理审批' : replayMeta.dispatchId ? '接回此会话' : '续接此会话(--resume)'}
              </button>
            )}
            <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>
              只读回放 · source of truth 在 ~/.claude,不新开会话查询
              {replay && replay.skippedLines > 0 && ` · ${replay.skippedLines} 行无法解析已跳过`}
            </span>
          </>
        }
      >
        {!replay && (
          <Empty>
            <p>回放加载中…</p>
          </Empty>
        )}
        {replay?.events.map((ev, i) => {
          if (ev.kind === 'tool') return <ToolCard key={i} {...ev} />;
          if (ev.kind === 'compact') return <CompactionCard key={i} {...ev} />;
          if (ev.kind === 'pr') return <PrLinkCard key={i} {...ev} />;
          if (ev.kind === 'raw')
            return (
              <div className="raw-event" key={i}>
                <div className="note">⚠ 未知事件类型「{ev.type}」,已按原始文本降级展示(adapter 兜底)</div>
                {ev.json}
              </div>
            );
          return (
            <div className="replay-msg" key={i}>
              <div className={`who ${ev.kind === 'user' ? 'u' : ''}`}>{ev.kind === 'user' ? '你' : 'Claude'}</div>
              {ev.kind === 'assistant' ? (
                <div className="body md">
                  <Md>{ev.text}</Md>
                </div>
              ) : (
                <div className="body">{ev.text}</div>
              )}
            </div>
          );
        })}
        {replay && replay.events.length === 0 && (
          <Empty>
            <p>此会话没有可回放的事件。</p>
          </Empty>
        )}
      </Drawer>
    </>
  );
}
