import { createContext, Fragment, memo, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from 'react';
import Markdown, { defaultUrlTransform, type Components, type Options as MarkdownOptions } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from '@/api/client';
import { cn, fullTime, msgClock, prCardText, projBg, projColor } from '@/lib/utils';
import { splitMentions } from '@/lib/delegate';
import { knownAgentIds } from '@/lib/delegate-agents';
import type { SessionState } from '@/api/types';
import { fenceBody, parse } from '@/lib/composer-code';
import { scheduleIdle } from '@/lib/replay-mount';
import { localHtmlUrlTransform, pathFromFileHref, rehypeLocalHtml } from '@/lib/local-html';

// ---------- Markdown 渲染(统一出口) ----------

/** 外链点击统一在 window 捕获阶段接管(installExternalLinkHandler)。
 *  为什么不挂在 React 的 onClick 上:Pake 壳在 document 上注入了自己的 a[target=_blank]
 *  拦截器,它先 preventDefault 再走 Tauri IPC,IPC 不可用时就"点了没反应";React 的委托
 *  监听器挂在根容器上,壳的 document 捕获监听跑在它之前。捕获阶段顺序是 window → document,
 *  所以只有 window 捕获监听能抢在壳前面。
 *  打开方式:本机访问(壳固定加载 127.0.0.1:7777)一律交后端 `open <url>` 唤起系统默认浏览器
 *  —— window.open 在 WKWebView 里会返回一个什么都不做的桩窗口,返回值不能当能力检测用。 */
function externalHref(target: EventTarget | null): string | null {
  const a = (target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!a) return null;
  let url: URL;
  try {
    url = new URL(a.href, window.location.href);
  } catch {
    return null;
  }
  if (url.protocol === 'file:') return url.href; // 本地 HTML(lib/local-html),由后端 open 兜底
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.origin === window.location.origin) return null; // 站内链接不接管
  return url.href;
}

function openExternal(href: string) {
  // 浏览器不允许 http 页面打开 file://,一律交后端 `open <路径>` 用系统默认浏览器打开(仅限本机)
  const local = pathFromFileHref(href);
  if (local !== null) {
    void api.openLocalHtml(local).catch(() => {});
    return;
  }
  if (['127.0.0.1', 'localhost'].includes(window.location.hostname)) {
    void api.openUrl(href).catch(() => {});
    return;
  }
  const w = window.open(href, '_blank');
  if (w) w.opener = null; // 防 reverse tabnabbing(会话内容按不可信数据处理)
}

// 修饰键点击(⌘/Ctrl/Shift/中键)交给默认行为
function isPlainPrimary(e: globalThis.MouseEvent | PointerEvent) {
  return !(e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0);
}

/** 触摸板轻触在 WKWebView 里首次不派发 click(2026-08-05 屏幕探针实测:首次轻触只有
 *  pointerup/mouseup,连配对的 pointerdown 都没有,第二次才是完整的 down→up→click)。
 *  所以主通道走 pointerdown/pointerup,click 只兜底键盘激活,并吞掉 pointer 之后补发的
 *  那次 click 以免双开。用 pointerup 而非 pointerdown:拖拽选中文字时可按位移取消。 */
let pointerStart: { href: string; x: number; y: number } | null = null;
let swallowNextClick = false;

function onPointerDown(e: PointerEvent) {
  pointerStart = null;
  if (!isPlainPrimary(e)) return;
  const href = externalHref(e.target);
  if (href) pointerStart = { href, x: e.clientX, y: e.clientY };
}

function onPointerUp(e: PointerEvent) {
  const start = pointerStart;
  pointerStart = null;
  if (!isPlainPrimary(e)) return;
  let href: string | null;
  if (start) {
    // 只按位移判定:pointerup 的 target 可能因 blur/重排换了元素,拿它当判据会漏触发
    if (Math.abs(e.clientX - start.x) > 6 || Math.abs(e.clientY - start.y) > 6) return; // 拖拽选中,不当点击
    href = start.href;
  } else {
    // 触摸板首次轻触(尤其焦点在输入框时)WKWebView 只派发 pointerup,没有配对的 pointerdown;
    // 没有 down 就不可能是拖拽选中,直接当一次点击处理。
    href = externalHref(e.target);
    if (!href) return;
  }
  e.preventDefault();
  swallowNextClick = true;
  // 若浏览器没有补发 click(preventDefault 可能已抑制),及时撤销标记,免得吞掉下一次无关点击
  window.setTimeout(() => {
    swallowNextClick = false;
  }, 400);
  openExternal(href);
}

function onClick(e: globalThis.MouseEvent) {
  if (swallowNextClick) {
    swallowNextClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  if (!isPlainPrimary(e)) return;
  const href = externalHref(e.target);
  if (!href) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  openExternal(href);
}

/** 在应用入口调用一次:全局接管外链点击(捕获阶段,抢在 Pake 壳注入的 document 拦截器前) */
export function installExternalLinkHandler() {
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('click', onClick, true);
}

const ICON_COPY = (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 5.5v-2a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3.5V9A1.5 1.5 0 0 0 4 10.5h1.5" />
  </svg>
);
const ICON_CHECK = (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M3 8.5 6.5 12 13 4.5" />
  </svg>
);

/** 代码块 + 右上角复制按钮。
 *  外面必须包一层定位壳:pre 自身横向滚动,按钮直接挂 pre 上会随内容一起滚出可视区。
 *  取文本走 ref 读 DOM 的 textContent,而不是从 children 里拼 —— children 是
 *  react-markdown 的节点树,拼出来的字符串未必等于用户实际看到的代码。 */
export function CodeBlock({ children }: { children?: ReactNode }) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const copy = async () => {
    const text = preRef.current?.textContent ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return; // 非安全上下文 / 用户拒权:失败就不亮「已复制」,不谎报成功
    }
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="codeblock">
      <pre ref={preRef}>{children}</pre>
      <button
        className={cn('copy-btn', copied && 'copied')}
        onClick={() => void copy()}
        aria-label={copied ? '已复制代码' : '复制代码'}
        title="复制代码"
      >
        {copied ? ICON_CHECK : ICON_COPY}
        <span>{copied ? '已复制' : '复制'}</span>
      </button>
    </div>
  );
}

// 链接一律标记新窗口:浏览器里避免同窗导航把 SPA 整页带走。
const MD_COMPONENTS: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  pre: ({ node: _node, children }) => <CodeBlock>{children}</CodeBlock>,
};

/** 裸 URL 自动成链的尾部修剪:GFM 的 autolink 只认 ASCII 标点作终止符,中文正文里
 *  「…/merge_requests/102(`feature/x`」会把全角括号、反引号、中文一并吞进 href。
 *  规则:遇到第一个非 ASCII 可见字符即连同其后全部截断,再剔掉尾部反引号与星号
 *  (加粗写法 `**url**` 的闭合 `**` 也会被吞,得到的非法端口让 new URL 抛错,
 *  外链接管与默认导航都放弃,表现为「点了没反应」——2026-08-11 实测)。
 *  代价:含未转义中文路径或以 `*` 结尾的 URL 会被截断——Claude 输出里几乎都是
 *  percent-encoded,可接受。 */
export function trimAutolinkTail(url: string): string {
  return url.replace(/[^!-~][\s\S]*$/, '').replace(/[`*]+$/, '');
}

type MdNode = { type: string; url?: string; value?: string; children?: MdNode[] };

/** remark 插件:把 autolink 误吞的尾巴从 link 里退回成普通文本 */
function remarkTrimAutolink() {
  return (tree: MdNode) => {
    const walk = (node: MdNode) => {
      const kids = node.children;
      if (!kids) return;
      for (let i = 0; i < kids.length; i++) {
        const child = kids[i];
        if (!child) continue;
        const text = child.children?.length === 1 ? child.children[0] : undefined;
        // 只处理 autolink(链接文本与 url 完全一致),显式 [文本](url) 不动
        if (child.type === 'link' && child.url && text?.type === 'text' && text.value === child.url) {
          const trimmed = trimAutolinkTail(child.url);
          if (trimmed && trimmed !== child.url) {
            const rest = child.url.slice(trimmed.length);
            child.url = trimmed;
            text.value = trimmed;
            kids.splice(i + 1, 0, { type: 'text', value: rest });
            i++;
          }
        }
        walk(child);
      }
    };
    walk(tree);
  };
}

/**
 * 用户自己发的消息:只渲染代码语法(行内 `x` 与 ``` 代码块),其余一律原样。
 *
 * 刻意不走完整 markdown —— 用户 prompt 里的路径、`#`、`*`、`_` 是字面内容,
 * 被解析成标题/斜体只会毁掉原文;而代码块是用户在输入框里明确写下的结构(输入框
 * 已经给它上了高亮),发出去必须还是代码块,不能退回成一串生 ```。
 * 切片口径与输入框高亮共用 lib/composer-code 的 parse(),两边永远一致。
 *
 * 换行由容器的 white-space: pre-wrap 保留(用户消息「多行不折叠」的既有行为),
 * 故相邻普通块之间要补回 '\n';代码块是块级元素,与相邻块之间不补,否则多出空行。
 */
export const UserText = memo(function UserText({ text }: { text: string }) {
  const blocks = parse(text);
  const agentIds = knownAgentIds();
  return (
    <>
      {blocks.map((b, i) => {
        const prev = blocks[i - 1];
        const sep = i > 0 && prev?.type === 'plain' && b.type === 'plain' ? '\n' : '';
        if (b.type === 'fence') {
          // 未闭合的围栏照样按代码块渲染,所见即所得
          return (
            <CodeBlock key={i}>
              <code>{fenceBody(b)}</code>
            </CodeBlock>
          );
        }
        return (
          <Fragment key={i}>
            {sep}
            {b.segs.map((sg, j) =>
              sg.cls === 'tk-inline' ? (
                <code key={j}>{sg.text.slice(1, -1)}</code>
              ) : (
                // 普通文字里的点名(@gemini)高亮;代码片段不走这里,所以代码里的 @ 不会被误标
                <Fragment key={j}>
                  {splitMentions(sg.text, agentIds).map((p, k) =>
                    p.mention ? (
                      <span key={k} className="xj-dg-at">
                        {p.text}
                      </span>
                    ) : (
                      p.text
                    ),
                  )}
                </Fragment>
              ),
            )}
          </Fragment>
        );
      })}
    </>
  );
});

/**
 * markdown 流水线预热。
 *
 * react-markdown 头一次跑要付一笔与内容多少无关的固定成本(unified/micromark 流水线
 * 构建 + JIT),实测冷态渲染 10 条短消息 4.2s,而预热之后 200 条只要 84ms(0.4ms/条)。
 * 「点进会话要等一两秒」的大头就是这笔冷启动落在了用户点击的那一刻。
 * 这里在应用空闲时先离屏渲染一次(内容覆盖标题/列表/代码/链接/表格等常见分支),
 * 把这笔钱提前付掉;渲染完即卸载,不留 DOM。
 */
const WARMUP_MD = [
  '# 预热',
  '',
  '正文 **加粗** 与 `行内代码`,还有[链接](https://example.com)。',
  '',
  '- 列表甲',
  '- 列表乙',
  '',
  '| 列 | 值 |',
  '| --- | --- |',
  '| 甲 | 1 |',
  '',
  '```ts',
  'const warm = true;',
  '```',
].join('\n');

export function MdWarmup() {
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (warm) return;
    return scheduleIdle(() => setWarm(true));
  }, [warm]);
  useEffect(() => {
    if (!warm) return;
    // 渲染过一次就够了,留着只会让每次重渲染多走一遍 diff
    const t = setTimeout(() => setWarm(false), 0);
    return () => clearTimeout(t);
  }, [warm]);
  if (!warm) return null;
  return (
    <div aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', visibility: 'hidden' }}>
      <Md>{WARMUP_MD}</Md>
    </div>
  );
}

/** 提前这么多像素开始解析(约一屏),让滚动到之前就已经是渲染好的 markdown */
const LAZY_MD_ROOT_MARGIN = '200px 0px';

/**
 * 当前的滚动容器(抽屉滚动体等)。LazyMd 要把它作为 IntersectionObserver 的 root:
 * 默认 root(视口)下祖先容器的裁剪一样生效,而 rootMargin 只放大 root 矩形,
 * 于是「提前一屏解析」在内嵌滚动容器里完全失效,变成滚到眼前才解析。
 */
export const ScrollRootContext = createContext<RefObject<HTMLElement> | null>(null);

/**
 * 视口驱动的 markdown:进入(或接近)视口才真正解析,之前按纯文本放着。
 *
 * react-markdown 的 remark/hast 流水线是回放页最大的单项开销(536 条事件的会话里
 * micromark + hast-to-react 实测 ~6.5s),而一屏最多看见几条——按视口付费即可。
 * 解析过就不回退:滚回去不会重新抖动,也不会反复付解析成本。
 */
export const LazyMd = memo(function LazyMd({ children }: { children: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const rootRef = useContext(ScrollRootContext);
  const [parsed, setParsed] = useState(false);

  useEffect(() => {
    if (parsed) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setParsed(true); // 环境不支持就退回原行为,宁可慢也不能不渲染
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setParsed(true);
          io.disconnect();
        }
      },
      { root: rootRef?.current ?? null, rootMargin: LAZY_MD_ROOT_MARGIN },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [parsed, rootRef]);

  if (parsed) return <Md>{children}</Md>;
  // 占位用纯文本(pre-wrap 保留换行),高度与解析后接近,滚动条不会大幅跳
  return <div className="md-pending" ref={ref}>{children}</div>;
});

const MD_REMARK: MarkdownOptions['remarkPlugins'] = [remarkGfm, remarkTrimAutolink];
const MD_REHYPE: MarkdownOptions['rehypePlugins'] = [rehypeLocalHtml];
const mdUrlTransform = (url: string) => localHtmlUrlTransform(url, defaultUrlTransform);

/** Claude 输出的 markdown 统一渲染:gfm(裸 URL 自动成链)+ 尾巴修剪 + 外链新窗口打开 */
export const Md = memo(function Md({
  children,
  rehypePlugins,
}: {
  children: string;
  /** 追加的 rehype 插件(经验页用它做命中高亮与 [[关联]] 链接);传稳定引用,否则 memo 失效 */
  rehypePlugins?: MarkdownOptions['rehypePlugins'];
}) {
  return (
    <Markdown
      remarkPlugins={MD_REMARK}
      rehypePlugins={rehypePlugins ? [rehypeLocalHtml, ...rehypePlugins] : MD_REHYPE}
      urlTransform={mdUrlTransform}
      components={MD_COMPONENTS}
    >
      {children}
    </Markdown>
  );
});

// ---------- 状态胶囊 ----------

const PILL: Record<SessionState | 'err', { cls: string; label: string }> = {
  running: { cls: 'pill-run', label: '运行中' },
  blocked: { cls: 'pill-blk', label: '等待输入' },
  review: { cls: 'pill-rev', label: '验收中' },
  idle: { cls: 'pill-idle', label: '空闲' },
  done: { cls: 'pill-done', label: '已完成' },
  err: { cls: 'pill-err', label: '错误' },
};

export function Pill({ state, label }: { state: SessionState | 'err'; label?: string }) {
  const p = PILL[state];
  return (
    <span className={cn('pill', p.cls)}>
      <span className="dot" />
      {label ?? p.label}
    </span>
  );
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="tag">{children}</span>;
}

/** 项目芯片:等明度分类色,悬停见完整路径 */
export function ProjChip({ name, path }: { name: string; path?: string }) {
  return (
    <span
      className="proj-chip"
      title={path ?? name}
      style={{ color: projColor(name), background: projBg(name) }}
    >
      {name}
    </span>
  );
}

/**
 * 消息发送时间:紧跟角色名的 HH:MM。派发页聊天流与回放抽屉共用同一枚,
 * 保证两条渲染链路的时间样式不会各写各的(2026-08 压缩卡片改一处漏一处的老坑)。
 * 无时间的事件(工具卡、老会话缺 ts)不渲染任何占位。悬停可见完整日期时间。
 */
export function MsgTime({ ts }: { ts: number | string | null | undefined }) {
  const hhmm = msgClock(ts);
  if (!hhmm) return null;
  const full = fullTime(ts) ?? '';
  return <span className="msg-ts" title={full}>{hhmm}</span>;
}

// ---------- 空态 ----------

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <div className="glyph">◌</div>
      {children}
    </div>
  );
}

// ---------- 抽屉(右侧滑入,Esc/点背景关闭) ----------

export function Drawer({
  open,
  onClose,
  title,
  meta,
  foot,
  bodyRef,
  className,
  children,
}: {
  /** 追加到 aside.drawer 上的类名(各页抽屉的局部样式钩子) */
  className?: string;
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  meta?: ReactNode;
  foot?: ReactNode;
  /** 滚动体的 ref:会话内查找(⌘F)需要拿它做查找作用域与高亮定位父级 */
  bodyRef?: RefObject<HTMLDivElement>;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 抽屉里的自绘下拉开着时,Esc 只收下拉(DropUp 自己监听),不连带关掉整个抽屉。
      // 两个监听都挂在 document 上、谁先触发不确定;此刻 React 尚未提交下拉的关闭,DOM 上仍是 .open
      if (document.querySelector('.drawer.show .dd.open')) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <>
      <div className={cn('backdrop', open && 'show')} onClick={onClose} />
      <aside className={cn('drawer', className, open && 'show')} role="dialog" aria-modal="true">
        {open && (
          <>
            <div className="drawer-head">
              <div style={{ minWidth: 0, flex: 1 }}>
                <h2>{title}</h2>
                {meta && <div className="meta">{meta}</div>}
              </div>
              <button className="x-btn" onClick={onClose} aria-label="关闭">
                ✕
              </button>
            </div>
            <div className="drawer-body" ref={bodyRef}>{children}</div>
            {foot && <div className="drawer-foot">{foot}</div>}
          </>
        )}
      </aside>
    </>
  );
}

// ---------- Confirm(应用内确认框:Pake/Tauri 的 WKWebView 不支持 window.confirm) ----------

let pushConfirm: ((msg: string, resolve: (ok: boolean) => void) => void) | null = null;

export function confirmBox(msg: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (pushConfirm) pushConfirm(msg, resolve);
    else resolve(false);
  });
}

export function ConfirmHost() {
  const [req, setReq] = useState<{ msg: string; resolve: (ok: boolean) => void } | null>(null);
  useEffect(() => {
    pushConfirm = (msg, resolve) => setReq({ msg, resolve });
    return () => {
      pushConfirm = null;
    };
  }, []);
  const done = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };
  const doneRef = useRef(done);
  doneRef.current = done;
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      // 吃掉整个按键:不拦截的话同一个 Enter 会继续传给看板键盘导航(确认删除的同时误入会话)
      e.preventDefault();
      e.stopImmediatePropagation();
      doneRef.current(e.key === 'Enter');
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [req]);
  if (!req) return null;
  return (
    <div className="confirm-mask" onClick={() => done(false)}>
      <div className="confirm-box" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <p>{req.msg}</p>
        <div className="confirm-actions">
          <button className="btn btn-sm" onClick={() => done(false)}>取消(Esc)</button>
          <button className="btn btn-sm btn-primary" onClick={() => done(true)} autoFocus>确认(Enter)</button>
        </div>
      </div>
    </div>
  );
}

// ---------- Toast ----------

export interface ToastAction {
  label: string;
  run: () => void;
}
let pushToast: ((msg: string, action?: ToastAction) => void) | null = null;
/** action:提示里附一个可点的动作(如「撤销」),此时停留更久 */
export function toast(msg: string, action?: ToastAction) {
  pushToast?.(msg, action);
}

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [action, setAction] = useState<ToastAction | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    pushToast = (m, a) => {
      setMsg(m);
      setAction(a ?? null);
      setShow(true);
      clearTimeout(timer);
      timer = setTimeout(() => setShow(false), a ? 6000 : 2400);
    };
    return () => {
      pushToast = null;
    };
  }, []);
  return (
    <div className={cn('toast', show && 'show')} role="status">
      {msg}
      {action && (
        <button
          className="toast-act"
          tabIndex={show ? 0 : -1}
          onClick={() => {
            setShow(false);
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

// ---------- 工具调用折叠卡 ----------

/** 工具名 → 类别色,按行为分组(执行/读取/写入/编排/Skill),而非逐工具上色。
 *  data-cat 由 CSS(.toolcard .tc-head .fn[data-cat=...])映射到 --tool-* / --blue / --violet。
 *  mcp__* 与未匹配的工具一律归 'other'(muted 中性),不参与争色。
 *  例外:璇玑自己注入的委派工具(把活交给 Gemini 等外部 agent)是编排行为,与 Task 派子代理同类,归 'orch'。 */
export function toolCategory(name: string): 'skill' | 'exec' | 'read' | 'write' | 'orch' | 'other' {
  if (name === 'mcp__xuanji__delegate') return 'orch';
  if (name === 'Skill' || name === 'SlashCommand') return 'skill';
  if (name === 'Bash' || name === 'BashOutput' || name === 'KillShell') return 'exec';
  if (name === 'Read' || name === 'Grep' || name === 'Glob' || name === 'LSP' || name === 'WebFetch' || name === 'WebSearch') return 'read';
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return 'write';
  if (name === 'Task' || name === 'TodoWrite' || name === 'EnterPlanMode' || name === 'ExitPlanMode') return 'orch';
  return 'other';
}

/** 思考耗时:秒级足够,超过一分钟才进位(思考很少到分钟级,但 adaptive 深思会) */
function fmtThinkDur(ms?: number): string {
  if (ms === undefined) return '';
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  return `${Math.floor(s / 60)}m${Math.round(s % 60)}s`;
}

/**
 * 思考文本超过这个字数就截断加渐隐,给「展开全文」;避免单段思考顶掉整屏。
 * 用字数而非测 scrollHeight:后者要等布局完成再 setState,会在展开瞬间抖一下。
 * 68ch 宽下约 60 字符/行,1200 字符 ≈ 20 行 ≈ CSS 里的 max-height:320px。
 */
const THINK_CLAMP_CHARS = 1200;

/**
 * 思考卡(方案 B):思考中默认展开逐字流出且不可折叠,thinking-end 后收起为一行 + 耗时,可点开回看。
 * 视觉上刻意全中性(faint/muted)——彩色留给工具卡函数名,思考永远是助手正文之后的第二层级。
 * 文本按空行分段直出,不走 markdown:summarized 返回的是模型自写的英文散文摘要,
 * 没有 markdown 结构可言,流式逐帧解析纯属浪费。
 */
export function ThinkingCard({ text, streaming, durationMs }: { text: string; streaming: boolean; durationMs?: number }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const paras = text.split(/\n{2,}/).filter((p) => p.trim());
  const expanded = streaming || open;
  // 流式中不截断(正看着它想),收起后再展开才限高
  const clamped = !streaming && !full && text.length > THINK_CLAMP_CHARS;
  return (
    <div className={cn('thinkcard', streaming && 'live', !streaming && open && 'open')}>
      <button
        className="tk-head"
        aria-expanded={expanded}
        disabled={streaming}
        onClick={() => setOpen((v) => !v)}
      >
        <svg className="ico" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <circle cx="6" cy="6" r="4.6" stroke="currentColor" strokeWidth="1.1" strokeDasharray="2.3 2.1" />
        </svg>
        <span className="tk-label">思考</span>
        <span className="tk-meta">{streaming ? '进行中' : fmtThinkDur(durationMs)}</span>
        {!streaming && <span className="chev">▾</span>}
      </button>
      <div className={cn('tk-body', clamped && 'clamped')}>
        {paras.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {streaming && <span className="caret" />}
        {clamped && (
          <button className="tk-more" onClick={() => setFull(true)}>展开全文</button>
        )}
      </div>
    </div>
  );
}

/** 回放时间线里的「上下文已压缩」卡片:头部一行元信息,展开看压缩摘要全文 */
export const CompactionCard = memo(function CompactionCard({
  trigger,
  preTokens,
  durationMs,
  summary,
}: {
  trigger?: string;
  preTokens?: number;
  durationMs?: number;
  summary?: string;
}) {
  const [open, setOpen] = useState(false);
  const label = trigger === 'auto' ? '上下文自动压缩' : '上下文已压缩';
  const stats = [
    preTokens != null && `压缩前 ${preTokens.toLocaleString()} tokens`,
    durationMs != null && `耗时 ${(durationMs / 1000).toFixed(1)}s`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className={cn('compactcard', open && 'open')}>
      <button className="cc-head" onClick={() => summary && setOpen(!open)} disabled={!summary}>
        <span className="ico">🗜</span>
        <span className="label">{label}</span>
        {stats && <span className="stats">{stats}</span>}
        {summary && <span className="chev">▾</span>}
      </button>
      {open && summary && (
        <div className="cc-body md">
          <Md>{summary}</Md>
        </div>
      )}
    </div>
  );
});

const PR_ICON = {
  gitlab: (
    <path d="M23.955 13.587l-1.342-4.135-2.664-8.189a.455.455 0 0 0-.867 0L16.418 9.45H7.582L4.919 1.263a.455.455 0 0 0-.867 0L1.386 9.45.044 13.587a.924.924 0 0 0 .331 1.03L12 23.054l11.625-8.436a.92.92 0 0 0 .33-1.031" />
  ),
  github: (
    <path d="M12 1.2a10.8 10.8 0 0 0-3.42 21.05c.54.1.74-.24.74-.53v-1.8c-3 .66-3.64-1.45-3.64-1.45-.5-1.25-1.2-1.59-1.2-1.59-.99-.67.08-.66.08-.66 1.08.08 1.65 1.12 1.65 1.12.96 1.65 2.53 1.17 3.15.9.1-.71.38-1.19.69-1.46-2.4-.27-4.92-1.2-4.92-5.34 0-1.18.42-2.15 1.11-2.9-.11-.28-.48-1.38.1-2.87 0 0 .9-.29 2.97 1.1a10.2 10.2 0 0 1 5.4 0c2.06-1.39 2.96-1.1 2.96-1.1.59 1.49.22 2.59.11 2.86.69.75 1.11 1.72 1.11 2.9 0 4.16-2.53 5.07-4.94 5.34.39.33.73.99.73 2v2.97c0 .29.2.64.75.53A10.8 10.8 0 0 0 12 1.2Z" />
  ),
  other: (
    <path
      d="M6 5.4h3.3A3.9 3.9 0 0 1 13.2 9.3v.3M6 7.8v8.4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
  ),
} as const;

/**
 * 回放时间线里的「PR/MR 链接」卡片:pr-link 元事件的落点。
 *
 * 同一个 PR 的重复事件已在 adapter 合并,这里一个 PR 只出一张卡。
 * 事件本身没有状态字段(创建/push/合并写的是同一种记录),故只报次数不报状态。
 */
export const PrLinkCard = memo(function PrLinkCard({
  url,
  platform,
  number,
  repo,
  updates,
  ts,
  lastTs,
}: {
  url: string;
  platform: 'gitlab' | 'github' | 'other';
  number?: number;
  repo?: string;
  updates: number;
  ts?: number | string;
  lastTs?: number | string;
}) {
  const { label, meta } = prCardText({ platform, number, updates, ts });
  // 悬停给完整日期:一个 PR 的更新常跨天(实测有跨 5 天的),行内只有时分会读成时间倒流
  const latest = updates > 0 ? fullTime(lastTs) : null;
  const title = latest ? `${url}\n最近更新 ${latest}` : url;
  return (
    <a className="prcard" data-platform={platform} href={url} target="_blank" rel="noreferrer" title={title}>
      <span className="pr-ico" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="currentColor">
          {PR_ICON[platform]}
        </svg>
      </span>
      <span className="pr-num">{label}</span>
      {repo && <span className="pr-repo">{repo}</span>}
      {meta && <span className="pr-meta">{meta}</span>}
      <span className="pr-go" aria-hidden="true">
        ↗
      </span>
    </a>
  );
});

export const ToolCard = memo(function ToolCard({ name, input, output, isError }: { name: string; input: string; output?: string; isError?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn('toolcard', open && 'open')}>
      <button className="tc-head" onClick={() => setOpen(!open)}>
        <span className="fn" data-cat={toolCategory(name)} style={isError ? { color: 'var(--red)' } : undefined}>
          {name}
        </span>
        <span>{input}</span>
        <span className="chev">▾</span>
      </button>
      <div className="tc-body">{output ?? '(无输出)'}</div>
    </div>
  );
});
