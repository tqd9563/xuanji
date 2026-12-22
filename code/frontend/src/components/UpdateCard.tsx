/**
 * /update 进度卡(原型 wiki/design/prototype-update-models.html ④–⑦):
 * 落在派发聊天流里,四步 = 终端 CLI / Agent SDK / 合并 / 新模型。任务在后端跑(services/updater.ts),
 * 卡片按 id 轮询,结束即停。重启后端留给用户:完成且 SDK 换了版本时底栏给出 ./restart.sh。
 */
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { UpdateJob, UpdateStep } from '@/api/types';
import { cn } from '@/lib/utils';

const POLL_MS = 1200;
const LABEL: Record<UpdateStep['key'], string> = { cli: '终端 CLI', sdk: 'Agent SDK', merge: '合并', models: '新模型' };
const ICON: Record<UpdateStep['state'], string> = { ok: '✓', run: '◌', wait: '·', skip: '·', err: '✕' };
const WAIT_TEXT: Partial<Record<UpdateStep['key'], string>> = { merge: '等待 SDK 步骤', models: '等待新 SDK 安装后预检' };

const hhmm = (ts: number) => new Date(ts).toTimeString().slice(0, 5);
function dur(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

function Ver({ from, to }: { from?: string; to?: string }) {
  if (!from && !to) return null;
  if (!from || !to || from === to) return <span className="xj-ver">{to ?? from}</span>;
  return (
    <span className="xj-ver">
      {from}
      <span className="xj-arrow">→</span>
      {to}
    </span>
  );
}

function StepRow({ step, job }: { step: UpdateStep; job: UpdateJob }) {
  const st = step.state === 'skip' ? 'wait' : step.state;
  let body: React.ReactNode;
  if (step.key === 'models' && step.state === 'ok' && job.newModels.length) {
    body = (
      <span className="xj-upd-models">
        {job.newModels.map((n) => (
          <span key={n} className="xj-mtag">
            {n}
            <span className="xj-mbadge new">new</span>
          </span>
        ))}
        {step.note && <span className="xj-note">{step.note}</span>}
      </span>
    );
  } else if (step.key === 'merge' && step.url) {
    body = (
      <>
        <a href={step.url} target="_blank" rel="noreferrer">
          PR #{step.prNumber}
        </a>{' '}
        {step.note}
      </>
    );
  } else {
    const ver = <Ver from={step.from} to={step.to} />;
    const text = step.state === 'wait' ? WAIT_TEXT[step.key] : step.note;
    body =
      step.from || step.to ? (
        <>
          {ver}
          {text && <span className="xj-note">{text}</span>}
        </>
      ) : (
        text
      );
  }
  return (
    <div className={cn('xj-upd-row', st)}>
      <span className="xj-ic" aria-hidden="true">
        {ICON[step.state]}
      </span>
      <span className="xj-k">{LABEL[step.key]}</span>
      <span className="xj-v">
        {body}
        {step.error && <span className="xj-err">{step.error}</span>}
      </span>
    </div>
  );
}

export function UpdateCard({ jobId }: { jobId: number }) {
  const [job, setJob] = useState<UpdateJob | null>(null);
  const [lost, setLost] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      api
        .updateJob(jobId)
        .then((j) => {
          if (!alive) return;
          setJob(j);
          if (j.state === 'running') timer = setTimeout(tick, POLL_MS);
        })
        // 后端重启后任务记录随进程消失:不再轮询,卡片给一句说明
        .catch(() => alive && setLost(true));
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  if (lost && !job) return <div className="resume-note">/update 任务记录已不在(后端重启过),重新执行 /update 可查看当前版本</div>;
  if (!job) return null;

  const cli = job.steps.find((s) => s.key === 'cli');
  // SDK 没换版本(只升了终端 CLI 或两者都已最新):不涉及璇玑重启,只列前两步
  const upToDate = job.state === 'done' && !job.restartNeeded;
  const cliChanged = !!cli?.from && !!cli.to && cli.from !== cli.to;
  const title = job.state === 'running' ? '升级 Claude Code' : job.state === 'failed' ? '升级未完成' : upToDate && !cliChanged ? '已是最新' : '升级完成';
  const steps = upToDate ? job.steps.filter((s) => s.key === 'cli' || s.key === 'sdk') : job.steps;

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="xj-upd" role="status" aria-live="polite">
      <div className="xj-upd-head">
        {title}
        <span className="xj-sub">/update{job.finishedAt ? ` · 用时 ${dur(job.finishedAt - job.startedAt)}` : ''}</span>
        <span className="msg-ts">{hhmm(job.startedAt)}</span>
      </div>
      {steps.map((s) => (
        <StepRow key={s.key} step={s} job={job} />
      ))}
      {job.state === 'done' && job.restartNeeded && (
        <div className="xj-upd-foot">
          重启后端后生效{job.newModels.length ? ',新模型将排进 /model 列表' : ''}
          <code>./restart.sh</code>
          <button className="btn" onClick={() => copy('./restart.sh')}>
            {copied ? '已复制' : '复制命令'}
          </button>
        </div>
      )}
      {upToDate && (
        <div className="xj-upd-foot quiet">
          {cliChanged ? '终端 CLI 已升级,新开的终端会话即生效;Agent SDK 无新版,璇玑无需重启。' : '没有可升级的版本,未提交任何改动。'}
        </div>
      )}
      {job.state === 'failed' && job.worktree && (
        <div className="xj-upd-foot">
          worktree 已保留供排查
          <code>{job.worktree.replace(/^\/Users\/[^/]+/, '~')}</code>
          <button className="btn" onClick={() => copy(job.worktree!)}>
            {copied ? '已复制' : '复制路径'}
          </button>
        </div>
      )}
    </div>
  );
}
