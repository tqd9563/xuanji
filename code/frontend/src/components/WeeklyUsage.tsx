import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { api } from '@/api/client';
import type { WeeklyUsageReport, WeeklyUsageSample } from '@/api/types';
import { usePoll } from '@/lib/hooks';
import { ProjChip } from '@/components/shared';
import {
  DAY,
  GAP,
  HOUR,
  PACE_PER_HOUR,
  WEEK,
  fmtHm,
  fmtMd,
  fmtWd,
  hourOf,
  hourlyBars,
  monotonePath,
  nextMidnight,
  paceTarget,
  sessionShares,
  windowAnchor,
  windowRuns,
  windowStart,
} from '@/lib/weekly-usage';

/**
 * 仪表盘 Weekly 用量曲线(获批原型 wiki/design/prototype-weekly-usage.html,DESIGN.md「Weekly 用量曲线」)。
 * 左轴累计 %、右轴每小时增量 %/h;匀速目标与 75% 警戒线作对照;悬停 / 点按看该小时的会话构成。
 */

// 几何(px):左右各留轴标签位,柱与曲线共用同一绘图区
const L = 36;
const R = 44;
const T = 10;
const PH = 250;
const AX = T + PH;
const SVG_H = AX + 22;
const WARN = 75;

const SRC_LABEL = { web: 'web', cron: '定时', terminal: '终端' } as const;
const SAMPLE_SRC = { probe: '整点探针', session: '派发会话 · 回合结束' } as const;
const f1 = (v: number) => v.toFixed(1);

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** children:接在图例之下的同卡附属块(仪表盘用量区左卡放 7 日活动热力图,同属「按天的时间维度」) */
export function WeeklyUsagePanel({ children }: { children?: ReactNode }) {
  const { data } = usePoll(api.weeklyUsage, 5 * 60_000);
  const [chartRef, chartW] = useWidth<HTMLDivElement>();
  const svgW = Math.max(0, chartW - 36); // .wk-chart 左右各 18px 内边距

  const view = useMemo(() => (data ? buildView(data) : null), [data]);
  const last = view?.samples[view.samples.length - 1];
  const now = data?.now ?? Date.now();
  const anchor = view?.anchor ?? windowAnchor([]);
  const nextReset = windowStart(now, anchor) + WEEK;
  const left = nextReset - now;
  const stale = !!last && now - last.ts > GAP;

  let note: { text: string; warn?: boolean } | null = null;
  if (data && view) {
    if (data.probe.failures > 0 && (stale || !last)) {
      note = {
        warn: true,
        text: `最近 ${data.probe.failures} 次探针失败:${data.probe.lastError ?? '用量接口无返回'}(SDK 实验接口,可能已变更)${last ? ` · 曲线截至 ${fmtMd(last.ts)} ${fmtHm(last.ts)}` : ''}`,
      };
    } else if (!last) {
      note = { text: '还没有读数 · 整点探针会在一分钟内补上第一条' };
    } else if (view.samples[0]!.ts > view.start + HOUR) {
      const first = view.samples[0]!.ts;
      const hrs = Math.floor((last.ts - first) / HOUR);
      const got = hrs >= 1 ? `已采样 ${hrs} 小时` : `刚开始采样(${view.samples.length} 个读数)`;
      note = { text: `数据积累中 · ${got},${fmtMd(first)} ${fmtHm(first)} 起;完整 7 天曲线要到 ${fmtMd(first + WEEK)} ${fmtHm(first + WEEK)}` };
    }
  }

  const tg = last ? paceTarget(last.ts, anchor) : 0;
  const diff = last ? last.all - tg : 0;

  return (
    <div className="panel wk-panel">
      <div className="panel-head wk-head">
        <h2>Weekly 用量</h2>
        <span className="sub wk-sub" title={data?.caliber}>
          {data ? '近 7 天 · 每小时采样 · UTC+8 · claude.ai 官方口径' : '近 7 天 · 加载中…'}
        </span>
        <span className="wk-read">
          <span className="wk-key">
            <i className="wk-sw wk-sw-all" />
            All models <b className="mono">{last ? `${f1(last.all)}%` : '—'}</b>
          </span>
          {view?.modelName && (
            <span className="wk-key">
              <i className="wk-sw wk-sw-model" />
              {view.modelName} <b className="mono">{last?.modelPct !== undefined ? `${f1(last.modelPct)}%` : '—'}</b>
            </span>
          )}
          {last && (
            <span className="wk-pace">
              匀速 <b className="mono">{f1(tg)}%</b>{' '}
              <span className={diff > 0 ? 'wk-ahead' : 'wk-behind'}>
                {diff > 0 ? '超前' : '落后'} {f1(Math.abs(diff))}
              </span>
            </span>
          )}
          <span className="wk-reset mono" title="周窗口重置时刻(官方 resets_at)">
            {fmtMd(nextReset)} {fmtWd(nextReset)} {fmtHm(nextReset)} 重置 · 剩 {Math.floor(left / DAY)} 天 {Math.floor((left % DAY) / HOUR)} 小时
            {stale && last ? ` · 读数截至 ${fmtHm(last.ts)}` : ''}
          </span>
        </span>
      </div>
      {note && <div className={`wk-note${note.warn ? ' wk-note-warn' : ''}`}>{note.text}</div>}
      <div className={`wk-chart${data ? '' : ' wk-loading'}`} ref={chartRef}>
        {svgW > 0 && <Chart data={data} view={view} width={svgW} />}
      </div>
      <div className="wk-legend">
        <span><i className="wk-lg-pace" />匀速目标:一周正好用满 100%</span>
        <span><i className="wk-lg-bar" />柱:每小时增量(右轴 %/h,≥2× 匀速标黄,浅色 = 无采样区间均摊)</span>
        <span><i className="wk-lg-paceh" />匀速每小时 {PACE_PER_HOUR.toFixed(2)}%</span>
        <span><i className="wk-lg-warn" />{WARN}% 官方警戒线</span>
        <span><i className="wk-lg-reset" />周窗口重置 · 每{fmtWd(anchor)} {fmtHm(anchor)}</span>
      </div>
      {children}
    </div>
  );
}

interface View {
  start: number;
  end: number;
  anchor: number;
  samples: WeeklyUsageSample[];
  modelName?: string;
}

function buildView(data: WeeklyUsageReport): View {
  const end = data.now;
  const start = end - WEEK;
  // 多取的 2 小时只用于算第一根柱的前值,不画在视图外
  const samples = data.samples;
  let modelName: string | undefined;
  for (let i = samples.length - 1; i >= 0 && !modelName; i--) modelName = samples[i]!.modelName;
  return { start, end, anchor: windowAnchor(samples), samples, modelName };
}

function Chart({ data, view, width: W }: { data: WeeklyUsageReport | null; view: View | null; width: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const start = view?.start ?? Date.now() - WEEK;
  const end = view?.end ?? Date.now();
  const x = (t: number) => L + ((t - start) / (end - start)) * (W - L - R);
  const y = (v: number) => T + PH - (v / 100) * PH;

  const anchor = view?.anchor ?? windowAnchor([]);
  const samples = view?.samples ?? [];
  const bars = useMemo(() => (view ? hourlyBars(view.samples, view.anchor, view.start) : []), [view]);
  const runs = useMemo(() => (view ? windowRuns(view.samples, view.anchor) : []), [view]);
  // 右轴上限 = 最大小时速率 × 2(至少 2%/h):柱子只占下半区,不和上方曲线抢位置
  const rNeed = Math.max(PACE_PER_HOUR * 2, ...bars.map((b) => b.rate)) * 2;
  // 取「四等分后刻度仍是整洁数」的上限,右轴不出现 +2.3 这类刻度
  const rMax = [2, 4, 8, 12, 16, 20, 24, 32, 40, 60, 80, 100].find((v) => v >= rNeed) ?? 100;
  const yr = (v: number) => T + PH - (Math.min(v, rMax) / rMax) * PH;
  const visible = samples.filter((s) => s.ts >= start);
  const last = samples[samples.length - 1];

  const dayW = (DAY / (end - start)) * (W - L - R);
  const days: number[] = [];
  for (let t = nextMidnight(start); t <= end; t += DAY) days.push(t);
  const bw = Math.max(1.5, ((W - L - R) / (7 * 24)) * 0.7);

  // 窗口重置竖线:视图内的每一次重置
  const resets: number[] = [];
  for (let r = windowStart(start, anchor) + WEEK; r <= end; r += WEEK) resets.push(r);
  // 匀速目标线:每个窗口从 0 直线到 100%(裁到视图内)
  const paceSegs: [number, number][] = [];
  for (let ws = windowStart(start, anchor); ws < end; ws += WEEK) paceSegs.push([Math.max(ws, start), Math.min(ws + WEEK, end)]);

  const pick = (e: ReactPointerEvent<SVGRectElement>) => {
    const r = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect();
    const mx = e.clientX - r.left;
    let best = -1;
    let bd = Infinity;
    visible.forEach((p, i) => {
      const d = Math.abs(x(p.ts) - mx);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    setHover(best >= 0 && bd <= 24 ? best : null);
  };

  const hp = hover !== null ? visible[hover] : undefined;

  return (
    <>
      <svg className="wk-svg" width={W} height={SVG_H} viewBox={`0 0 ${W} ${SVG_H}`} role="img" aria-label="近 7 天 Weekly 用量曲线">
        {[0, 25, 50, 75, 100].map((v) => {
          const rv = (rMax * v) / 100;
          return (
            <g key={v}>
              <line className="wk-grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
              <text x={L - 6} y={y(v) + 3.5} textAnchor="end">{v}%</text>
              {data && (
                <text className="wk-raxis" x={W - R + 6} y={y(v) + 3.5}>
                  {v === 0 ? '0' : `+${Number.isInteger(rv) ? rv : f1(rv)}`}
                </text>
              )}
            </g>
          );
        })}
        {data && <text className="wk-raxis" x={W} y={AX + 15} textAnchor="end">%/h</text>}
        <line className="wk-warn" x1={L} x2={W - R} y1={y(WARN)} y2={y(WARN)} />
        {days.map((t, i) => (
          <g key={t}>
            <line className="wk-day" x1={x(t)} x2={x(t)} y1={T} y2={AX} />
            {(dayW >= 40 || i % 2 === 0) && (
              <text x={x(t) + 5} y={AX + 15}>{dayW >= 76 ? `${fmtMd(t)} ${fmtWd(t)}` : fmtMd(t)}</text>
            )}
          </g>
        ))}
        {data && (
          <>
            {bars.map((b) => {
              const h = T + PH - yr(b.rate);
              if (h <= 0) return null;
              const cls = b.est ? 'wk-bar wk-bar-est' : b.partial ? 'wk-bar wk-bar-partial' : b.rate >= PACE_PER_HOUR * 2 ? 'wk-bar wk-bar-hot' : 'wk-bar';
              return <rect key={b.hour} className={cls} x={x(b.hour + HOUR) - bw} y={T + PH - h} width={bw} height={h} rx={1} />;
            })}
            <line className="wk-pace-h" x1={L} x2={W - R} y1={yr(PACE_PER_HOUR)} y2={yr(PACE_PER_HOUR)} />
            {paceSegs.map(([a, b]) => (
              <line key={a} className="wk-pace-line" x1={x(a)} y1={y(paceTarget(a, anchor))} x2={x(b)} y2={y(paceTarget(b - 1, anchor))} />
            ))}
            {resets.map((r) => {
              const flip = x(r) + 110 > W - R;
              return (
                <g key={r}>
                  <line className="wk-reset-line" x1={x(r)} x2={x(r)} y1={T} y2={AX} />
                  <text className="wk-reset-label" x={x(r) + (flip ? -5 : 5)} y={T + 12} textAnchor={flip ? 'end' : 'start'}>
                    重置 {fmtMd(r)} {fmtHm(r)}
                  </text>
                </g>
              );
            })}
            <clipPath id="wk-clip">
              <rect x={L} y={0} width={W - L - R} height={SVG_H} />
            </clipPath>
            <g clipPath="url(#wk-clip)">
              {runs.map((run) => {
                const pa = run.map((p) => [x(p.t), y(p.all)] as [number, number]);
                const pm = run.filter((p) => p.model !== undefined).map((p) => [x(p.t), y(p.model!)] as [number, number]);
                const la = monotonePath(pa);
                return (
                  <g key={run[0]!.t}>
                    {pa.length > 1 && <path className="wk-area" d={`${la}L${pa[pa.length - 1]![0]},${y(0)}L${pa[0]![0]},${y(0)}Z`} />}
                    {pm.length > 0 && <path className="wk-line-model" d={monotonePath(pm)} />}
                    <path className="wk-line-all" d={la} />
                  </g>
                );
              })}
            </g>
            {last && last.ts >= start && (
              <>
                {last.modelPct !== undefined && <circle className="wk-dot wk-dot-model" cx={x(last.ts)} cy={y(last.modelPct)} r={3.5} />}
                <circle className="wk-dot" cx={x(last.ts)} cy={y(last.all)} r={4} />
              </>
            )}
            {hp && (
              <>
                <line className="wk-cross" x1={x(hp.ts)} x2={x(hp.ts)} y1={T} y2={AX} />
                {hp.modelPct !== undefined && <circle className="wk-hdot wk-hdot-model" cx={x(hp.ts)} cy={y(hp.modelPct)} r={3.5} />}
                <circle className="wk-hdot" cx={x(hp.ts)} cy={y(hp.all)} r={4} />
              </>
            )}
            <rect
              className="wk-hit"
              x={L}
              y={T}
              width={Math.max(0, W - L - R)}
              height={PH}
              onPointerMove={pick}
              onPointerDown={pick}
              onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
            />
          </>
        )}
      </svg>
      {hp && view && data && <Tip p={hp} prev={samples[samples.indexOf(hp) - 1]} data={data} view={view} bars={bars} px={x(hp.ts)} W={W} />}
    </>
  );
}

function Tip({
  p,
  prev,
  data,
  view,
  bars,
  px,
  W,
}: {
  p: WeeklyUsageSample;
  prev?: WeeklyUsageSample;
  data: WeeklyUsageReport;
  view: View;
  bars: ReturnType<typeof hourlyBars>;
  px: number;
  W: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [tw, setTw] = useState(320);
  useEffect(() => {
    if (ref.current) setTw(ref.current.offsetWidth);
  }, [p]);
  const tg = paceTarget(p.ts, view.anchor);
  const diff = p.all - tg;
  const h = hourOf(p.ts);
  const bar = bars.find((b) => b.hour === h);
  const gap = !!prev && p.ts - prev.ts > GAP;
  // 会话构成区间:正常 = 本小时;前有空档 = 从上一个样本起合计
  const from = gap ? Math.floor(prev!.ts / HOUR) * HOUR : h;
  const to = h + HOUR;
  const shares = sessionShares(data.hourly, from, to);
  const rangeTxt = gap ? `${fmtHm(prev!.ts)}–${fmtHm(p.ts)} 合计` : `${fmtHm(h)}–${fmtHm(Math.min(h + HOUR, p.ts))}`;
  let inc = '—';
  if (bar) inc = bar.est ? `≈ +${bar.delta.toFixed(2)}/h(均摊)` : bar.partial ? `+${f1(bar.delta)} / ${Math.round(bar.span / 60_000)} 分钟` : `+${f1(bar.delta)}`;
  // 提示框相对 .wk-chart 定位(左右内边距各 18px);右侧放不下就翻到十字线左边
  const right = px + 18 + 16;
  const left = right + tw > W + 36 ? px + 18 - tw - 16 : right;

  return (
    <div className="wk-tip" ref={ref} style={{ left: Math.max(0, left) }}>
      <div className="wk-tip-h">
        {fmtMd(p.ts)} {fmtWd(p.ts)} {fmtHm(p.ts)} <span className="wk-tip-tz">UTC+8</span>
      </div>
      <div className="wk-tip-r"><i className="wk-sw wk-sw-all" />All models<b>{f1(p.all)}%</b></div>
      {p.modelPct !== undefined && (
        <div className="wk-tip-r"><i className="wk-sw wk-sw-model" />{p.modelName ?? view.modelName}<b>{f1(p.modelPct)}%</b></div>
      )}
      <div className="wk-tip-r"><i className="wk-sw wk-sw-pace" />匀速目标<b>{f1(tg)}%</b></div>
      <div className="wk-tip-r wk-tip-sep">
        较匀速<b className={diff > 0 ? 'wk-ahead' : 'wk-behind'}>{diff > 0 ? '超前' : '落后'} {f1(Math.abs(diff))}</b>
      </div>
      <div className="wk-tip-r">本小时增量<b>{inc}</b></div>
      <div className="wk-ss">
        {shares.list.length === 0 ? (
          <div className="wk-ss-h">{rangeTxt} · 本机无会话消耗</div>
        ) : (
          <>
            <div className="wk-ss-h">
              主要消耗 · {rangeTxt} · {shares.list.length + shares.restCount} 个会话
            </div>
            {shares.list.map((s, i) => (
              <div className="wk-ss-r" key={i}>
                <ProjChip name={s.project} />
                <span className="wk-ss-t" title={s.title}>{s.title}</span>
                <span className="wk-ss-src">{SRC_LABEL[s.source]}</span>
                <b>{Math.round(s.pct)}%</b>
              </div>
            ))}
            {shares.restCount > 0 && (
              <div className="wk-ss-r wk-ss-more">
                <span className="wk-ss-t">其余 {shares.restCount} 个</span>
                <b>{Math.round(shares.restPct)}%</b>
              </div>
            )}
          </>
        )}
      </div>
      <div className="wk-tip-src">
        {gap ? `前 ${Math.round((p.ts - prev!.ts) / HOUR) - 1} 小时无采样,增量按小时均摊 · ` : ''}读数来源:{SAMPLE_SRC[p.source]} · 会话占比按本机 jsonl 牌价成本估算
      </div>
    </div>
  );
}
