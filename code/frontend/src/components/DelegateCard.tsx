/**
 * 委派卡与草稿抽屉:Claude 把一件事交给外部 agent(Gemini 等)时,对话流里取代通用工具卡的那张卡。
 * 规范见 DESIGN.md「委派」,获批原型 wiki/design/prototype-delegate.html;类名一律 xj-dg- 前缀。
 */
import { memo, useEffect, useMemo, useState } from 'react';
import { api } from '@/api/client';
import type { DelegationView } from '@/api/types';
import {
  FAILURE_LABEL,
  STATE_PILL,
  baseName,
  changedLines,
  fmtBytes,
  fmtDur,
  fmtOffset,
  splitMentions,
  tildePath,
} from '@/lib/delegate';
import { knownAgentIds } from '@/lib/delegate-agents';
import { cn } from '@/lib/utils';
import { Drawer, LazyMd, toast } from './shared';

type Tab = 'brief' | 'log' | 'result';

const copy = (text: string, what: string) => {
  void navigator.clipboard?.writeText(text).then(
    () => toast(`已复制${what}`),
    () => toast('复制失败'),
  );
};

/** 头部第二行:此刻在干什么 / 交回了什么 / 为什么没成 */
function SummaryLine({ v }: { v: DelegationView }) {
  const sep = <span className="sep">·</span>;
  if (v.state === 'running') {
    const cur = v.log[v.log.length - 1];
    if (!cur) return <>启动中…</>;
    return (
      <>
        <span className="fn">{cur.name}</span> {tildePath(cur.detail)}
        {sep}第 {v.toolCalls} 次工具调用
      </>
    );
  }
  if (v.state === 'failed') return <>{`${FAILURE_LABEL[v.failure ?? 'api'] ?? '失败'}:${v.message ?? '未知原因'}`}</>;
  if (v.state === 'aborted') {
    return (
      <>
        {v.message && v.message !== '已中断' ? v.message : '你中断了这次委派'}
        {sep}已做 {v.toolCalls} 次工具调用
      </>
    );
  }
  if (v.state === 'refused') return <>{v.message ?? '没有发出'}</>;
  if (v.draft) {
    return (
      <>
        成稿 {baseName(v.draft.path)}
        {sep}
        {v.draft.lines} 行{sep}
        {v.toolCalls} 次工具调用
      </>
    );
  }
  return (
    <>
      交回 {fmtBytes(v.answerBytes ?? 0)}
      {sep}
      {v.toolCalls} 次工具调用
      {v.model && (
        <>
          {sep}
          {v.model}
        </>
      )}
    </>
  );
}

const FAIL_HINT: Record<string, string> = {
  auth: '在终端里跑一次 gemini,确认登录状态或 API 密钥有效;或到 设置 › 委派 里点「运行测试」。',
  timeout: '超时前它已经写出的部分(如果有)存在下面的路径里。是否重试由你决定——再发一条带点名的消息即可。',
  api: '这通常是对方服务一时的问题。是否重试由你决定——再发一条带点名的消息即可。',
  empty: '它跑完了却没有给出答复。可以换个问法再点名一次。',
};

export const DelegateCard = memo(function DelegateCard({ view: v, onOpenDraft }: { view: DelegationView; onOpenDraft?: (v: DelegationView) => void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Tab | null>(null);
  const [all, setAll] = useState(false);
  // 进行中的用时自己走表:后端的快照是节流过的,且长时间只读一个大文件时没有新事件
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (v.state !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [v.state]);

  const pill = STATE_PILL[v.state];
  const expandable = v.state !== 'refused';
  // 没手动选过页就停在最相关的一页:进行中与中断看过程,其余看结果
  const tab: Tab = picked ?? (v.state === 'running' || v.state === 'aborted' ? 'log' : 'result');
  const dur = v.state === 'running' ? Math.max(v.durationMs, now - v.startedAt) : v.durationMs;
  const resultLabel = v.state === 'failed' ? '失败原因' : v.draft ? '说明' : '答复';
  const ids = knownAgentIds();
  const shownLog = v.log;
  const more = v.toolCalls - shownLog.length;

  return (
    <div className={cn('xj-dg', open && 'open')} data-state={v.state}>
      <button className="xj-dg-head" aria-expanded={expandable ? open : undefined} onClick={() => expandable && setOpen(!open)}>
        <span className="xj-dg-who">{v.agentLabel}</span>
        <span className="tag">{v.scene || '—'}</span>
        <span className={cn('pill', pill.cls)}>
          <span className="dot" />
          {pill.label}
        </span>
        <span className="xj-dg-time">{v.state === 'refused' ? '' : fmtDur(dur)}</span>
        <span className="xj-dg-chev">{expandable ? '▾' : ''}</span>
        <span className="xj-dg-line">
          <SummaryLine v={v} />
        </span>
      </button>
      {expandable && open && (
        <div className="xj-dg-body">
          <div className="xj-dg-tabs">
            <div className="filter-tabs" role="group">
              {(
                [
                  ['brief', '简报', ''],
                  ['log', '过程', v.toolCalls ? String(v.toolCalls) : ''],
                  ['result', resultLabel, ''],
                ] as const
              ).map(([k, label, n]) => (
                <button key={k} className={tab === k ? 'active' : ''} aria-pressed={tab === k} onClick={() => setPicked(k)}>
                  {label}
                  {n && <span className="n">{n}</span>}
                </button>
              ))}
            </div>
          </div>

          {tab === 'brief' && (
            <div className="xj-dg-pane">
              <div className="xj-dg-lab">
                你的原话<small>逐字附上</small>
              </div>
              <div className="xj-dg-quote">
                {splitMentions(v.userText, ids).map((p, i) =>
                  p.mention ? (
                    <span key={i} className="xj-dg-at">
                      {p.text}
                    </span>
                  ) : (
                    p.text
                  ),
                )}
              </div>
              <div className="xj-dg-lab">Claude 写的简报</div>
              <pre className="xj-dg-brief">{v.brief}</pre>
            </div>
          )}

          {tab === 'log' && (
            <div className="xj-dg-pane">
              {shownLog.length > 0 ? (
                <>
                  <ol className="xj-dg-log">
                    {shownLog.map((r, i) => (
                      <li key={r.id || i} className={cn(r.ok === false && 'err', v.state === 'running' && r.ok === null && 'now')}>
                        <span className="t">{fmtOffset(r.t)}</span>
                        <span className="fn">{r.name}</span>
                        <span className="arg" data-why={r.ok === false ? (r.why ?? '失败') : undefined} title={r.detail}>
                          {tildePath(r.detail)}
                        </span>
                      </li>
                    ))}
                  </ol>
                  <div className="xj-dg-note">
                    {v.state === 'running' ? '实时更新 · ' : ''}共 {v.toolCalls} 次工具调用
                    {more > 0 ? `,此处显示最近 ${shownLog.length} 条` : ''} · 它只有读文件、搜索、联网搜索这几样工具
                  </div>
                </>
              ) : (
                <div className="xj-dg-note">
                  {v.round > 1 && v.state === 'ok'
                    ? '续接了上一轮的会话,它记得读过的内容,这一轮没有再调用工具。'
                    : v.state === 'running'
                      ? '还没开始调用工具。'
                      : '没有调用工具。'}
                </div>
              )}
            </div>
          )}

          {tab === 'result' && (
            <div className="xj-dg-pane">
              {v.state === 'failed' ? (
                <div className="xj-dg-fail">
                  <p>
                    <code>{v.message ?? '未知原因'}</code>
                  </p>
                  <p className="hint">{FAIL_HINT[v.failure ?? 'api']}</p>
                  <p className="hint">Claude 不会自己顶替完成这件事,也不会自动重试。</p>
                </div>
              ) : v.draft ? (
                <>
                  <div className="xj-dg-lab">
                    它的说明<small>自述,不作为验收依据</small>
                  </div>
                  <pre className="xj-dg-brief">{v.answer ?? '(它没有写说明)'}</pre>
                </>
              ) : v.answer ? (
                <>
                  <div className={cn('xj-dg-answer', all && 'all')}>
                    <div className="md">
                      <LazyMd>{v.answer}</LazyMd>
                    </div>
                  </div>
                  <button className="xj-dg-more" onClick={() => setAll(!all)}>
                    {all ? '收起' : '展开全文'}
                  </button>
                </>
              ) : (
                <div className="xj-dg-note">{v.state === 'running' ? '还在进行中,做完后答复会出现在这里。' : '没有答复。'}</div>
              )}
            </div>
          )}

          <div className="xj-dg-foot">
            {/* 只读回放里没有草稿抽屉的入口,不摆一个点了没反应的按钮;路径照常给出 */}
            {v.draft && onOpenDraft && (
              <button className="btn btn-sm btn-primary" onClick={() => onOpenDraft(v)}>
                看草稿
              </button>
            )}
            {v.state === 'ok' && !v.draft && v.answer && (
              <button className="btn btn-sm" onClick={() => copy(v.answer!, '答复')}>
                复制答复
              </button>
            )}
            {(() => {
              const p = v.draft?.path ?? v.answerPath;
              return p ? (
                <>
                  <span className="path" title={p}>
                    {tildePath(p)}
                  </span>
                  <button className="btn btn-sm btn-quiet" onClick={() => copy(p, '路径')}>
                    复制路径
                  </button>
                </>
              ) : (
                <span className="path" />
              );
            })()}
            <span className="meta">
              {v.id}
              {v.round > 1 ? ` · 续接 ${v.threadId} 第 ${v.round} 轮` : ''}
            </span>
          </div>
        </div>
      )}
    </div>
  );
});

/* ---------- 草稿抽屉 ---------- */

const ORD = ['一', '二', '三', '四', '五', '六'];

interface Block {
  text: string;
  kind: 'fence' | 'item' | 'other';
}

/** 把 markdown 切成可单独标记的块:围栏代码整块、列表逐项、其余按空行分段 */
export function splitBlocks(src: string): Block[] {
  const out: Block[] = [];
  const lines = src.split('\n');
  let buf: string[] = [];
  const flush = () => {
    if (buf.some((l) => l.trim())) out.push({ text: buf.join('\n'), kind: 'other' });
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s*(```|~~~)/.test(l)) {
      flush();
      const fence = l.trim().slice(0, 3);
      const body = [l];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence)) body.push(lines[i++]!);
      if (i < lines.length) body.push(lines[i]!);
      out.push({ text: body.join('\n'), kind: 'fence' });
    } else if (/^\s*([-*+] |\d+\. )/.test(l)) {
      flush();
      const item = [l];
      // 续行(缩进的后续内容)跟着这一项走
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1]!) && !/^\s*([-*+] |\d+\. )/.test(lines[i + 1]!)) item.push(lines[++i]!);
      out.push({ text: item.join('\n'), kind: 'item' });
    } else if (!l.trim()) {
      flush();
    } else {
      buf.push(l);
    }
  }
  flush();
  return out;
}

function DraftBody({ content, changed }: { content: string; changed: Set<string> | null }) {
  const blocks = useMemo(() => splitBlocks(content), [content]);
  // 不标改动时整篇交给 markdown 渲染,排版与对话里的回答完全一致
  if (!changed) {
    return (
      <div className="md">
        <LazyMd>{content}</LazyMd>
      </div>
    );
  }
  return (
    <div className="md xj-dg-marked">
      {blocks.map((b, i) => {
        const lines = b.text.split('\n');
        const hit = lines.some((l) => changed.has(l));
        if (b.kind === 'fence' && hit) {
          const body = lines.slice(1, lines[lines.length - 1]!.trim().startsWith(lines[0]!.trim().slice(0, 3)) ? -1 : undefined);
          return (
            <pre key={i}>
              <code>
                {body.map((l, j) => (
                  <span key={j} className={changed.has(l) ? 'xj-dg-chg' : undefined}>
                    {l}
                    {'\n'}
                  </span>
                ))}
              </code>
            </pre>
          );
        }
        return (
          <div key={i} className={cn(b.kind === 'item' && 'xj-dg-item', hit && 'xj-dg-chg')}>
            <LazyMd>{b.text}</LazyMd>
          </div>
        );
      })}
    </div>
  );
}

/**
 * 草稿抽屉。同一条续接链上的各稿可以切换;返工稿可标出相对上一稿的改动。
 * 这里没有「放进项目」的按钮:转正要经 Claude(它用复制命令,不重写内容)。
 */
export function DraftDrawer({ target, views, onClose }: { target: DelegationView | null; views: readonly DelegationView[]; onClose: () => void }) {
  const versions = useMemo(
    () => (target ? views.filter((x) => x.threadId === target.threadId && x.draft).sort((a, b) => a.round - b.round) : []),
    [target, views],
  );
  const [curId, setCurId] = useState<string | null>(null);
  const [mark, setMark] = useState(true);
  const [texts, setTexts] = useState<Record<string, string>>({});
  useEffect(() => setCurId(target?.id ?? null), [target]);

  const idx = Math.max(0, versions.findIndex((x) => x.id === curId));
  const cur = versions[idx];
  const prev = idx > 0 ? versions[idx - 1] : undefined;

  useEffect(() => {
    for (const x of [cur, prev]) {
      if (!x || texts[x.id] !== undefined) continue;
      api
        .delegationDraft(x.id)
        .then((r) => setTexts((t) => ({ ...t, [x.id]: r.content })))
        .catch(() => setTexts((t) => ({ ...t, [x.id]: '' })));
    }
  }, [cur, prev, texts]);

  const content = cur ? texts[cur.id] : undefined;
  const before = prev ? texts[prev.id] : undefined;
  const changed = useMemo(() => (content !== undefined && before !== undefined ? changedLines(before, content) : null), [content, before]);
  const path = cur?.draft?.path ?? '';

  return (
    <Drawer
      open={!!target}
      onClose={onClose}
      title="文档草稿"
      meta={cur ? `${cur.agentLabel} · ${cur.scene} · ${cur.id}${cur.round > 1 ? `(续接第 ${cur.round} 轮)` : ''}${cur.model ? ` · ${cur.model}` : ''}` : undefined}
      foot={
        cur ? (
          <>
            <span className="xj-dg-path" title={path}>
              {tildePath(path)}
            </span>
            <button className="btn btn-sm" onClick={() => copy(path, '路径')}>
              复制路径
            </button>
            <button className="btn btn-sm btn-primary" disabled={!content} onClick={() => content && copy(content, '全文')}>
              复制全文
            </button>
          </>
        ) : undefined
      }
    >
      {cur && (
        <div className="xj-dg-draft">
          <div className="xj-dg-dbar">
            {versions.length > 1 && (
              <div className="filter-tabs" role="group">
                {versions.map((x, i) => (
                  <button key={x.id} className={x.id === cur.id ? 'active' : ''} aria-pressed={x.id === cur.id} onClick={() => setCurId(x.id)}>
                    第{ORD[i] ?? i + 1}稿{i > 0 ? ' · 返工' : ''}
                  </button>
                ))}
              </div>
            )}
            {prev && changed && <span className="xj-dg-chgn">与上一稿相比改了 {changed.size} 行</span>}
            {prev && (
              <label className="xj-dg-sw">
                <span
                  className={cn('switch', mark && 'on')}
                  role="switch"
                  aria-checked={mark}
                  tabIndex={0}
                  onClick={() => setMark(!mark)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setMark(!mark);
                    }
                  }}
                />
                标出改动
              </label>
            )}
          </div>
          {content === undefined ? (
            <div className="xj-dg-note">正在读取草稿…</div>
          ) : content === '' ? (
            <div className="xj-dg-note">草稿文件读不到了(可能已被移走)。路径见下方。</div>
          ) : (
            <DraftBody content={content} changed={prev && mark ? changed : null} />
          )}
          <div className="xj-dg-how">
            草稿存在项目之外,不会自己进仓库。要放进项目,告诉 Claude 放到哪(比如「把这一稿放到 README.md」),它会原样复制过去,不重写内容。
          </div>
        </div>
      )}
    </Drawer>
  );
}
