import { reportDispatchCwd } from '@/lib/terminal';
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api } from '@/api/client';
import { getAccount, useAccountPrefs, useLocalPrefs, type SendKey } from '@/lib/prefs';
import { DelegateCard, DraftDrawer } from '@/components/DelegateCard';
import { DELEGATE_TOOL, atQuery, baseName, findMentions, matchDelegations } from '@/lib/delegate';
import { mentionableIds, useDelegateOverview } from '@/lib/delegate-agents';
import type { DelegationView } from '@/api/types';
import { formatCombo, matchKey } from '@/lib/keymap';
import { usePoll, refreshPoll, isTypingTarget, useIsMobile } from '@/lib/hooks';
import { takeDispatchIntent, useDispatch, type ChatItem, type QuestionSpec, chatKey, toggleOption, composeAnswer } from '@/lib/dispatch';
import { resolveCwd } from '@/lib/quick-ask';
import { AUTO_EFFORT, EFFORT_LEVELS, currentEffort, isEffortLevel, mergeResumeEffort, type ResumeEffort } from '@/lib/effort';
import { DEFAULT_MODEL, badgeOf, findModel, modelDetail, modelLabel, currentModel, mergeResumeModel, normalizeModelValue, olderModels, primaryModels, toSdkModel, useModelCatalog, type ResumeModel } from '@/lib/models';
import { canWrapup, cn, daySeparator, fmtTurnDur, idleStatusText, LONG_TURN_MS, markSeen, projHue } from '@/lib/utils';
import { DropUp } from '@/components/DropUp';
import { ResumePalette } from '@/components/ResumePalette';
import { EffortLabel } from '@/components/EffortLabel';
import { EffortPalette } from '@/components/EffortPalette';
import { WdPalette } from '@/components/WdPalette';
import { UpdateCard } from '@/components/UpdateCard';
import { CompactionCard, Md, MsgTime, PrLinkCard, ThinkingCard, ToolCard, UserText, toast, LazyMd, ScrollRootContext } from '@/components/shared';
import { FindBar, useFindInPage } from '@/components/FindBar';
import { TurnHead, TurnOutline } from '@/components/TurnNav';
import { buildTurns, currentTurn, isRealTurn, stepTurn } from '@/lib/turns';
import { RunbookPanel } from '@/components/RunbookPanel';
import { BtwPanel } from '@/components/BtwPanel';
import { isBtwText, parseBtw, pinText } from '@/lib/btw';
import { useRunbook } from '@/lib/runbook';
import { noteContentShown } from '@/lib/jank';
import { insertFence, isInFence, parse, wrapInline } from '@/lib/composer-code';
import { completionName, nameParts, onSkillsChanged, slashQuery, splitCommand, type SlashCmd, type SlashCmdInfo } from '@/lib/slash';
import { buildSlashRows, firstLine, onPromptsChanged, pinnedChips, promptQuery, resolvePromptBody, selectableRows, visiblePrompts, type SlashRow } from '@/lib/prompts';
import type { ClosedSession, Prompt, ReplayEvent, SideQuestion } from '@/api/types';

/**
 * StreamMd — 流式 markdown 渲染,块级记忆化。
 *
 * 核心:按 markdown 顶层块切分(双换行定界,跳过代码栅栏),每块走 <Md> 完整解析。
 * 已完成块用 React.memo 缓存(内容不变就不重渲染);
 * 只有最后一块(正在积累的未闭合块)每帧重渲染,但只解析一小段文本,
 * 不随全文增长而增加每帧解析成本。O(n²) → O(last_block)。
 */
const MdBlock = memo(function MdBlock({ text }: { text: string }) {
  return <Md>{text}</Md>;
});

/** 按 markdown 顶层块切分。尊重代码栅栏,栅栏内的空白行不触发分割。 */
/**
 * 快速提问标记的闪电图标。笔画规格与侧栏导航图标一致(24 视框 / 1.7 线宽 / 圆头圆角),
 * 尺寸由 .qa-ico 按所在容器给(前缀标 12px、空态徽标 14px)。
 */
function QuickAskIcon() {
  return (
    <svg
      className="qa-ico"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M13 2L4 14h7l-1 8 9-12h-7z" />
    </svg>
  );
}

function splitMdBlocks(text: string): string[] {
  const blocks: string[] = [];
  let cur = '';
  let inFence = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) {
      inFence = !inFence;
      cur += line + '\n';
    } else if (!inFence && line.trim() === '') {
      if (cur.trim()) {
        blocks.push(cur.trimEnd());
        cur = '';
      }
    } else {
      cur += line + '\n';
    }
  }
  const last = cur.trimEnd();
  if (last) blocks.push(last);
  return blocks;
}

function StreamMd({ text }: { text: string }) {
  const blocks = useMemo(() => splitMdBlocks(text), [text]);
  return (
    <>
      {blocks.map((block, i) => (
        <MdBlock key={i} text={block} />
      ))}
    </>
  );
}

/**
 * useTypewriter — 打字机平滑层(f9b2cad 解决的是"每帧解析成本",本层解决"到达粒度"):
 * 上游 delta 是成块到达的(SDK/API/网络缓冲一次推几十上百字符),即便渲染零成本,
 * 观感仍是"一坨坨蹦字"。这里把「到达文本」与「显示文本」解耦:每帧只放出少量字符,
 * 积压越多放得越快(按比例追赶),视觉延迟上界 ≈ CATCH_UP_FRAMES 帧,永不掉队。
 *
 * animate=false(历史装载/回放)直接全文显示不做动画;
 * 目标文本非纯追加(reset/attach 后按 index 复用的行拿到全新内容)时直接跳到全文。
 */
const MIN_CHARS_PER_FRAME = 2; // 放字下限 ~120 字/s(60fps):慢流时保持匀速打字感
const CATCH_UP_FRAMES = 84; // 追赶窗口:积压在 ~84 帧(1.4s)内放完;需大于上游 delta 块间隔才能填平"放完干等"的卡顿

function useTypewriter(target: string, animate: boolean): string {
  const [shown, setShown] = useState(() => (animate ? '' : target));
  const nRef = useRef(animate ? 0 : target.length); // 已放出的字符数
  const targetRef = useRef(target);
  const prevTargetRef = useRef(target);
  const rafRef = useRef<number | null>(null);
  targetRef.current = target;

  useEffect(() => {
    if (!animate) {
      // 历史行:目标即显示,无动画(装载时已初始化,这里兜底 attach 复用行的场景)
      if (nRef.current !== target.length) {
        nRef.current = target.length;
        setShown(target);
      }
      return;
    }
    // 非纯追加 = 行被复用装了别的内容(index 作 key 的代价),直接对齐全文不动画
    if (!target.startsWith(prevTargetRef.current)) {
      nRef.current = target.length;
      setShown(target);
      prevTargetRef.current = target;
      return;
    }
    prevTargetRef.current = target;
    const step = () => {
      rafRef.current = null;
      const full = targetRef.current;
      if (nRef.current >= full.length) return; // 放完了,等下一段 delta 到达重启
      const backlog = full.length - nRef.current;
      const add = Math.max(MIN_CHARS_PER_FRAME, Math.ceil(backlog / CATCH_UP_FRAMES));
      nRef.current = Math.min(full.length, nRef.current + add);
      setShown(full.slice(0, nRef.current));
      if (nRef.current < full.length) rafRef.current = requestAnimationFrame(step);
    };
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target, animate]);

  return shown;
}

/** 流式 assistant 消息的打字机包装:装载时就在流式中的行才做动画(回合结束后继续把
 *  余量放完,不因 streaming 翻 false 而跳变);历史消息直接全文。onGrow 在每次放字后
 *  通知父级跟滚(放字发生在 items 不变的帧里,父级按 items 触发的滚底看不见它)。 */
function TypewriterMd({ text, streaming, onGrow }: { text: string; streaming: boolean; onGrow?: () => void }) {
  const animRef = useRef(streaming);
  const shown = useTypewriter(text, animRef.current);
  useEffect(() => {
    onGrow?.();
  }, [shown, onGrow]);
  // 历史消息(装载时就不在流式中)按视口懒解析:接回/续接一次塞进来上百条,
  // 全部立刻走 markdown 解析就是「点进去等好几秒」的主要开销,看不见的先当纯文本放着
  if (!animRef.current) return <LazyMd>{text}</LazyMd>;
  return <StreamMd text={shown} />;
}

/** 续接时装载的历史条数上限。⌘F 只能搜到已渲染的消息,查找条据此标注作用域。
 *  超出上限的更早事件不丢弃:留在 earlierRef 里供轮次目录列出与按需回填(见 splitHistory)。 */
/* 2026-09-23 从 200 降到 40:接回/续接时一次挂 200 条(每条工具卡/助手消息都要排版)
 * 是「点进去等好几秒」的主要成本之一;更早的轮次本就靠轮次目录按需回填,不会丢。 */
const CHAT_SEED_LIMIT = 40;
/** 接回时实时回放列表只先渲染的尾部条数 */
const CHAT_TAIL = 60;
/** 吸顶轮次头的带高(与 .turnhead 实际高度同值);判「提问是否已被带子盖住」用它 */
const TURN_HEAD_H = 36;
/** 跳转落点在头带下方再留的呼吸位 */
const TURN_JUMP_GAP = 8;
/** 判「算不算当前轮」的阈值:须 ≥ 落点余量,否则刚跳到的那一轮不算数,⌥↑ 会一按跳两轮 */
const TURN_ACTIVE_OFFSET = TURN_HEAD_H + TURN_JUMP_GAP + 4;
/** 输入框高度下限,与 .composer textarea 的 min-height 同值(改一处必须改另一处) */
const TA_MIN_H = 56;
/** 输入框占位文案:textarea 与高亮镜像层共用一份(镜像层要自己画,textarea 的文字是透明的) */
const TA_PLACEHOLDER = '描述要派发的任务…';
/**
 * 璇玑自己拦截的斜杠命令(不发给 CLI,行为就在本文件的 submit 里)。
 * 这份表既是联想面板的「Commands」组,也是命令着色的判定源之一;
 * 新增一条拦截务必同步加在这里,否则联想面板里不出现 —— lib/slash-builtin.test.ts
 * 扫源码里的拦截正则钉住两者一致。
 */
const BUILTIN_CMDS: SlashCmd[] = [
  { name: 'btw', desc: '旁路提问:不打断主对话,答案存进本会话旁路记录', arg: '<问题>', kind: 'builtin' },
  { name: 'clear', desc: '清空上下文另起一轮,工作目录/模型/权限档不变', arg: '', kind: 'builtin' },
  { name: 'effort', desc: '切换思考深度', arg: '<low|medium|high|xhigh|max|auto>', kind: 'builtin' },
  { name: 'model', desc: '切换模型', arg: '<模型名>', kind: 'builtin' },
  { name: 'p', desc: '插入提示词:只看我的提示词库,选中填进输入框(不发送)', arg: '[触发词]', kind: 'builtin' },
  { name: 'rename', desc: '给当前会话改名(存璇玑自有库)', arg: '<新名字>', kind: 'builtin' },
  { name: 'resume', desc: '列出本项目已关闭的会话,选中即续接', arg: '', kind: 'builtin' },
  { name: 'update', desc: '升级 Claude Code CLI 与 Agent SDK(SDK 自动提 PR 并合并,重启后端后生效)', arg: '', kind: 'builtin' },
  { name: 'wd', desc: '切换新会话的工作目录', arg: '[关键词]', kind: 'builtin' },
  { name: 'wrapup', desc: '给当前任务出收口卡', arg: '', kind: 'builtin' },
];
/** 输入框底栏提示:必须跟着「设置 › 派发 › 发送键」走——
 *  提示与实际按键语义不一致,比没有提示更糟。 */
const hintText = (sendKey: SendKey, fenced: boolean) => {
  const keys = sendKey === 'enter' ? 'Enter 发送 · ⇧Enter 换行' : 'Enter 换行 · ⌘Enter 发送';
  // 光标在代码块里时把「在代码块里」这件事说明白,键位语义与外面一致
  return fenced ? `代码块内 · ${keys}` : `${keys} · ↑↓ 历史`;
};

/** 粘贴图片:与后端 types.ts 的 INLINE_IMAGE_* 三个上限保持一致(改一处必须改另一处) */
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const IMG_MAX_BYTES = 5 * 1024 * 1024;
const IMG_MAX_COUNT = 8;

/** 待发送图片:base64 供上行,url(dataURL)供缩略图/灯箱渲染 */
interface PastedImage {
  id: string;
  media_type: string;
  data: string;
  url: string;
  bytes: number;
}

/** Blob → base64(去掉 dataURL 前缀);FileReader 而非 arrayBuffer+btoa,避免大图爆栈 */
function blobToPasted(blob: Blob): Promise<PastedImage> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('图片读取失败'));
    fr.onload = () => {
      const url = String(fr.result);
      resolve({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        media_type: blob.type,
        data: url.slice(url.indexOf(',') + 1),
        url,
        bytes: blob.size,
      });
    };
    fr.readAsDataURL(blob);
  });
}

/** 历史事件切成「先不装载的更早部分」与「立即渲染的尾部」两段。
 *  更早部分不丢弃:轮次目录照样列出它们(编号才连续、才搜得到),被选中时再回填。 */
function splitHistory(events: ReplayEvent[]): { earlier: ReplayEvent[]; seed: ReplayEvent[] } {
  const cut = Math.max(0, events.length - CHAT_SEED_LIMIT);
  return { earlier: events.slice(0, cut), seed: events.slice(cut) };
}

/** 回放事件里的用户输入 → 轮次索引所需的最小字段 */
function userTurnsOf(events: ReplayEvent[]): { text: string; ts?: number }[] {
  return events
    .filter((ev): ev is Extract<ReplayEvent, { kind: 'user' }> => ev.kind === 'user')
    .map((ev) => ({ text: ev.text, ts: parseTs(ev.ts) }));
}

function fmtBytes(n: number): string {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

/** session jsonl 的 ISO 时间串 → ms epoch;老会话可能缺 ts,解析不出就当无时间 */
function parseTs(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : undefined;
}

/** 只读回放事件 → 派发页消息 */
function replayToChat(events: ReplayEvent[]): ChatItem[] {
  return events.map((ev, i): ChatItem => {
    if (ev.kind === 'user') return { t: 'user', text: ev.text, ts: parseTs(ev.ts) };
    if (ev.kind === 'assistant') return { t: 'assistant', text: ev.text, streaming: false, ts: parseTs(ev.ts) };
    if (ev.kind === 'tool')
      return { t: 'tool', id: ev.id ?? `hist-${i}`, name: ev.name, input: ev.input, output: ev.output, isError: ev.isError };
    if (ev.kind === 'compact')
      return { t: 'compact', trigger: ev.trigger, preTokens: ev.preTokens, durationMs: ev.durationMs, summary: ev.summary };
    if (ev.kind === 'pr')
      return {
        t: 'pr',
        url: ev.url,
        platform: ev.platform,
        number: ev.number,
        repo: ev.repo,
        updates: ev.updates,
        ts: parseTs(ev.ts),
        lastTs: parseTs(ev.lastTs),
      };
    return { t: 'note', text: `⚠ 未知事件「${ev.type}」(原始记录见回放页)` };
  });
}

const PERMS = ['default(逐项审批)', 'acceptEdits', 'bypassPermissions(免审批)', 'plan'];
const PERM_VALUE: Record<string, string> = {
  'default(逐项审批)': 'default',
  acceptEdits: 'acceptEdits',
  'bypassPermissions(免审批)': 'bypassPermissions',
  plan: 'plan',
};
/** 权限模式默认免审批(信任本机任务;需要逐项把关时手动切回) */
const DEFAULT_PERM = PERMS[2]!;
/** 模型候选来自 lib/models 的目录(CLI /model 面板那份),不再写死。
 *  默认沿用最近一次用过的(目录到货后再归一化:旧的完整 id 反查到目录行、查不到的当手输值),兜底 CLI 默认 */
const LAST_MODEL_KEY = 'xuanji-last-model';
const initialModel = (): string => localStorage.getItem(LAST_MODEL_KEY) || DEFAULT_MODEL;

/** ⚑ 任务总结的默认触发语(设置里可改,见 lib/prefs 的 wrapupPrompt)。wrapup skill 是语义触发(SDK 无原生 slash),措辞固定才有稳定命中率;
 *  明确要求「先识别边界再确认」是因为一个会话常做完多个任务,边界只能由模型判断后跟人对齐。 */
const WRAPUP_PROMPT =
  '执行 wrapup skill,把本会话刚完成的任务沉淀成一张收口卡;任务边界你先识别再向我确认,不要直接落盘。';

/** 新会话的默认思考深度:记忆最近一次;存量值「(自动)」与坏值都归一成 auto */
const LAST_EFFORT_KEY = 'xuanji-last-effort';
const initialEffort = (): string => {
  const saved = localStorage.getItem(LAST_EFFORT_KEY);
  return isEffortLevel(saved) ? saved : AUTO_EFFORT;
};

/** 会话标识(输入框上方,与用量条同行):名称按所属项目色荧光呈现,id 到手后补显。
 *  id 为 null 表示「已知名称/项目,SDK 会话尚未分配 id」(如刚发出首条消息);name 为 null 表示「未命名占位」。 */
interface SessCtx {
  id: string | null;
  name: string | null;
  project: string;
  cwd: string;
}

export function Dispatch({ active, onOpenSettings }: { active: boolean; onOpenSettings?: (sec: 'delegate') => void }) {
  const d = useDispatch();
  const isMobile = useIsMobile();
  const { data: projectsData } = usePoll(api.projects, 60_000);
  const [cwd, setCwd] = useState<string>('');
  const { prefs, loaded: prefsLoaded } = useAccountPrefs();
  const [sessionCwd, setSessionCwd] = useState<string | null>(null);
  const projects = projectsData?.projects ?? [];
  const quickAskCwd = prefs.quickAskCwd;
  /** 目录优先级链与快速提问态判定收在 resolveCwd 一处(lib/quick-ask.ts),这里只取结果 */
  const {
    options: cwdOptions,
    effectiveCwd,
    isQuickAsk,
  } = useMemo(
    () =>
      resolveCwd({
        cwd,
        prefCwd: prefs.cwd,
        quickAskCwd,
        projectPaths: projects.map((p) => p.path),
      }),
    [cwd, prefs.cwd, quickAskCwd, projects],
  );
  const curProject = projects.find((p) => p.path === effectiveCwd);
  const localPrefs = useLocalPrefs();
  const [modelSel, setModelSel] = useState(initialModel);
  const { models, fromServer: modelsFromServer, refresh: refreshModels, badges: modelBadges, markUsed: markModelUsed } = useModelCatalog();
  /** 目录到货 → 把持久化的旧值(可能是升级前的完整 id)归一成目录行;查不到又不像 id 的回落 CLI 默认 */
  useEffect(() => {
    if (!modelsFromServer) return;
    setModelSel((cur) => normalizeModelValue(models, cur) ?? DEFAULT_MODEL);
  }, [models, modelsFromServer]);
  /** 会话 init 后目录可能刚被后端刷新过(CLI 在后端运行期间升级),再拉一次 */
  useEffect(() => {
    if (d.sessionId) refreshModels();
  }, [d.sessionId]);
  /** ⌘M 面板搜索时才出现的旧版本行 */
  const olderModelOptions = useMemo(() => olderModels(models).map((m) => m.value), [models]);
  /** 会话进行中切模型:`default` 行不能原样发给 setModel,换成它解析到的真实 id */
  const liveModelOf = (v: string) => (v === DEFAULT_MODEL ? (findModel(models, v)?.resolvedModel ?? v) : v);
  const [effortSel, setEffortSel] = useState(initialEffort);
  const [permSel, setPermSel] = useState(DEFAULT_PERM);
  const [bg, setBg] = useState(false);
  /** 账户偏好是异步拉回来的:到货后把「尚未被本次会话改过」的选择器对齐到默认值。
   *  只在没有活动会话时对齐——会话进行中把用户当场选的模型改掉是抢方向盘。 */
  const prefsAppliedRef = useRef(false);
  /** document 级键盘监听按 active 挂载,不应因改键而反复重挂;键位经 ref 读最新值 */
  const keymapRef = useRef(localPrefs.keymap);
  keymapRef.current = localPrefs.keymap;
  /** 底栏提示由命令式代码按光标位置改写,需要一份随时可读的最新发送键语义 */
  const sendKeyRef = useRef(localPrefs.sendKey);
  sendKeyRef.current = localPrefs.sendKey;
  useEffect(() => {
    if (!prefsLoaded || prefsAppliedRef.current) return;
    prefsAppliedRef.current = true;
    if (prefs.model) {
      const v = normalizeModelValue(models, prefs.model);
      if (v) setModelSel(v);
    }
    if (isEffortLevel(prefs.effort)) setEffortSel(prefs.effort);
    const permLabel = PERMS.find((x) => PERM_VALUE[x] === prefs.perm);
    if (permLabel) setPermSel(permLabel);
    setBg(prefs.bg);
  }, [prefsLoaded, prefs]);
  const [resumeInfo, setResumeInfo] = useState<{ sessionId: string; name: string; cwd: string; project: string } | null>(null);

  /** 待续接会话的思考深度:从它自己的历史读回,与新会话默认互不影响 */
  const [resumeEffort, setResumeEffort] = useState<ResumeEffort | null>(null);
  /** 待续接会话的模型:同上 */
  const [resumeModel, setResumeModel] = useState<ResumeModel | null>(null);
  /** 当前这一页的会话用哪个模型(选项值);null = 续接历史还在读 */
  const shownModel = currentModel({
    catalog: models,
    started: d.started,
    live: d.model,
    resumeId: resumeInfo?.sessionId ?? null,
    resume: resumeModel,
    draft: modelSel,
  });
  /** 下拉/面板候选:主列表(旧版本收起)+ 当前值(旧版本或手输 id,不在主列表里也得让它显示出来) */
  const modelOptions = useMemo(() => {
    const vals = primaryModels(models).map((m) => m.value);
    return !shownModel || vals.includes(shownModel) ? vals : [...vals, shownModel];
  }, [models, shownModel]);

  const [handoffBusy, setHandoffBusy] = useState(false);
  const [resumePalette, setResumePalette] = useState(false);
  const [wdPalette, setWdPalette] = useState(false);
  const [wdQuery, setWdQuery] = useState('');
  const [modelPalette, setModelPalette] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [effortPalette, setEffortPalette] = useState(false);
  /** 待发送的粘贴图片(缩略图显示在输入框上方、composer 边框内);发送成功后清空 */
  const [attachments, setAttachments] = useState<PastedImage[]>([]);
  /** 灯箱查看的原图 dataURL,null 为关闭 */
  const [lightbox, setLightbox] = useState<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  // ---- 斜杠命令联想 ----
  /** 当前联想的查询词;null = 面板关闭(文本不以 / 开头,或已敲下第一个空格) */
  const [slashQ, setSlashQ] = useState<string | null>(null);
  const [slashSel, setSlashSel] = useState(0);
  /** `/p xxx` 模式的查询词(只看提示词);null = 不在该模式。与 slashQ 任一非 null 面板才可能开 */
  const [promptQ, setPromptQ] = useState<string | null>(null);
  // 提示词库:60s 轮询 + 管理页变更广播即时刷新;按当前会话目录过滤作用域
  const { data: promptsData } = usePoll(api.prompts, 60_000);
  useEffect(() => onPromptsChanged(() => refreshPoll(api.prompts)), []);
  const promptCwd = sessionCwd ?? effectiveCwd;
  const prompts = useMemo(() => visiblePrompts(promptsData?.prompts ?? [], promptCwd), [promptsData, promptCwd]);
  const pinMax = promptsData?.pinMax ?? 4;
  /** 空输入框那一行 chip:钉选的按次数取前 pinMax 条 */
  const pinnedPrompts = useMemo(() => pinnedChips(prompts, promptCwd, pinMax), [prompts, promptCwd, pinMax]);
  /** 会话尚未报告目录时的兜底(最近一次某个会话报过的那份):挂载时取一次,技能启停后重取 */
  const [fallbackCmds, setFallbackCmds] = useState<SlashCmdInfo[]>([]);
  const [fallbackUses, setFallbackUses] = useState<Record<string, number>>({});
  useEffect(() => {
    const load = () =>
      void api
        .slashCommands()
        .then((r) => {
          setFallbackCmds(r.cmds);
          if (r.uses) setFallbackUses(r.uses);
        })
        .catch(() => {});
    load();
    return onSkillsChanged(load);
  }, []);
  /** 候选全表:璇玑内置在前,CLI 技能在后;同名以内置为准(如 /wrapup 走自家收口提示词) */
  const allCmds = useMemo<SlashCmd[]>(() => {
    const src = d.commands ?? fallbackCmds;
    const uses = d.commands ? d.commandUses : fallbackUses;
    const builtinNames = new Set(BUILTIN_CMDS.map((c) => c.name));
    return [
      // 内置命令的次数要单独贴:这张表是前端写死的,后端只给 SDK 条目贴了 uses,
      // 不贴的话 /model /clear 这些最常用的命令会以 0 次排在所有用过的技能后面
      ...BUILTIN_CMDS.map((c) => ({ ...c, uses: uses[c.name] ?? 0 })),
      ...src.filter((c) => !builtinNames.has(c.name)).map((c) => ({ ...c, kind: 'skill' as const })),
    ];
  }, [d.commands, d.commandUses, fallbackCmds, fallbackUses]);
  /** 面板全部行(含分组标题);可选中的行见 slashItems。合成口径在 lib/prompts.buildSlashRows */
  const slashRows = useMemo<SlashRow[]>(
    () => buildSlashRows({ slashQ, promptQ, cmds: allCmds, prompts }),
    [slashQ, promptQ, allCmds, prompts],
  );
  const slashItems = useMemo(() => selectableRows(slashRows), [slashRows]);
  /** 键盘处理要读最新候选,但它挂在 textarea 的 onKeyDown 里,用 ref 取当帧值 */
  const slashRowsRef = useRef<ReturnType<typeof selectableRows>>([]);
  slashRowsRef.current = slashItems;
  const slashSelRef = useRef(0);
  slashSelRef.current = Math.min(slashSel, Math.max(0, slashItems.length - 1));
  const slashOpen = (slashQ !== null || promptQ !== null) && slashItems.length > 0;
  const slashOpenRef = useRef(false);
  slashOpenRef.current = slashOpen;

  /* ---------- 委派外部 agent:@ 联想、卡片对位、草稿抽屉 ---------- */
  const dg = useDelegateOverview();
  const dgIds = useMemo(() => mentionableIds(dg), [dg]);
  const dgRef = useRef({ dg, ids: dgIds });
  dgRef.current = { dg, ids: dgIds };
  /** 光标前正在打的 `@xxx`(null = 不在打);面板行见 atRows */
  const [atQ, setAtQ] = useState<string | null>(null);
  const [atSel, setAtSel] = useState(0);
  const atDismissedRef = useRef<string | null>(null);
  const atRows = useMemo<{ kind: 'agent' | 'manage' | 'enable'; id: string; label: string; model: string }[]>(() => {
    if (atQ === null || dg.agents.length === 0) return [];
    const hits = dg.agents.filter((a) => a.installed && a.enabled && a.id.startsWith(atQ));
    if (hits.length > 0) {
      return [
        ...hits.map((a) => ({ kind: 'agent' as const, id: a.id, label: a.label, model: a.model || a.defaultModel || '' })),
        { kind: 'manage' as const, id: '', label: '', model: '' },
      ];
    }
    // 装了但没启用:只在名字对得上时提示去启用,别在用户打无关的 @xxx 时冒出来
    const off = dg.agents.some((a) => a.installed && !a.enabled && a.id.startsWith(atQ));
    return dgIds.length === 0 && off ? [{ kind: 'enable' as const, id: '', label: '', model: '' }] : [];
  }, [atQ, dg, dgIds]);
  const atOpen = !slashOpen && atRows.length > 0;
  const atStateRef = useRef({ open: false, rows: atRows, sel: 0 });
  atStateRef.current = { open: atOpen, rows: atRows, sel: Math.min(atSel, Math.max(0, atRows.length - 1)) };
  const [draftTarget, setDraftTarget] = useState<DelegationView | null>(null);
  /** 对话流里第 i 条若是委派工具调用,这里给出对应的委派视图 */
  const delegateAt = useMemo(() => {
    const idx: number[] = [];
    d.items.forEach((it, i) => {
      if (it.t === 'tool' && it.name === DELEGATE_TOOL) idx.push(i);
    });
    const out = new Map<number, DelegationView>();
    if (idx.length === 0) return out;
    matchDelegations(
      idx.map((i) => (d.items[i] as { id: string }).id),
      d.delegations,
    ).forEach((v, k) => out.set(idx[k]!, v));
    return out;
  }, [d.items, d.delegations]);
  const runningDelegation = d.delegations.find((v) => v.state === 'running');
  /** 命令名集合,供镜像层判断「已完整命中某个命令」 */
  const cmdNames = useMemo(() => {
    const set = new Set<string>();
    for (const c of allCmds) {
      set.add(c.name);
      for (const a of c.aliases ?? []) set.add(a); // 补全写进去的可能是别名,着色也要认它
    }
    return set;
  }, [allCmds]);
  const cmdNamesRef = useRef<ReadonlySet<string>>(cmdNames);
  cmdNamesRef.current = cmdNames;
  const allCmdsRef = useRef<SlashCmd[]>(allCmds);
  allCmdsRef.current = allCmds;
  /** submit 定义在后面,补全要在它之前用,经 ref 取 */
  const submitRef = useRef<(() => Promise<void>) | null>(null);
  /** insertPrompt 同样定义在后面(要用到会话目录 / 分支) */
  const insertPromptRef = useRef<((p: Prompt) => Promise<void>) | null>(null);
  /**
   * 用户按 Esc 主动关掉面板时记下当时的文本 —— 光把 slashQ 置空不够,
   * 下一次重绘(哪怕只是移动光标)又会从同一段文本里算出查询词把面板弹回来。
   * 文本一变即自动失效,继续打字仍会重新联想。
   */
  const slashDismissedRef = useRef<string | null>(null);
  const slashListRef = useRef<HTMLDivElement>(null);
  /** 键盘选中的行滚进可视区(列表最多 312px 高,候选可能几十条) */
  useEffect(() => {
    slashListRef.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }, [slashSel, slashQ, promptQ]);
  // 输入框高度跟随内容:下限 56px(= 原两行,短输入与改动前零差异),上限由 CSS max-height
  // 给(12 行或 40vh 取小),触顶后转 textarea 内部滚动并由 .at-max 亮出底部渐隐提示。
  // `.value =` 赋值不触发 input 事件,所以每个程序化写入点(预填/交接/建议词/历史回溯/清空)
  // 都要手动调一次,否则高度停在上一次的值。
  const growTa = () => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto'; // 先归零,否则 scrollHeight 只增不减
    const max = parseFloat(getComputedStyle(ta).maxHeight) || Infinity;
    const target = Math.max(TA_MIN_H, ta.scrollHeight);
    ta.style.height = `${Math.min(target, max)}px`;
    composerRef.current?.classList.toggle('at-max', target > max + 1);
    syncCode();
  };
  // 代码语法高亮:textarea 文字透明,底下 .ta-mirror 重绘同一段文本并给代码区间上底色。
  // 走命令式 DOM 而非 React state:输入框每敲一个键都重渲染整个派发页(含消息区)太贵。
  const mirrorRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLSpanElement>(null);
  /** 只更新底栏提示(光标进出代码块换一份提示,不必重绘整层镜像) */
  const syncHint = () => {
    const ta = taRef.current;
    const hint = hintRef.current;
    if (!ta || !hint) return;
    const fenced = isInFence(ta.value, ta.selectionStart);
    hint.classList.toggle('in-fence', fenced);
    // 点名是纯文本的、输入框里又不做标记,所以由底栏在发出前给一个确认:这条消息会授权谁
    const named = fenced ? [] : findMentions(ta.value, dgRef.current.ids);
    hint.classList.toggle('xj-dg-hint', named.length > 0);
    if (named.length > 0) {
      const at = document.createElement('span');
      at.className = 'xj-dg-at';
      at.textContent = named.map((n) => `@${n}`).join(' ');
      const labels = named.map((n) => dgRef.current.dg.agents.find((a) => a.id === n)?.label ?? n).join('、');
      hint.replaceChildren(at, ` 这一轮 Claude 可以把活交给 ${labels}(只读,最多 ${getAccount().delegate.maxCalls} 次)`);
      return;
    }
    hint.textContent = hintText(sendKeyRef.current, fenced);
  };
  // 挂载即画一次镜像:此时输入框通常是空的,画的是占位文案(textarea 自己的 placeholder 被透明文字色吃掉)
  useEffect(() => {
    syncCode();
  }, []); // 只在挂载时跑一次:后续重绘一律由 growTa() 驱动
  /** 落地一次编辑(包裹/插入围栏):写值、复位选区、重绘高亮。.value= 不触发 input 事件,故手动 growTa */
  const applyEdit = (r: { value: string; selStart: number; selEnd: number }) => {
    const ta = taRef.current;
    if (!ta) return;
    ta.value = r.value;
    ta.setSelectionRange(r.selStart, r.selEnd);
    historyIdxRef.current = null; // 手动编辑 → 退出历史浏览态,与 onInput 同一口径
    growTa();
  };
  /** 重绘高亮镜像层。由 growTa() 统一调用 —— 所有会改动输入框内容的路径都已经过 growTa。 */
  const syncCode = () => {
    const ta = taRef.current;
    const mirror = mirrorRef.current;
    if (!ta || !mirror) return;
    mirror.textContent = '';
    if (!ta.value) {
      const ph = document.createElement('span');
      ph.className = 'ph';
      ph.textContent = TA_PLACEHOLDER;
      mirror.append(ph);
    } else {
      const frag = document.createDocumentFragment();
      // 开头完整命中某个已知命令时,命令词单独上色(CLI 同款)。只变色不加粗——
      // 镜像层字宽必须与 textarea 逐字相同,粗体会让 caret 压在末字上(2026-09-16 原型实测)。
      const hit = splitCommand(ta.value, cmdNamesRef.current);
      const rest = hit ? hit.rest : ta.value;
      if (hit) {
        const el = document.createElement('span');
        el.className = 'tk-cmd';
        el.textContent = hit.cmd;
        frag.append(el);
      }
      parse(rest).forEach((b, i) => {
        if (i) frag.append('\n'); // 块间换行:与原文行结构一一对应
        const nodes = b.segs.map((seg) => {
          if (!seg.cls) return document.createTextNode(seg.text);
          const el = document.createElement('span');
          el.className = seg.cls;
          el.textContent = seg.text;
          return el;
        });
        if (b.type === 'fence' && !b.closed) {
          const box = document.createElement('span');
          box.className = 'tk-open';
          box.append(...nodes);
          frag.append(box);
        } else {
          frag.append(...nodes);
        }
      });
      frag.append('\u200b'); // 尾随换行在镜像里不占行,补个零宽字符顶住,否则最后一行差一行高
      mirror.append(frag);
    }
    mirror.scrollTop = ta.scrollTop;
    syncHint();
    // 联想查询词随内容同步。growTa() 是所有改动输入框内容的路径的统一入口,故挂在这里
    // 就覆盖了打字/粘贴/程序化写入(预填、历史回溯、补全)全部来源。
    // Esc 的抑制在文本**再次变化**时失效,而不是只比对相等 —— 否则删一个字再打回来
    // 文本又与记下的那份相同,面板会二度被抑制(2026-09-16 浏览器实测踩到)。
    if (slashDismissedRef.current !== null && slashDismissedRef.current !== ta.value) {
      slashDismissedRef.current = null;
    }
    const dismissed = slashDismissedRef.current !== null;
    const q = dismissed ? null : slashQuery(ta.value);
    const pq = dismissed ? null : promptQuery(ta.value);
    setSlashQ((prev) => {
      if (prev !== q) setSlashSel(0); // 查询词一变就把选中复位到第一项
      return q;
    });
    setPromptQ((prev) => {
      if (prev !== pq) setSlashSel(0);
      return pq;
    });
    // @ 联想:斜杠面板优先;Esc 关掉后同样等文本再变才重新出现
    if (atDismissedRef.current !== null && atDismissedRef.current !== ta.value) atDismissedRef.current = null;
    const aq = atDismissedRef.current !== null || q !== null || pq !== null ? null : atQuery(ta.value, ta.selectionStart);
    setAtQ((prev) => {
      if (prev !== aq) setAtSel(0);
      return aq;
    });
  };
  /** 选中 @ 面板的一行:agent → 把正在打的 `@xx` 补全成 `@名字 `;其余两行通往设置 */
  const pickAt = () => {
    const ta = taRef.current;
    const { rows, sel } = atStateRef.current;
    const row = rows[sel];
    if (!ta || !row) return;
    if (row.kind !== 'agent') {
      atDismissedRef.current = ta.value;
      setAtQ(null);
      onOpenSettings?.('delegate');
      return;
    }
    const pos = ta.selectionStart;
    const upto = ta.value.slice(0, pos).replace(/@([A-Za-z]*)$/, `@${row.id} `);
    ta.value = upto + ta.value.slice(pos);
    ta.selectionStart = ta.selectionEnd = upto.length;
    growTa();
    ta.focus();
  };
  /**
   * 选中候选 → 写进输入框。短名唯一就补短名(`/watch` 而非 `/watch:watch`,与终端手感一致,
   * 实测 CLI 认);带参数的命令补完停下等用户填参数,无参数的可直接发送。
   */
  const pickSlash = (send: boolean) => {
    const ta = taRef.current;
    const row = slashRowsRef.current[slashSelRef.current];
    if (!ta || !row) return;
    // 提示词行:填进输入框、光标停在 {{cursor}},不发送 —— Tab 与 ⏎ 同义
    if (row.kind === 'prompt') {
      void insertPromptRef.current?.(row.prompt);
      return;
    }
    ta.value = `/${completionName(row.cmd)} `;
    growTa();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    // `/p ` 带参数提示,补完停下 —— 面板随 growTa→syncCode 切成只看提示词
    if (send && !row.cmd.arg) void submitRef.current?.();
  };

  // 输入框历史回溯:取材于当前会话自己的 d.items(t:'user'),天然按会话隔离——
  // 新会话/续接切会话时 d.items 会被清空或替换(reset/attach/seedHistory),不会跨会话残留。
  // historyIdxRef === null 表示「未在浏览,停在当前草稿」;否则是 hist 数组下标(0=最早)。
  const historyIdxRef = useRef<number | null>(null);
  const historyDraftRef = useRef<string>('');
  const chatRef = useRef<HTMLDivElement>(null);
  /**
   * 列表头部暂不渲染的条数。接回一个跑了很久的会话,后端内存回放能一口气给几百条
   * (实测 455 条),全渲染就是几秒的排版;只挂尾部 CHAT_TAIL 条,顶部按钮按需展开。
   * 在渲染期直接派生(不用 effect):回放合批与 attachGen 在同一次渲染里到达,首帧就只有尾部。
   * 下标口径不变(map 时跳过 i < headHidden),轮次序号/日期分隔/key 都不用改。
   * 历史前插(seedOffset)也算进头部:live 尾部的起点随之后移。
   */
  /** 折叠锚点:接回回放那一刻「第一条要显示的行」的稳定 key(chatKey 口径)。null = 不折叠。
   *  用稳定 key 而不是条数:之后无论前插历史还是追加新消息,锚点指的都是同一行,
   *  隐藏数不会被重复计算,也不可能超过总数。 */
  const [tailAnchor, setTailAnchor] = useState<number | null>(null);
  const expandAll = useCallback(() => setTailAnchor(null), []);
  useEffect(() => {
    if (d.attachGen === 0) return;
    setTailAnchor(d.attachLen > CHAT_TAIL ? d.attachLen - CHAT_TAIL : null); // 回放时 seedOffset 必为 0
  }, [d.attachGen]);
  useEffect(() => {
    if (d.items.length === 0) setTailAnchor(null); // 换会话/重置
  }, [d.items.length]);
  useEffect(() => {
    if (d.attachGen > 0) noteContentShown('attach');
  }, [d.attachGen]);
  const headHidden = tailAnchor === null ? 0 : Math.min(d.items.length, Math.max(0, tailAnchor + d.seedOffset));
  // 会话内查找(⌘F):只搜聊天区里已渲染的消息(历史 seed 上限见 splitHistory)
  const find = useFindInPage(chatRef);
  // 轮次导航(⌘⇧O 目录 / ⌥↑↓ 逐轮跳):earlierRef 存尚未渲染的更早事件,
  // pendingEarlier 是它们当中的用户输入(目录要列出来,故须进 state 参与渲染)。
  const earlierRef = useRef<ReplayEvent[]>([]);
  const [pendingEarlier, setPendingEarlier] = useState<{ text: string; ts?: number }[]>([]);
  const [outline, setOutline] = useState(false);
  // 旁路提问面板开合(记录本身在 d.btw 里,关面板不丢);btwMode = 输入框以 /btw 开头(发送键语义转「问旁路」)
  const [btwOpen, setBtwOpen] = useState(false);
  const [btwMode, setBtwMode] = useState(false);
  const [curTurn, setCurTurn] = useState<{ ord: number; gone: boolean } | null>(null);
  const [flashOrd, setFlashOrd] = useState<number | null>(null);
  const [pendingJump, setPendingJump] = useState<number | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /** 换会话:轮次索引连同待回填的更早事件一起清空,不跨会话残留 */
  const resetTurnNav = () => {
    earlierRef.current = [];
    setPendingEarlier([]);
    setOutline(false);
    setCurTurn(null);
    setFlashOrd(null);
    setPendingJump(null);
  };
  const pinnedRef = useRef(true); // 用户是否钉在消息区底部(详见下方自动滚底效应)
  const lastChatTopRef = useRef(0); // 上次观察到的消息区 scrollTop,用于判定滚动方向
  const lastChatHeightRef = useRef(0); // 上次观察到的 scrollHeight,用于区分「内容变矮」与「用户上翻」
  const scrollRafRef = useRef<number | null>(null); // rAF 合批 scrollTo,避免每帧重排
  const repin = () => {
    pinnedRef.current = true;
    lastChatTopRef.current = 0;
    lastChatHeightRef.current = 0;
  };
  /** 本次派发由哪条待办发起(待办页「开工」跳来):拿到 sessionId 后回填,横幅可解除关联 */
  const [fromTodo, setFromTodo] = useState<{ id: number; title: string } | null>(null);
  const [fromBoard, setFromBoard] = useState(false);
  const [sessCtx, setSessCtx] = useState<SessCtx | null>(null);
  /**
   * 验收面板认的是「这一页在看哪个会话」,不是「哪个派发会话活着」。
   * 三条入口的会话标识落点不同:全新派发只有 d.sessionId(发出第一条消息才有值)、
   * 续接与接回则在 setSessCtx 时就有 id。只认 d.sessionId 会让「点进待验收会话只看不发」
   * 这条最主要的验收路径拿不到面板——与 markSeen 漏标是同一族缺陷(见 applyResume 上方注释),
   * 故在唯一一处派生,新增入口只要走 sessCtx 就自动覆盖。
   */
  const panelSessionId = d.sessionId ?? sessCtx?.id ?? null;
  /** 会话还没有 id 时 /rename 起的名字:先记在这里,SDK 分配 id 后由下方 effect 落库。
   *  离开会话即作废(leaveSession),不会带进下一个会话 */
  const [pendingName, setPendingName] = useState<string | null>(null);
  // 清单存在才渲染;没有清单 = 退化为现状体验,面板不出现
  const rb = useRunbook(panelSessionId);

  // 全局终端「跟随会话」:派发页可见时上报当前会话的工作目录,离开派发页时报 null
  const termCwd = active ? (sessionCwd ?? effectiveCwd ?? null) : null;
  useEffect(() => reportDispatchCwd(termCwd), [termCwd]);

  /** 装载续接目标:清当前状态 → 记 resume 信息 → 预载历史对话(看板意图与 /resume 弹窗共用) */
  const applyResume = (info: { sessionId: string; name: string; cwd: string; project: string }) => {
    if (d.started || d.items.length > 0) d.reset();
    // 进入续接页装载历史 = 已浏览产出:立即标已读。
    // 派发页原有的 markSeen 效应依赖 d.sessionId(发出第一条消息才有值),
    // 「Space 进入只看不发」的路径会漏标,「待验收」切回看板不熄灭。
    markSeen(info.sessionId);
    repin();
    leaveSession(); // 换会话:↑/↓ 回溯范围与轮次索引重新从这个(待续接)会话算起
    d.noteSessionId(info.sessionId); // 旁路记录按会话挂载,不等第一条消息触发的 init
    setResumeInfo(info);
    setResumeEffort({ sessionId: info.sessionId, level: null, picked: false });
    setResumeModel({ sessionId: info.sessionId, from: 'loading' });
    setSessCtx({ id: info.sessionId, name: info.name || null, project: info.project, cwd: info.cwd });
    setCwd(info.cwd);
    d.pushNote(`↻ 将续接会话 ${info.sessionId.slice(0, 8)}(${info.name}),发送第一条消息后恢复上下文。`);
    // 装载历史对话(原型既有设计,M1 移植时丢失):失败静默(未开始的会话没有转录)。
    // 只渲染尾部 CHAT_SEED_LIMIT 条,更早的留给轮次目录按需回填(轮次索引已由 leaveSession 归零)。
    void api
      .replay(info.sessionId)
      .then((r) => {
        setResumeEffort((prev) => mergeResumeEffort(prev, info.sessionId, r.effort));
        setResumeModel((prev) => mergeResumeModel(prev, info.sessionId, r.model));
        const { earlier, seed } = splitHistory(r.events);
        earlierRef.current = earlier;
        setPendingEarlier(userTurnsOf(earlier));
        d.seedHistory(replayToChat(seed));
        noteContentShown('resume');
      })
      // 转录读不到:模型退回新会话默认,不停在「读取中」
      .catch(() => setResumeModel((prev) => mergeResumeModel(prev, info.sessionId, undefined)));
  };

  /** /resume 弹窗选中:所有权预检 → 取消隐藏(卡片回看板) → 装载续接 */
  const pickClosed = async (s: ClosedSession) => {
    setResumePalette(false);
    try {
      const check = await api.canResume(s.sessionId);
      if (!check.ok) return toast(check.reason ?? '该会话当前不可续接');
      await api.unhideSession(s.sessionId);
      applyResume(s);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      taRef.current?.focus();
    }
  };

  /** 切换模型落点(/model 文本快路径与弹窗共用):已开始 → 只对当前会话 SDK setModel(不改新会话默认);
   *  未开始 → 设定新会话默认并记忆 */
  const applyModel = (resolved: string) => {
    markModelUsed(resolved); // 挂着 new 的模型被选用一次即转 latest
    if (d.started) {
      d.changeModel(liveModelOf(resolved)); // 仅当前会话
    } else if (resumeInfo) {
      if (resolved === shownModel) return;
      setResumeModel({ sessionId: resumeInfo.sessionId, from: 'picked', model: resolved });
      d.pushNote(`⇄ 模型已设为 ${modelLabel(models, resolved)}(${modelDetail(models, resolved)}),续接后生效。`);
    } else {
      setModelSel(resolved);
      localStorage.setItem(LAST_MODEL_KEY, resolved);
      d.pushNote(`⇄ 模型已设为 ${modelLabel(models, resolved)}(${modelDetail(models, resolved)}),本会话生效。`);
    }
  };

  /** 当前这一页的会话用哪一档(null = 未知);新会话可能是 auto */
  const shownEffort = currentEffort({
    started: d.started,
    live: d.effort,
    resumeId: resumeInfo?.sessionId ?? null,
    resume: resumeEffort,
    draft: effortSel,
  });
  const isNewSession = !d.started && !resumeInfo;
  const effortOptions = isNewSession ? [AUTO_EFFORT, ...EFFORT_LEVELS] : EFFORT_LEVELS;
  /** 下发给 SDK 的具体档位;未知时不下发,由后端按转录沿用 */
  const resolvedEffort = (shownEffort === AUTO_EFFORT ? prefs.autoEffort : shownEffort) ?? undefined;

  /** 设定思考深度(/effort、⌘E 弹窗与下拉共用)。与模型同规则:已开始 / 待续接 → 只改这一个会话;
   *  新会话 → 设为新会话默认并记忆 */
  const applyEffort = (v: string) => {
    if (!isNewSession) {
      const level = v === AUTO_EFFORT ? prefs.autoEffort : v;
      if (level === shownEffort) return;
      if (d.started) return d.changeEffort(level); // 提示由后端确认生效后的 effort-changed 带出
      setResumeEffort({ sessionId: resumeInfo!.sessionId, level, picked: true });
      d.pushNote(`◈ 思考深度已设为 ${level},续接后生效。`);
      return;
    }
    setEffortSel(v);
    localStorage.setItem(LAST_EFFORT_KEY, v);
    d.pushNote(`◈ 思考深度已设为 ${v === AUTO_EFFORT ? `自动(${prefs.autoEffort})` : v},本会话生效。`);
  };

  // 进入视图:接收跳转意图(看板续接/attach 接回/交接)并聚焦输入框;离开即清除来路,返回按钮随之隐藏。
  // 无意图进入(侧栏/数字键)= 全新派发:上一会话留在后端继续存活,可从会话页随时接回。
  const prevActiveRef = useRef(false);
  useEffect(() => {
    const entered = active && !prevActiveRef.current;
    prevActiveRef.current = active;
    if (!active) {
      setFromBoard(false);
      return;
    }
    const intent = takeDispatchIntent();
    // 清空条件必须含 items:只"看过"某会话(装载了历史但没发消息)时 started 为 false,残留照样要清
    if (!intent && entered && (d.started || d.items.length > 0)) {
      const wasLive = d.status.state === 'working' || d.status.state === 'awaiting-permission';
      d.reset();
      repin();
      leaveSession();
      if (wasLive) toast('上一个会话仍在后台运行,可在「会话」页接回');
    }
    if (intent?.attach) {
      // 接回 = 已浏览产出,立即标已读(同 applyResume)。派发页兜底的 markSeen 只在回合进行中生效,
      // 接回一个已收尾的「验收中」会话不会触发,不在此标则角标切回看板依旧亮着。
      markSeen(intent.attach.sessionId);
      // 换会话先清当前状态,避免输入串进旧会话
      if (d.started) d.reset();
      leaveSession();
      setSessionCwd(intent.attach.cwd);
      setCwd(intent.attach.cwd);
      setFromBoard(true);
      // id/name/project 看板已随手带过来(见 DispatchIntent.attach 注释)。id 不等 init 回放:
      // 长会话的回放缓冲可能已把 init 挤掉,等它的话 /rename 会误当成「还没有 id」一直暂存
      setSessCtx({ id: intent.attach.sessionId, name: intent.attach.name || null, project: intent.attach.project, cwd: intent.attach.cwd });
      repin();
      d.noteSessionId(intent.attach.sessionId); // 同 applyResume:回放缓冲若已挤掉 init,也还能拉到旁路记录
      void d.attach(intent.attach.dispatchId);
    } else if (intent?.resume) {
      setFromBoard(true);
      applyResume(intent.resume);
    } else if (intent && (d.started || d.items.length > 0)) {
      // 待办「开工」等全新派发意图:残留的旧会话必须清干净,否则发送会串进旧会话,
      // 且旧会话已有的 sessionId 会立刻把这条待办错绑到不相干的会话上
      d.reset();
      repin();
      leaveSession();
    }
    // 「来自待办」横幅只属于带 todoId 的这一次进入:换任何别的方式进来都清掉,
    // 否则横幅跨会话残留,后续无关派发拿到 sessionId 还会把那条待办错绑过去
    if (entered && intent?.todoId === undefined) setFromTodo(null);
    // 待办「开工」:全新派发,带着待办的项目目录与内容进来(内容只预填,发不发由人决定)
    if (intent?.cwd) setCwd(intent.cwd);
    if (intent?.todoId !== undefined) setFromTodo({ id: intent.todoId, title: intent.prefill ?? '' });
    if (intent?.prefill && taRef.current) { taRef.current.value = intent.prefill; growTa(); }
    if (intent?.prompt) void insertPromptRef.current?.(intent.prompt); // 提示词页「在派发页插入」
    // 只在真正进入视图/带意图跳转时聚焦:useDispatch 每次渲染返回新对象,本效应实际随每次
    // 重渲染执行;无条件聚焦会在 WS 推送/轮询触发的重渲染中反复把焦点抢回派发框,
    // 顶掉 /wd 等弹窗内输入框的焦点(2026-07-16 真机确认)
    if (entered || intent) setTimeout(() => taRef.current?.focus(), 0);
  }, [active, d]);

  // ---- 轮次导航 ----------------------------------------------------------
  // 一轮 = 一条用户输入及其之后的产出。吸顶轮次头与 ⌘⇧O 目录共用这份索引,
  // 编号/排序/摘要口径全收在 lib/turns,两处显示的「第 7 轮」必须是同一轮。
  const loadedTurns = useMemo(
    () =>
      d.items
        .filter((i): i is Extract<ChatItem, { t: 'user' }> => i.t === 'user')
        .map((i) => ({ text: i.text, ts: i.ts })),
    [d.items],
  );
  const turns = useMemo(() => buildTurns(pendingEarlier, loadedTurns), [pendingEarlier, loadedTurns]);
  // 每条用户消息挂的全局轮次序号(含未装载的更早轮次),供 data-turn 定位与高亮
  const turnOrds = useMemo(() => {
    // 起点是「未装载的真轮次」数量,与 buildTurns 的过滤口径必须同源,否则序号对不上
    let n = pendingEarlier.filter((x) => isRealTurn(x.text)).length;
    return d.items.map((i) => (i.t === 'user' && isRealTurn(i.text) ? n++ : null));
  }, [d.items, pendingEarlier]);

  /** 按滚动位置刷新「当前轮」。offsetTop 以 .chat 为参照系(它是 position:relative 的滚动容器)。 */
  const measureTurn = useCallback(() => {
    const el = chatRef.current;
    if (!el) return setCurTurn(null);
    const boxes = [...el.querySelectorAll<HTMLElement>('[data-turn]')].map((n) => ({
      ord: Number(n.dataset.turn),
      top: n.offsetTop,
      bottom: n.offsetTop + n.offsetHeight,
    }));
    const next = currentTurn(boxes, el.scrollTop, TURN_ACTIVE_OFFSET, TURN_HEAD_H);
    // 同值不 setState:滚动每帧都会调到这里,不比一下会把整条消息列表重渲染成滚动卡顿
    setCurTurn((prev) =>
      prev?.ord === next?.ord && prev?.gone === next?.gone ? prev : next,
    );
  }, []);

  /** 回填尚未渲染的更早历史(轮次目录选中未加载轮次时触发);一次补齐,事件本就已在客户端 */
  const backfillEarlier = () => {
    const ev = earlierRef.current;
    if (!ev.length) return;
    earlierRef.current = [];
    setPendingEarlier([]);
    expandAll(); // 要跳进更早的轮次,折叠的那段也得露出来,否则跳转目标仍在隐藏区
    d.seedHistory(replayToChat(ev));
  };

  const scrollToTurn = useCallback((ord: number) => {
    const box = chatRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-turn="${ord}"]`);
    if (box && !el) {
      // 目标在折叠区:展开,交给下方「补跳」layout effect 在节点进 DOM 后再滚
      expandAll();
      setPendingJump(ord);
      return;
    }
    if (!box || !el) return;
    // 跳走 = 用户主动离开底部;不解钉的话流式输出会立刻把视口拽回去
    pinnedRef.current = false;
    box.scrollTo({
      top: Math.max(0, el.offsetTop - TURN_HEAD_H - TURN_JUMP_GAP),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    // 落点必须被看见:目标气泡描一圈玉环再淡出,否则滚完还要在满屏文字里找自己要的那条
    setFlashOrd(ord);
    clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlashOrd(null), 1400);
  }, [expandAll]);

  const jumpToTurn = (ord: number) => {
    setOutline(false);
    const t = turns.find((x) => x.ord === ord);
    if (!t) return;
    if (t.loaded) return scrollToTurn(ord);
    backfillEarlier(); // 未装载:先回填,节点出现后由下方 layout effect 接着跳
    setPendingJump(ord);
  };

  const stepToTurn = (dir: -1 | 1) => {
    const next = stepTurn(curTurn?.ord ?? null, dir, turns.length);
    if (next !== null) jumpToTurn(next);
  };

  // 回填后的补跳:等目标节点真的进 DOM 再滚,并在同一帧内完成,避免中间态闪一下
  useLayoutEffect(() => {
    if (pendingJump === null) return;
    if (!chatRef.current?.querySelector(`[data-turn="${pendingJump}"]`)) return;
    scrollToTurn(pendingJump);
    setPendingJump(null);
  }, [d.items, pendingJump, scrollToTurn, tailAnchor]);

  // 消息增删(新回合、回填、切会话)后重新量一次:此时滚动事件不会触发,但当前轮可能已变
  useEffect(measureTurn, [d.items, measureTurn]);
  useEffect(() => {
    window.addEventListener('resize', measureTurn);
    return () => window.removeEventListener('resize', measureTurn);
  }, [measureTurn]);
  useEffect(() => () => clearTimeout(flashTimerRef.current), []);

  // ⌘⇧O 开轮次目录 / ⌥↑ ⌥↓ 逐轮跳。用 ⌥ 而非裸方向键:输入框里的 ↑↓ 已经是历史回溯,
  // 同一个键在同一个页面不能有两种含义。弹窗打开时让位给弹窗自己的 capture 监听。
  const turnKeyRef = useRef({ turns, stepToTurn, outline });
  turnKeyRef.current = { turns, stepToTurn, outline };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const { turns, stepToTurn, outline } = turnKeyRef.current;
      if (outline || document.querySelector('.confirm-mask')) return;
      const km = keymapRef.current;
      if (matchKey(e, km['dispatch.turnOutline'])) {
        e.preventDefault();
        if (!turns.length) return toast('这个会话还没有可跳转的轮次');
        taRef.current?.blur(); // 与 /wd、/model 一致:弹窗期间不让输入框吃字符,也免双焦点环
        measureTurn();
        setOutline(true);
      } else if (matchKey(e, km['dispatch.prevTurn']) || matchKey(e, km['dispatch.nextTurn'])) {
        if (!turns.length) return;
        e.preventDefault();
        stepToTurn(matchKey(e, km['dispatch.prevTurn']) ? -1 : 1);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, measureTurn]);

  // 消息区自动滚底 —— 仅当用户钉在底部时跟随。
  // 修复:流式输出期间向上翻历史,每条新增量都把视口拽回底部,历史根本没法看。
  // 解钉/回钉用「滚动方向」判定而非只看距底距离:程序滚底后 scroll 事件异步派发,
  // 快速流式下事件到达时内容又长高了,按距离判会把程序滚底误判成"离开了底部"而自我解钉。
  // scrollTop 变小 = 用户向上翻(程序滚底只会变大,天然免疫)→ 解钉;滚回距底 <48px → 回钉,自愈无需按钮。
  // 会话切换类动作(发送/续接/接回/新会话/交接)一律重新钉住:那是用户主动回到「看最新」。
  // 内容变矮(思考卡结束后自动收起)会让浏览器把 scrollTop 夹回新的最大值,派发一个
  // scrollTop 变小的 scroll 事件 —— 那不是用户上翻,按方向判会误解钉,此后打字机继续输出
  // 却不再跟滚(用户看到画面卡住,手动往下划才见后文)。故 scrollHeight 变小的那次事件不解钉。
  const onChatScroll = () => {
    const el = chatRef.current;
    if (!el) return;
    const prev = lastChatTopRef.current;
    const prevHeight = lastChatHeightRef.current;
    lastChatTopRef.current = el.scrollTop;
    lastChatHeightRef.current = el.scrollHeight;
    const shrank = el.scrollHeight < prevHeight;
    if (!shrank && el.scrollTop < prev - 1) pinnedRef.current = false;
    else if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) pinnedRef.current = true;
    measureTurn();
  };
  // 跨天分隔线:与消息列表等长,daySeps[i] 非空表示第 i 条消息之前要插一条日期。
  // 工具卡/审批等无时间的条目不参与判定,故游标记的是「上一条有时间的消息」而非前一项。
  const daySeps = useMemo(() => {
    let prev: number | undefined;
    return d.items.map((it) => {
      const ts = it.t === 'user' || it.t === 'assistant' ? it.ts : undefined;
      if (ts == null) return null;
      const sep = daySeparator(prev, ts);
      prev = ts;
      return sep;
    });
  }, [d.items]);
  const followScroll = useCallback(() => {
    if (pinnedRef.current && scrollRafRef.current === null) {
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
      });
    }
  }, []);
  // items 变化(新消息/工具卡)与打字机放字(TypewriterMd onGrow)都要跟滚:
  // 打字机放字发生在 items 不变的帧里,只靠 items 触发会在回合尾部停止跟滚。
  useEffect(followScroll, [d.items, followScroll]);

  // 正在看着这个会话跑 = 已验收到当下:之后若有新产出会重新点亮「待验收」。
  // 只在回合进行中(working/awaiting-permission)标已读,回合收尾那一拍不标——
  // 收尾时 lastOutputAt 刚落在 result 上,继续标会把最后一笔产出也盖掉,卡片首次进
  // 「验收中」就没有角标(2026-08-11 反馈:是否盯着派发页跑完决定角标亮不亮)。
  // 收尾产出的已读交回显式动作:看板开回放 / 续接装载(applyResume)。
  useEffect(() => {
    if (!active || !d.sessionId) return;
    if (d.status.state !== 'working' && d.status.state !== 'awaiting-permission') return;
    markSeen(d.sessionId);
  }, [active, d.sessionId, d.status.state, d.costUsd]);

  // SDK 分配 sessionId(init 事件)后补上会话标识里悬空的 id——新会话首次发送、attach 重放 init 均走这里
  useEffect(() => {
    if (!d.sessionId) return;
    setSessCtx((prev) => (prev && prev.id === null ? { ...prev, id: d.sessionId } : prev));
  }, [d.sessionId]);

  // 暂存的名字在拿到 id 后落库。start 时已随 name 带给后端,但那只是派发登记名,
  // 进程退出后会被 CLI 的自动名盖过;写成改名覆盖才与「有 id 时 /rename」等价。
  useEffect(() => {
    const sid = d.sessionId;
    if (!sid || !pendingName) return;
    setPendingName(null);
    void api
      .renameSession(sid, pendingName)
      .then(() => refreshPoll(api.sessions))
      .catch((e) => toast(`会话名「${pendingName}」保存失败:${e instanceof Error ? e.message : String(e)}`));
  }, [d.sessionId, pendingName]);

  // 接回存活会话时垫入更早的历史对话:attach 回放的内存事件只覆盖后端本进程生命周期,
  // 后端重启后续接过的会话再接回,重启前的上下文只存在于会话 jsonl 里(看板点击与刷新静默接回同走这里)。
  // 去重按时间戳切:before(= dispatch 创建时刻)之后的消息已在内存事件流里,只垫之前的;
  // 全新派发的会话没有更早历史(全部事件都晚于 before),过滤后为空,自动无操作。
  useEffect(() => {
    if (!d.attachedHistory) return;
    const { sessionId, before } = d.attachedHistory;
    void api
      .replay(sessionId)
      .then((r) => {
        const cut = r.events.findIndex((ev) => {
          const ts = parseTs((ev as { ts?: string }).ts);
          return ts !== undefined && ts >= before;
        });
        const past = cut === -1 ? r.events : r.events.slice(0, cut);
        if (!past.length) return;
        const { earlier, seed } = splitHistory(past);
        earlierRef.current = earlier;
        setPendingEarlier(userTurnsOf(earlier));
        d.seedHistory(replayToChat(seed));
      })
      .catch(() => {}); // 会话记录被清理时垫不了历史,保持现状即可
  }, [d.attachedHistory]);

  // 待办发起的会话:SDK 分配 sessionId(= 真的发出去了)后把这条待办转「进行中」并挂上锚点。
  // 只在拿到 sessionId 时回填,所以「开工后又没发」不会污染待办状态;完成与否仍由人手动勾。
  useEffect(() => {
    if (!fromTodo || !d.sessionId) return;
    const todoId = fromTodo.id;
    setFromTodo(null);
    void api.updateTodo(todoId, { status: 'doing', sessionId: d.sessionId }).catch(() => {});
  }, [fromTodo, d.sessionId]);

  // 兜底:刷新页面后 useDispatch 内部静默 attach 回存活会话(不经过看板意图),
  // 本组件没有 name/project 可用,按 sessionId 查一次会话看板补全。
  useEffect(() => {
    if (!d.sessionId || sessCtx) return;
    let cancelled = false;
    void api
      .sessions()
      .then((board) => {
        if (cancelled) return;
        const match = Object.values(board.columns).flat().find((s) => s.sessionId === d.sessionId);
        if (match) setSessCtx({ id: match.sessionId, name: match.name || null, project: match.project, cwd: match.cwd });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [d.sessionId, sessCtx]);

  // 看板 ↔ 派发往返闭环(原型获批设计):从看板进入的会话 ← / Esc 返回看板。
  // ←:焦点在 composer 且输入为空时同样生效(有内容时保持移光标本职);
  // Esc:下拉打开时让位给 DropUp 关闭,焦点在输入控件时让位给 blur,兜底才返回。
  useEffect(() => {
    if (!active || !fromBoard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') {
        const ta = taRef.current;
        if (isTypingTarget(e.target) && !(ta && e.target === ta && !ta.value)) return;
        if (e.isComposing) return;
        e.preventDefault();
        location.hash = 'sessions';
      } else if (e.key === 'Escape') {
        // 草稿抽屉开着时,这一下 Esc 只归抽屉(它自己监听并关闭),不能连带退回看板。
        // 两个监听都挂在 document 上,此刻 React 还没提交抽屉的关闭,DOM 上仍是 .show
        if (document.querySelector('.dd.open, .drawer.show') || isTypingTarget(e.target)) return;
        location.hash = 'sessions';
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, fromBoard]);

  // 灯箱 Esc 关闭:捕获阶段拦截,免得同一下 Esc 又被 composer/看板返回逻辑吃掉
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setLightbox(null);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [lightbox]);

  // ⌘M 切换模型 / ⌘E 切换思考深度 / ⌘D 切换工作目录:仅派发页生效,等同于在输入框敲 /model、/effort、/wd 回车
  // (见 submit() 同名分支),直接执行而不必真的经过文本解析。拦截浏览器默认行为(⌘M 最小化窗口、⌘D 加书签)。
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const km = keymapRef.current;
      if (matchKey(e, km['dispatch.model'])) {
        e.preventDefault();
        taRef.current?.blur();
        setModelQuery('');
        setModelPalette(true);
      } else if (matchKey(e, km['dispatch.effort'])) {
        // 弹窗开着时由它自己的 capture 监听接管同一个键(再按一次 = 关闭),走不到这里
        e.preventDefault();
        taRef.current?.blur();
        setEffortPalette(true);
      } else if (matchKey(e, km['dispatch.workdir'])) {
        e.preventDefault();
        taRef.current?.blur();
        setWdQuery('');
        setWdPalette(true);
      } else if (matchKey(e, km['dispatch.btw'])) {
        // 一个键来回切:进入 = 开面板 + 输入框加 /btw 前缀进紫色旁路模式并聚焦;
        // 再按 = 去掉前缀回到普通会话模式 + 关面板。以「输入框是否处于旁路模式」为准,
        // 不看面板开合——面板可能是点芯片打开的,那时按一下仍应进入提问态而不是关掉它。
        e.preventDefault();
        const ta = taRef.current;
        if (!ta) return;
        if (isBtwText(ta.value)) {
          ta.value = ta.value.replace(/^\s*\/btw\b\s?/i, '');
          growTa();
          setBtwMode(false);
          setBtwOpen(false);
          ta.focus();
          return;
        }
        ta.value = `/btw ${ta.value}`;
        growTa();
        setBtwMode(true);
        setBtwOpen(true);
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);

  /** 旁路提问:/btw <问题>。答案落右侧面板与自有库,不进主对话;主对话在跑也照问 */
  const askBtw = (question: string) => {
    if (!d.sessionId) return toast('会话尚未开始,发送第一条消息后再旁路提问');
    if (d.btw.inFlight) return toast('上一条旁路提问还没答完');
    d.askBtw(question);
    setBtwOpen(true);
  };
  const saveBtwMemory = async (r: SideQuestion) => {
    const cwd = sessionCwd ?? effectiveCwd;
    if (!cwd) return toast('会话工作目录未知,无法定位 memory 目录');
    try {
      const res = await api.saveSideQuestionMemory(r.id, cwd);
      d.markBtwMemory(r.id, res.file);
      toast(res.existed ? '这条已经沉过经验' : `已写入 ${res.file.replace(/^.*\/projects\//, '~/.claude/projects/')}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };
  /** 钉入主对话:这一问一答作为你的下一条消息发出——只有这一步才真正进主对话 */
  const pinBtw = (r: SideQuestion) => {
    setBtwOpen(false);
    void submit(pinText(r.question, r.answer));
  };

  /** 当前会话自己发过的 prompt(按发送顺序,最早在前);d.items 本就随会话切换清空/重建,天然不跨会话 */
  const promptHistory = (): string[] => d.items.filter((i): i is Extract<ChatItem, { t: 'user' }> => i.t === 'user').map((i) => i.text);

  /** 回到「未在浏览」:发消息(该 prompt 已进 d.items,自然成为历史最新一条)/ 换会话时调用 */
  const resetHistoryBrowse = () => {
    historyIdxRef.current = null;
    historyDraftRef.current = '';
  };

  /**
   * 插入提示词:解析变量后填进输入框,光标停在 {{cursor}};不发送 —— 提示词是「改两句再发」的文本。
   * 剪贴板只在正文用到 {{clipboard}} 时才读(读取会弹权限提示,用不到就别打扰)。
   */
  const insertPrompt = async (p: Prompt) => {
    const ta = taRef.current;
    if (!ta) return;
    let clipboard = '';
    if (p.body.includes('{{clipboard}}')) {
      try {
        clipboard = await navigator.clipboard.readText();
      } catch {
        toast('读不到剪贴板,{{clipboard}} 留空');
      }
    }
    const { text, caret } = resolvePromptBody(p.body, {
      cwd: sessionCwd ?? effectiveCwd ?? '',
      branch: curProject?.git?.branch ?? '',
      clipboard,
    });
    ta.value = text;
    historyIdxRef.current = null; // 同手动编辑:退出历史浏览态(不是换会话,不走 resetHistoryBrowse)
    growTa(); // 文本不再以 / 开头,面板随之收起
    ta.focus();
    ta.setSelectionRange(caret, caret);
    setBtwMode(isBtwText(text));
    // 计数失败不影响插入;成功后刷新列表让次数排序跟上
    void api.usePrompt(p.id).then(() => refreshPoll(api.prompts)).catch(() => {});
  };
  insertPromptRef.current = insertPrompt;

  /** 离开当前会话(换会话 / 清空 / 接回 / 续接)的公共归零动作,收在这一处。
   *  输入历史回溯范围、轮次索引(含尚未渲染、待回填的更早事件)、续接信息与会话上下文
   *  必须同进同退:漏掉任何一样,上一个会话的状态就会漏进下一个会话。
   *  2026-09-09 实测:看板接回这条入口只清了输入历史,轮次目录里于是列着上一个会话的 40 条轮次。
   *  新增任何进入会话的入口,一律走本函数,不要在调用点各清各的。 */
  const leaveSession = () => {
    resetHistoryBrowse();
    resetTurnNav();
    setResumeInfo(null);
    setResumeEffort(null);
    setResumeModel(null);
    setSessionCwd(null);
    setSessCtx(null);
    setPendingName(null);
    d.noteSessionId(null); // 已知会话 id 也随离开归零,入口自己再登记新的
  };

  /** ↑(dir=-1)取更早一条,↓(dir=1)取更新一条;越过最新一条时恢复浏览前的草稿。
   *  历史条目本身可能含换行(真实任务描述常见),所以「是否劫持方向键」只在草稿态按内容判——
   *  一旦已经在浏览历史(historyIdxRef !== null),后续 ↑/↓ 无条件继续翻,不会被途中某条多行历史卡住。 */
  const recallPromptHistory = (dir: -1 | 1) => {
    const ta = taRef.current;
    if (!ta) return;
    const hist = promptHistory();
    if (hist.length === 0) return;
    if (dir === -1) {
      if (historyIdxRef.current === null) {
        historyDraftRef.current = ta.value;
        historyIdxRef.current = hist.length - 1;
      } else if (historyIdxRef.current > 0) {
        historyIdxRef.current -= 1;
      }
      // 已在最早一条:原地不动
    } else {
      if (historyIdxRef.current === null) return; // 本就在草稿态,没有更"新"的可去
      if (historyIdxRef.current < hist.length - 1) {
        historyIdxRef.current += 1;
      } else {
        historyIdxRef.current = null; // 越过最新一条,回到浏览前的草稿
      }
    }
    ta.value = historyIdxRef.current === null ? historyDraftRef.current : hist[historyIdxRef.current]!;
    growTa();
    const pos = ta.value.length;
    ta.setSelectionRange(pos, pos);
  };

  /** override:不经输入框直接发一段文本(⚑ 任务总结按钮与 ⌘⏎ 走这条路,与手打 /wrapup 完全等价) */
  const submit = async (override?: string) => {
    const ta = taRef.current;
    const text = override ?? ta?.value.trim() ?? '';
    // 程序化调用(/wrapup 等)不带图;用户手动发送时,只有图片没有文字也算一条有效消息
    const images = override ? [] : attachments;
    if ((!text && !images.length) || !effectiveCwd) return;
    if (!override) {
      ta!.value = '';
      growTa();
      resetHistoryBrowse();
    }
    // /btw 旁路提问:不进主对话,走 SDK side_question 控制请求;无参数 = 打开面板(空态自会解释用法)
    const btwReq = parseBtw(text);
    if (btwReq) {
      setBtwMode(false);
      const { question } = btwReq;
      if (!question) {
        setBtwOpen(true);
        return;
      }
      askBtw(question);
      return;
    }
    // /resume 恢复已关闭会话:弹窗列出当前项目的隐藏会话,选中即 unhide + 续接
    if (/^\/resume\b/.test(text)) {
      // blur 派发框:弹窗期间不让输入框吃字符,也避免输入框焦点环与弹窗玉色选中环同屏双环
      ta?.blur();
      setResumePalette(true);
      return;
    }
    // /clear 清空上下文:SDK 环境下原生 /clear 会被当普通 prompt 发给模型(白烧一轮 token 且上下文照旧),
    // 故拦截为璇玑等价语义 —— 丢弃当前会话上下文另起一轮,工作目录/模型/权限档等派发设置保持不变(等同 ⌘N)。
    // 旧会话不 kill:仍在跑的留在后台,可在「会话」页接回。
    if (/^\/clear\b/.test(text)) {
      const wasLive = d.status.state === 'working' || d.status.state === 'awaiting-permission';
      newSession({ keepCwd: true });
      toast(wasLive ? '已清空上下文;上一个会话仍在后台运行,可在「会话」页接回' : '已清空上下文,开始新会话');
      return;
    }
    // /update 升级 Claude Code:终端 CLI(claude update)+ Agent SDK(worktree → 质量门 → PR → 自动合并),
    // 全在后端跑(services/updater.ts),这里只发起并在聊天流里挂一张进度卡。不重启后端——新 SDK 等用户跑 restart.sh 生效。
    if (/^\/update\b/.test(text)) {
      try {
        const job = await api.startUpdate();
        d.pushUpdate(job.id);
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e));
      }
      return;
    }
    // /wrapup 任务总结:把刚完成的任务沉淀成一张卡落到 ~/.claude/worklog/(见「总结」视图)。
    // skill 靠语义触发、SDK 没有原生 slash,所以拦下来换成一句固定触发语发出去——固定措辞保证命中率,
    // 也避免每次靠临场措辞碰运气。璇玑自己不写盘,出卡动作全在会话内由 skill 完成(架构铁律 2)。
    if (/^\/wrapup\b/.test(text)) {
      if (!canWrapup(d.started, !!resumeInfo)) return toast('这里还没有可收口的上下文,先派发或续接一个会话');
      void submit(getAccount().wrapupPrompt || WRAPUP_PROMPT);
      return;
    }
    // /wd 切换工作目录:弹窗模糊搜索历史项目目录,↑↓ 选中即改新会话 cwd。
    // 支持 /wd <关键词> 直接带初始搜索词(如 /wd skill)。
    if (/^\/wd\b/.test(text)) {
      setWdQuery(text.replace(/^\/wd\b/, '').trim());
      // WKWebView 下派发框不主动释放焦点会顶掉弹窗搜索框的抢焦(真机确认 2026-07-16),
      // 先显式 blur 再开弹窗,配合 WdPalette 内的轮询聚焦兜底
      ta?.blur();
      setWdPalette(true);
      return;
    }
    // /p 插入提示词:带触发词直接填进输入框;没带或没命中就回填 `/p ` 让面板列出全部
    if (/^\/p\b/.test(text)) {
      const trig = text.replace(/^\/p\b/, '').trim().toLowerCase();
      const hit = trig ? prompts.find((p) => p.trig === trig) : undefined;
      if (hit) {
        void insertPrompt(hit);
        return;
      }
      if (ta) {
        ta.value = '/p ';
        growTa();
        ta.focus();
        ta.setSelectionRange(3, 3);
      }
      if (trig) toast(`没有触发词为「${trig}」的提示词`);
      return;
    }
    // /rename 是终端专属命令,SDK 环境不可用 → 拦截为璇玑自己的改名(display-name 存自有 SQLite)
    if (/^\/rename\b/.test(text)) {
      const newName = text.replace(/^\/rename\b/, '').trim();
      if (!newName) return toast('用法:/rename 新的会话名');
      // 认「这一页在看哪个会话」而非「派发进程是否已拿到 id」:续接/接回在装载时就知道 id,
      // 重启后点开旧会话不必先发一条消息才能改名(改名只写璇玑库,不依赖活的 SDK 进程)
      const renameId = panelSessionId;
      if (!renameId) {
        // 全新会话(或首条消息刚发出、id 未到):名字先暂存,拿到 id 后自动落库。
        // 长度上限与后端 PUT /sessions/:id/name 一致,提前拦住,免得发完消息才报错
        if (newName.length > 80) return toast('会话名最长 80 字符');
        setPendingName(newName);
        setSessCtx((prev) => (prev ? { ...prev, name: newName } : prev));
        d.pushNote(
          d.started
            ? `✎ 会话已命名为「${newName}」,会话启动后自动保存。`
            : `✎ 会话已命名为「${newName}」,发送第一条消息后自动保存。`,
        );
        return;
      }
      try {
        await api.renameSession(renameId, newName);
        setSessCtx((prev) => (prev ? { ...prev, name: newName } : prev));
        // 看板卡片靠 5s 轮询取名,不主动刷新要等 0–5s 才变——改名已落库,立刻重拉
        refreshPoll(api.sessions);
        d.pushNote(`✎ 会话已重命名为「${newName}」(存璇玑本地,看板即时生效;不写 ~/.claude)`);
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e));
      }
      return;
    }
    // /model 切换模型:精确命中简写/完整名 → 直接切(保留快路径,如 /model fable);
    // 无参数或没命中 → 弹窗模糊搜索(与 /wd 同款,/model fab 会以 fab 为初始搜索词进弹窗)
    if (/^\/model\b/.test(text)) {
      const arg = text.replace(/^\/model\b/, '').trim().toLowerCase();
      // 目录行(别名/真实 id/显示名)或长得像完整 id 的手输值都直接切
      const resolved = normalizeModelValue(models, arg);
      if (resolved) {
        applyModel(resolved);
        return;
      }
      setModelQuery(arg);
      // WKWebView 焦点竞争:先显式 blur 派发框再开弹窗(同 /wd,详见 WdPalette 注释)
      ta?.blur();
      setModelPalette(true);
      return;
    }
    // /effort 设定思考深度:带档位直接切,无参数开弹窗(与 /model 同款)
    if (/^\/effort\b/.test(text)) {
      const arg = text.replace(/^\/effort\b/, '').trim().toLowerCase();
      if (!arg) {
        ta?.blur();
        setEffortPalette(true);
        return;
      }
      if (arg !== AUTO_EFFORT && !isEffortLevel(arg)) return toast(`未知档位「${arg}」,可选:${EFFORT_LEVELS.join(' / ')} / auto`);
      applyEffort(arg);
      return;
    }
    localStorage.setItem(LAST_MODEL_KEY, modelSel);
    // 续接发送沿用 applyResume 已定好的标识;全新会话在此刻就知道名称(取自首条消息)与项目,不必等 SDK 分配 id。
    // 仅在 sessCtx 尚未建立时(真正的第一条消息)才用 prompt 占位命名 —— 否则 attach/续接已带
    // 正确名称进来后,发第二条及以后的消息会用当次 prompt 把已有会话名覆盖掉(bug: 输入框上方短暂显示成刚发的话)。
    // 只发图不发字时没有可用作会话名的文本,退回一句占位(SDK 分配 id 后看板仍可改名)
    // 发送前已用 /rename 起过名的,以用户起的为准
    const autoName = pendingName ?? (text.slice(0, 40) || `图片消息 ×${images.length}`);
    if (!resumeInfo && !sessCtx) {
      setSessCtx({ id: null, name: autoName, project: curProject?.name ?? effectiveCwd, cwd: effectiveCwd });
    }
    repin(); // 发消息 = 主动回到「看最新」
    try {
      if (bg) {
        await d.send(text, { cwd: effectiveCwd, permissionMode: 'default', bg: true, name: pendingName ?? undefined });
        setPendingName(null); // 名字已交给这个后台任务,不留给本页的下一个会话
        toast('已派发后台任务');
        return;
      }
      if (!d.started) setSessionCwd(effectiveCwd);
      await d.send(text, {
        cwd: effectiveCwd,
        permissionMode: PERM_VALUE[permSel]!,
        // 续接:default 行换成真实 id 下发(不传 = 让后端按转录沿用);新会话照旧交给 CLI 默认
        model: resumeInfo ? (shownModel ? toSdkModel(liveModelOf(shownModel)) : undefined) : toSdkModel(modelSel),
        effort: resolvedEffort,
        resume: resumeInfo?.sessionId,
        name: resumeInfo?.name ?? autoName,
        images: images.map((im) => ({ media_type: im.media_type, data: im.data })),
      });
      // 送达才清空:发送抛错时图片留在输入框,不用重新截一次
      if (images.length) setAttachments([]);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  };
  submitRef.current = submit;

  /**
   * 开一个新会话。
   *
   * keepCwd 区分两类入口,不能合并成一种行为:
   *  - ⌘N / 「新会话」按钮:开的是一件新任务,多半不属于上一个项目,故清掉显式选择
   *    让目录退回默认(通常是快速提问目录);
   *  - /clear:清的是上下文,人还在同一个项目里继续干活,目录必须原样保留
   *    (这也是 /clear 一直以来的承诺)。
   */
  const newSession = (opts?: { keepCwd?: boolean }) => {
    d.reset();
    if (!opts?.keepCwd) setCwd('');
    setBtwOpen(false);
    setBtwMode(false);
    repin();
    leaveSession();
    setFromBoard(false);
    taRef.current?.focus();
  };

  // ⌘N 全局新建会话:App 层导航到派发页并广播该事件(已在派发页时 hash 不变,靠事件驱动)
  const newSessionRef = useRef(newSession);
  newSessionRef.current = newSession;
  useEffect(() => {
    const onNew = () => setTimeout(() => newSessionRef.current(), 50);
    window.addEventListener('xuanji:new-session', onNew);
    return () => window.removeEventListener('xuanji:new-session', onNew);
  }, []);

  const doHandoff = async () => {
    if (!d.sessionId || handoffBusy) return;
    setHandoffBusy(true);
    toast('正在生成交接摘要…');
    try {
      const { summary, from } = await api.handoff(d.sessionId);
      const target = effectiveCwd;
      d.reset();
      repin();
      leaveSession();
      setSessionCwd(target);
      // 交接落地的新会话尚未发消息,还没有名称;项目已知(交接目标),先占位显示未命名
      setSessCtx({ id: null, name: null, project: curProject?.name ?? target, cwd: target });
      d.pushNote(`⇢ 已从「${from}」携带交接摘要,新会话将运行在 ${target}。摘要已注入,直接描述要继续的工作。`);
      if (taRef.current) {
        taRef.current.value = `以下是上一会话的交接摘要:\n${summary}\n\n请基于以上上下文继续:`;
        growTa();
        taRef.current.focus();
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setHandoffBusy(false);
    }
  };

  // 跑动中的秒表:只在轮次进行时起 interval,空闲期不空转
  const elapsedMs = useTurnElapsed(d.status.state === 'working' ? d.turn.startedAt : null);

  const statusText = (() => {
    switch (d.status.state) {
      case 'none':
        return { text: '空闲 · 新会话待派发', cls: '' };
      case 'working': {
        const cur = runningDelegation?.log[runningDelegation.log.length - 1];
        const base = runningDelegation
          ? `${runningDelegation.agentLabel} · ${runningDelegation.scene}${cur ? `:${cur.name} ${baseName(cur.detail)}` : ''}`
          : d.items.some((i) => i.t === 'assistant' && i.streaming)
            ? '回复生成中…'
            : '思考中…';
        // 已用时间只在起点已知时显示(接回存活会话时前端没有起点,宁可不显示也不给一个错数字)
        return { text: elapsedMs == null ? base : `${base} · 已用 ${fmtTurnDur(elapsedMs)}`, cls: 'think' };
      }
      case 'awaiting-permission':
        return d.status.detail === '回答 Claude 的提问'
          ? { text: 'Claude 有问题等你回答', cls: 'wait' }
          : { text: `等待你审批:${d.status.detail ?? ''}`, cls: 'wait' };
      case 'idle':
        return { text: idleStatusText(d.turn.lastMs, d.costUsd), cls: '' };
      case 'ended':
        return { text: '会话已结束', cls: '' };
    }
  })();

  // 发送前就起了名的新会话还没有 sessCtx:标识先按当前目录派生,/wd 换目录时随之更新
  const badgeCtx: SessCtx | null =
    sessCtx ??
    (pendingName ? { id: null, name: pendingName, project: curProject?.name ?? effectiveCwd ?? '', cwd: effectiveCwd ?? '' } : null);

  const showCwdNote = d.started && sessionCwd && effectiveCwd !== sessionCwd;
  const nowTick = useMinuteTick();

  return (
    <>
      <div className="view-head">
        <h1>派发</h1>
        {fromBoard && (
          <button className="btn btn-sm" title="快捷键 ← 或 Esc" onClick={() => (location.hash = 'sessions')}>
            ‹ 会话看板
          </button>
        )}
        <span className="spacer" />
        <button className="btn" title="⌘N" onClick={() => newSession()}>新会话</button>
      </div>
      <div className={cn('dispatch', btwOpen && !isMobile && 'btw-open')}>
        <ScrollRootContext.Provider value={chatRef}>
        <div className="chat" ref={chatRef} onScroll={onChatScroll}>
          <TurnHead
            turn={curTurn?.gone ? (turns.find((t) => t.ord === curTurn.ord) ?? null) : null}
            total={turns.length}
            hasPrev={(curTurn?.ord ?? 0) > 0}
            hasNext={(curTurn?.ord ?? -1) < turns.length - 1}
            onJump={jumpToTurn}
            onStep={stepToTurn}
            onOpenOutline={() => setOutline(true)}
          />
          <FindBar
            scopeRef={chatRef}
            state={find}
            placeholder="在本次对话中查找"
            note={d.items.length >= CHAT_SEED_LIMIT ? `仅搜索已加载的 ${CHAT_SEED_LIMIT} 条` : undefined}
          />
          {/* 移动端:会话标识挪进消息区顶部随内容滚动,让出状态条的横向空间给用量条(见下方 .chat-status)——
              桌面维持原样(标识常驻状态条最左端),两端各显示一份,靠 CSS 二选一(2026-07-16 真机反馈修复:
              状态条三段挤在一行导致用量条被推出可视区、只能横滑才看得见)。 */}
          {isMobile && badgeCtx && (
            <div className="chat-sessctx-mobile">
              <SessCtxBadge ctx={badgeCtx} />
            </div>
          )}
          {d.items.length === 0 && (
            <div className="chat-empty">
              {isQuickAsk && (
                <div className="xj-qa-badge">
                  <QuickAskIcon />
                  <span>快速提问</span>
                </div>
              )}
              <h2>派发一个新任务</h2>
              <p>
                会话经 Agent SDK 执行,加载与终端一致的 skills / MCP / CLAUDE.md;工具调用逐项经你审批。
                转后台的任务建议写全任务描述并放宽权限模式,避免无人值守时卡在审批上。
              </p>
              {/* 钉选的提示词:像素沿用 .sugg,内容来自「提示词」页的钉选(上限 pinMax);点一下填进输入框 */}
              {pinnedPrompts.length > 0 && (
                <div className="sugg">
                  {pinnedPrompts.map((p) => (
                    <button key={p.id} title={firstLine(p.body)} onClick={() => void insertPrompt(p)}>
                      {p.name}<span className="pl-k">/p {p.trig}</span>
                    </button>
                  ))}
                </div>
              )}
              {promptsData && (
                <div className="pl-manage">
                  {prompts.length === 0 ? (
                    <>把常用开场白存进<button onClick={() => { location.hash = 'prompts'; }}>提示词</button>,钉选后会出现在这里;输入框里敲 <span className="mono">/p</span> 也能插入。</>
                  ) : pinnedPrompts.length === 0 ? (
                    <>还没有钉选的提示词 · 到<button onClick={() => { location.hash = 'prompts'; }}>提示词</button>里给常用的几条打钉</>
                  ) : (
                    <>钉选 {pinnedPrompts.length}/{pinMax} · <button onClick={() => { location.hash = 'prompts'; }}>管理</button></>
                  )}
                </div>
              )}
            </div>
          )}
          {headHidden > 0 && (
            <button
              className="chat-more-btn"
              onClick={() => {
                pinnedRef.current = false; // 展开更早内容是主动上翻,别被自动置底拽回去
                expandAll();
              }}
            >
              显示更早的 {headHidden} 条
            </button>
          )}
          {d.items.map((item, i) => (
            i < headHidden ? null :
            <Fragment key={chatKey(i, d.seedOffset)}>
              {daySeps[i] && <div className="day-sep">{daySeps[i]}</div>}
              {item.t === 'tool' && item.name === DELEGATE_TOOL && delegateAt.has(i) ? (
                <DelegateCard view={delegateAt.get(i)!} onOpenDraft={setDraftTarget} />
              ) : item.t === 'tool' && item.name === DELEGATE_TOOL && item.output === undefined ? null : (
                // ↑ 委派刚发出、视图还在路上的那一瞬不画东西;一直等不到视图(老会话、功能关闭)才退回通用工具卡
                <ChatRow
                  item={item}
                  turnOrd={turnOrds[i]}
                  flash={turnOrds[i] !== null && turnOrds[i] === flashOrd}
                  onDecide={d.decide}
                  onAnswer={d.answer}
                  onGrow={followScroll}
                  onZoom={setLightbox}
                />
              )}
            </Fragment>
          ))}
        </div>
        </ScrollRootContext.Provider>
        <DraftDrawer target={draftTarget} views={d.delegations} onClose={() => setDraftTarget(null)} />

        {btwOpen && !isMobile && (
          <BtwPanel
            state={d.btw}
            cwd={sessionCwd ?? effectiveCwd ?? null}
            mainIdle={d.status.state === 'idle' || d.status.state === 'ended' || d.status.state === 'none'}
            onClose={() => {
              setBtwOpen(false);
              taRef.current?.focus();
            }}
            onCancel={d.cancelBtw}
            onRetry={askBtw}
            onToMain={(q) => {
              d.clearBtwError();
              setBtwOpen(false);
              if (taRef.current) {
                taRef.current.value = q;
                growTa();
                taRef.current.focus();
              }
            }}
            onPin={pinBtw}
            onMemory={saveBtwMemory}
          />
        )}

        {rb.runbook && (
          <RunbookPanel
            runbook={rb.runbook}
            runs={rb.runs}
            logs={rb.logs}
            errors={rb.errors}
            onRun={rb.run}
            onStop={rb.stop}
            onRequest={rb.sendRequest}
          />
        )}

        <div className="chat-status">
          {!isMobile && badgeCtx && <SessCtxBadge ctx={badgeCtx} />}
          <span className="u-chips">
            <Chip label="Context" pct={d.chips.contextPct} now={nowTick} />
            <WeeklyChip
              pct={d.chips.sevenDayPct}
              modelPct={d.chips.modelWeeklyPct}
              modelName={d.chips.modelWeeklyName}
              resetsAt={d.chips.sevenDayResetsAt}
              now={nowTick}
            />
          </span>
          {(d.btw.records.length > 0 || d.btw.inFlight) && !isMobile && (
            <button
              className={cn('btw-count', d.btw.inFlight && 'live')}
              onClick={() => setBtwOpen((o) => !o)}
              title={btwOpen ? '收起旁路面板' : '打开本会话的旁路记录'}
              aria-pressed={btwOpen}
            >
              <span className="btw-bq">?</span>旁路 <b>{d.btw.records.length}</b>
            </button>
          )}
          <span className={cn('cs-state', statusText.cls)} title={statusText.text}>
            <span className="cs-dot" />
            {/* 文字单独包一层:ellipsis 对 flex 容器里的裸文本节点不生效,
                空间实在不够时要截出「…」而不是把 $0.22 截成看着像 0.2 的半个数字 */}
            <span className="cs-text">{statusText.text}</span>
          </span>
        </div>

        {/* 待办来源横幅:说明本次派发由哪条待办发起(发送后它转「进行中」);✕ 解除关联 = 当普通新会话发 */}
        {fromTodo && (
          <div className="from-todo">
            ✦ 来自待办:「{fromTodo.title}」 · 发送后此待办转为进行中
            <button className="x" onClick={() => setFromTodo(null)} title="解除关联" aria-label="解除关联">✕</button>
          </div>
        )}

        <div className={cn('composer', attachments.length && 'has-attach', btwMode && 'btw-mode')} ref={composerRef}>
          {btwMode && (
            <div className="btw-prefix"><span className="btw-prefix-dot" />旁路提问 · 不进主对话</div>
          )}
          {/* 待发送图片条:在 textarea 上方、composer 边框之内 —— 图片与文字同属一条待发消息 */}
          {attachments.length > 0 && (
            <div className="attach-strip">
              {attachments.map((im) => (
                <div
                  key={im.id}
                  className="attach-chip"
                  title={`图片 · ${fmtBytes(im.bytes)} · 点击查看原图`}
                  onClick={() => setLightbox(im.url)}
                >
                  <img src={im.url} alt="待发送图片" />
                  <button
                    className="rm"
                    aria-label="移除图片"
                    title="移除"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAttachments((prev) => prev.filter((x) => x.id !== im.id));
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          {/* 斜杠命令联想:锚在输入框上方,沿用 .dd-menu 的浮层词汇(不透明 surface + 边框 + 投影) */}
          {atOpen && (
            <div className="xj-slash" id="xj-dg-at" role="listbox" aria-label="点名外部 agent">
              <div className="xj-slash-list">
                <div className="pl-grp" role="presentation">
                  外部 agent
                  <span className="n">{atRows.filter((r) => r.kind === 'agent').length}</span>
                  {atRows[0]?.kind === 'agent' && (
                    <span className="act">
                      <kbd>⏎</kbd> 点名 · <kbd>Esc</kbd> 关闭
                    </span>
                  )}
                </div>
                {atRows.map((r, i) => {
                  const sel = i === atStateRef.current.sel;
                  return (
                    <button
                      key={r.kind + r.id}
                      type="button"
                      role="option"
                      aria-selected={sel}
                      className={`xj-slash-item${sel ? ' sel' : ''}`}
                      onMouseDown={(ev) => {
                        ev.preventDefault();
                        atStateRef.current.sel = i;
                        pickAt();
                      }}
                    >
                      {r.kind === 'agent' ? (
                        <>
                          <span className="xj-slash-name">
                            @{atQ ? <mark>{r.id.slice(0, atQ.length)}</mark> : null}
                            {r.id.slice(atQ?.length ?? 0)}
                          </span>
                          <span className="xj-slash-desc">
                            <span className="xj-dg-ro">只读</span>
                            {r.label}
                            {r.model ? ` · ${r.model}` : ''} · 审方案、出方案、写文档,结果由 Claude 核实
                          </span>
                        </>
                      ) : r.kind === 'manage' ? (
                        <>
                          <span className="xj-slash-name xj-dg-manage">管理…</span>
                          <span className="xj-slash-desc">启停、默认模型与连通测试在 设置 › 委派</span>
                        </>
                      ) : (
                        <>
                          <span className="xj-slash-name xj-dg-manage">去启用…</span>
                          <span className="xj-slash-desc">外部 agent 目前是停用的;在 设置 › 委派 里打开后,这里就能点名</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {slashOpen && (
            <div className="xj-slash" id="slash-listbox" role="listbox" aria-label="斜杠命令">
              <div className="xj-slash-list" ref={slashListRef}>
                {(() => {
                  // 分组标题行不占选中下标:idx 只给可选中的行递增,与 slashItems 的顺序一致
                  let idx = -1;
                  return slashRows.map((r) => {
                    if (r.kind === 'grp') {
                      return (
                        <div className="pl-grp" key={`grp-${r.label}`} role="presentation">
                          {r.label}
                          <span className="n">{r.note}</span>
                          {r.hint && <span className="act">{r.hint}</span>}
                        </div>
                      );
                    }
                    idx += 1;
                    const i = idx;
                    const sel = i === slashSelRef.current;
                    // mousedown 而非 click:输入框 blur 会先关掉面板,click 等不到
                    const onPick = (ev: { preventDefault(): void }) => {
                      ev.preventDefault();
                      setSlashSel(i);
                      slashSelRef.current = i;
                      pickSlash(false);
                    };
                    if (r.kind === 'prompt') {
                      const parts = nameParts(r.prompt.trig, promptQ ?? slashQ ?? '');
                      return (
                        <button key={`p-${r.prompt.id}`} id={`slash-opt-${i}`} type="button" role="option" aria-selected={sel}
                          className={`xj-slash-item${sel ? ' sel' : ''}`} onMouseDown={onPick}>
                          <span className="xj-slash-name">
                            /p {parts.before}
                            {parts.hit && <mark>{parts.hit}</mark>}
                            {parts.after}
                          </span>
                          <span className="xj-slash-desc"><span className="pl-tag">插入</span>{r.prompt.name} · {firstLine(r.prompt.body)}</span>
                        </button>
                      );
                    }
                    const c = r.cmd;
                    const parts = nameParts(c.name, slashQ ?? '');
                    return (
                      <button key={c.name} id={`slash-opt-${i}`} type="button" role="option" aria-selected={sel}
                        className={`xj-slash-item${sel ? ' sel' : ''}`} onMouseDown={onPick}>
                        <span className="xj-slash-name">
                          /{parts.before}
                          {parts.hit && <mark>{parts.hit}</mark>}
                          {parts.after}
                          {c.arg && <span className="arg">{c.arg}</span>}
                        </span>
                        <span className="xj-slash-desc">{c.desc}</span>
                      </button>
                    );
                  });
                })()}
              </div>
            </div>
          )}
          {/* .ta-wrap:高亮镜像层与 textarea 逐像素叠放(排版属性由 CSS 强制共享,见 .ta-wrap 规则) */}
          <div className="ta-wrap">
          <div className="ta-mirror" ref={mirrorRef} aria-hidden="true" />
          <textarea
            ref={taRef}
            rows={2}
            placeholder={TA_PLACEHOLDER}
            /* 联想面板开着时才按 WAI-ARIA combobox 模式关联(role + expanded + activedescendant):
               没有这层关联,屏幕阅读器读不到「候选出现了」「现在停在哪一项」——键盘能用但听不见。
               面板关着时不加,让它回到普通多行输入框的语义,别平白被念成组合框。 */
            role={slashOpen ? 'combobox' : undefined}
            aria-expanded={slashOpen ? true : undefined}
            aria-controls={slashOpen ? 'slash-listbox' : undefined}
            aria-activedescendant={slashOpen ? `slash-opt-${slashSelRef.current}` : undefined}
            aria-autocomplete={slashOpen ? 'list' : undefined}
            onScroll={(e) => {
              // 触顶后 textarea 内部滚动,镜像层必须同步跟滚,否则高亮与文字脱节
              if (mirrorRef.current) mirrorRef.current.scrollTop = (e.target as HTMLTextAreaElement).scrollTop;
            }}
            /* IME 预编辑期(拼音未上屏)把舞台让给 textarea 自己:预编辑文本的底色与下划线由内核
               直接画在 textarea 上,而 textarea 的文字是透明的 —— 镜像层要么被预编辑底色整块盖住,
               要么与内核画的预编辑区对不齐,表现成「光标离行末字符一段空白」。组合期间关掉镜像、
               把文字染回正常色,上屏后(compositionend)恢复高亮并重绘一次。 */
            onCompositionStart={(e) => e.currentTarget.parentElement?.classList.add('composing')}
            onCompositionEnd={(e) => {
              e.currentTarget.parentElement?.classList.remove('composing');
              growTa();
            }}
            onSelect={syncHint}
            onClick={syncHint}
            onPaste={(e) => {
              const files = [...e.clipboardData.items]
                .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
                .map((it) => it.getAsFile())
                .filter((f): f is File => !!f);
              if (!files.length) return; // 纯文本粘贴走默认行为
              e.preventDefault();
              if (bg) return toast('后台任务(--bg)走 CLI 通道,不支持粘贴图片;关掉「转后台」再试');
              void (async () => {
                // 名额按「本次渲染已有的张数」预扣:异步读图期间不能靠 setState 回读当前长度
                let slots = IMG_MAX_COUNT - attachments.length;
                for (const f of files) {
                  if (slots <= 0) {
                    toast(`一条消息最多带 ${IMG_MAX_COUNT} 张图片`);
                    break;
                  }
                  if (!IMG_TYPES.includes(f.type)) {
                    toast(`不支持的图片格式:${f.type || '未知'}`);
                    continue;
                  }
                  if (f.size > IMG_MAX_BYTES) {
                    toast(`「${fmtBytes(f.size)}」超过单张 ${IMG_MAX_BYTES / 1024 / 1024}MB 上限`);
                    continue;
                  }
                  slots -= 1;
                  try {
                    const img = await blobToPasted(f);
                    setAttachments((prev) => (prev.length >= IMG_MAX_COUNT ? prev : [...prev, img]));
                  } catch {
                    toast('图片读取失败');
                  }
                }
              })();
            }}
            onKeyDown={(e) => {
              const ta = e.target as HTMLTextAreaElement;
              // 联想面板开着时先吃掉导航键:↑↓ 选、Tab 补全、⏎ 补全(无参数的顺带发送)、Esc 关。
              // 必须排在既有的 ↑↓ 历史回溯与 Enter 发送之前,否则同一下按键会被两处同时处理。
              if (atStateRef.current.open && !e.nativeEvent.isComposing) {
                const n = atStateRef.current.rows.length;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  setAtSel((i) => (Math.min(i, n - 1) + step + n) % n);
                  return;
                }
                if (e.key === 'Tab' || e.key === 'Enter') {
                  e.preventDefault();
                  pickAt();
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  atDismissedRef.current = ta.value;
                  setAtQ(null);
                  return;
                }
              }
              if (slashOpenRef.current && !e.nativeEvent.isComposing) {
                const n = slashRowsRef.current.length;
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  setSlashSel((i) => (i + step + n) % n);
                  return;
                }
                if (e.key === 'Tab') {
                  e.preventDefault();
                  pickSlash(false);
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  pickSlash(true);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  slashDismissedRef.current = ta.value; // 只关面板,输入内容原样保留
                  setSlashQ(null);
                  setPromptQ(null);
                  return;
                }
              }
              const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
              // 选中文字按 ` 直接包成行内代码;无选区时不接管,保持原生输入(否则打断正常打字)
              if (e.key === '`' && sel && !e.metaKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                applyEdit(wrapInline(ta.value, ta.selectionStart, ta.selectionEnd));
                return;
              }
              const km = localPrefs.keymap;
              // 行内代码 / 代码块(默认 未绑定 / ⌘⇧E,可在设置里改键)
              if (
                matchKey(e.nativeEvent, km['dispatch.inlineCode']) ||
                matchKey(e.nativeEvent, km['dispatch.codeBlock'])
              ) {
                e.preventDefault();
                const edit = matchKey(e.nativeEvent, km['dispatch.codeBlock'])
                  ? insertFence
                  : wrapInline;
                applyEdit(edit(ta.value, ta.selectionStart, ta.selectionEnd));
                return;
              }
              // 发送键语义由「设置 › 派发 › 发送键」决定:
              //   mod  = ⌘⏎/⌃⏎ 发送、裸 Enter 换行(默认,PR#45 起的现状)
              //   enter= 裸 Enter 发送、⇧⏎ 换行
              // 两档都不劫持 IME 候选窗里的回车(isComposing),换行一律交给原生行为
              // 并在下一帧同步高亮与高度。
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                const mod = e.metaKey || e.ctrlKey;
                const send = localPrefs.sendKey === 'enter' ? !mod && !e.shiftKey : mod;
                if (send) {
                  e.preventDefault();
                  void submit();
                  return;
                }
                requestAnimationFrame(growTa);
              } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                requestAnimationFrame(growTa);
              }
              if (e.key === 'Escape') (e.target as HTMLTextAreaElement).blur();
              // ↑/↓ 回溯历史 prompt(类 shell history)。草稿态(尚未开始浏览)只在草稿不含换行时
              // 接管方向键,避免打断多行草稿的行间移动;一旦已经在浏览历史(某条历史
              // 本身可能带换行),后续 ↑/↓ 无条件继续翻,不会被中途某条多行历史卡住(2026-07-15 修复)。
              if (
                (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
                !e.nativeEvent.isComposing &&
                (historyIdxRef.current !== null || !(e.target as HTMLTextAreaElement).value.includes('\n'))
              ) {
                e.preventDefault();
                recallPromptHistory(e.key === 'ArrowUp' ? -1 : 1);
              }
              // 空输入 ← 返回看板:与 document 级监听冗余——WKWebView(Pake)上
              // 依赖冒泡+target 判定的链路不可靠,元素级处理内核无关
              if (
                e.key === 'ArrowLeft' &&
                fromBoard &&
                !(e.target as HTMLTextAreaElement).value &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                location.hash = 'sessions';
              }
            }}
            onInput={(e) => {
              // 用户手动编辑(非程序回溯赋值,.value= 不触发 input 事件)→ 退出浏览态,回到「当前草稿」指针
              historyIdxRef.current = null;
              growTa();
              setBtwMode(isBtwText((e.target as HTMLTextAreaElement).value));
            }}
          />
          </div>
          {/* 触顶提示:内容超过高度上限、转为输入框内部滚动时才现出的一线渐隐,告诉人"上面还有" */}
          <div className="grow-fade" aria-hidden="true" />
          <div className="c-bar">
            <span className="hint" ref={hintRef}>{hintText(localPrefs.sendKey, false)}</span>
            <span className="code-help" title="选中文字按 ` 包成行内代码;⌘⇧E 插入代码块">` 包裹 · ⌘⇧E 代码块</span>
            {d.status.state === 'working' && (
              <button className="btn btn-sm" onClick={d.interrupt}>打断</button>
            )}
            <label className="bg-opt" title="转后台(--bg):交给 daemon 托管,回会话看板跟踪">
              <span
                className={cn('switch', bg && 'on')}
                role="switch"
                aria-checked={bg}
                aria-label="转后台(--bg)"
                tabIndex={0}
                onClick={() => setBg(!bg)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setBg(!bg); } }}
              />
              {/* 移动端只留开关本体(title/aria-label 承载说明文字),给发送按钮腾出宽度——
                  桌面文字常驻(2026-07-16 真机反馈修复:发送按钮被挤到显示不全) */}
              <span className="bg-opt-label">转后台(--bg)</span>
            </label>
            <button className="btn btn-primary send-btn" onClick={() => void submit()} aria-label="发送">
              <span className="send-btn-label">{btwMode ? '问旁路' : '发送'}</span>
              <svg className="send-btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 2 11 13" />
                <path d="M22 2 15 22l-4-9-9-4z" />
              </svg>
            </button>
          </div>
        </div>

        <div className="term-line">
          {isQuickAsk && (
            <span className="xj-qa-pill" title={`快速提问:新会话默认不绑仓库,工作目录 ${quickAskCwd}`}>
              <QuickAskIcon />
              快速提问
            </span>
          )}
          <DropUp
            id="cwd-dd"
            value={effectiveCwd}
            options={cwdOptions}
            onChange={setCwd}
            labelOf={(p) => projects.find((x) => x.path === p)?.name ?? p.split('/').filter(Boolean).pop() ?? p}
            title={`工作目录:决定下一个派发会话的 cwd 与加载的项目级 CLAUDE.md${effectiveCwd ? `\n${effectiveCwd}` : ''}`}
          />
          <span className="branch mono" title="git 状态:! 已修改 · ? 未跟踪 · ↑ 领先远端未推送">
            {curProject?.git ? (
              <>
                ⎇ {curProject.git.branch}
                {curProject.git.modified > 0 && <span className="gs-m"> !{curProject.git.modified}</span>}
                {curProject.git.untracked > 0 && <span className="gs-u"> ?{curProject.git.untracked}</span>}
                {(curProject.git.ahead ?? 0) > 0 && <span className="gs-a"> ↑{curProject.git.ahead}</span>}
              </>
            ) : (
              '⎇ —'
            )}
          </span>
          <span className="spacer" />
          <DropUp
            id="model-dd"
            value={shownModel ?? ''}
            options={modelOptions}
            labelOf={(v) => (v ? modelLabel(models, v) : '读取中…')}
            onChange={(v) => {
              // 已开始 / 待续接 → 只改这一个会话;新会话 → 设为默认并记忆
              if (!isNewSession) return applyModel(v);
              markModelUsed(v);
              setModelSel(v);
              localStorage.setItem(LAST_MODEL_KEY, v);
            }}
            title={isNewSession ? '新会话默认模型(记忆最近一次)' : '当前会话模型(切换只对本会话生效)'}
          />
          <DropUp
            className="dim"
            id="effort-dd"
            value={shownEffort ?? ''}
            options={[...effortOptions]}
            labelOf={(v) => `思考 ${v === AUTO_EFFORT ? `自动(${prefs.autoEffort})` : v || '—'}`}
            renderOf={(v) =>
              v === AUTO_EFFORT ? (
                <EffortLabel prefix level={prefs.autoEffort} text={`自动(${prefs.autoEffort})`} />
              ) : (
                <EffortLabel prefix level={v || null} />
              )
            }
            onChange={applyEffort}
            title={`${
              isNewSession
                ? '新会话默认思考深度(记忆最近一次)\n自动 = 设置里的「自动思考深度」'
                : '当前会话思考深度(切换只对本会话生效)'
            }${localPrefs.keymap['dispatch.effort'] ? `\n快捷键 ${formatCombo(localPrefs.keymap['dispatch.effort'])}` : ''}`}
          />
          <DropUp
            className="dim"
            value={permSel}
            options={PERMS}
            onChange={setPermSel}
            title="权限模式,对下一个新会话生效:default 逐项审批 · acceptEdits 自动放行文件编辑 · bypassPermissions 全部免审批(信任任务时用) · plan 只规划不执行"
          />
          <span className="tag">settingSources: user</span>
        </div>
        {outline && (
          <TurnOutline
            turns={turns}
            curOrd={curTurn?.ord ?? null}
            onPick={jumpToTurn}
            onClose={() => setOutline(false)}
          />
        )}
        {resumePalette && (
          <ResumePalette
            cwd={effectiveCwd}
            onPick={(s) => void pickClosed(s)}
            onClose={() => {
              setResumePalette(false);
              taRef.current?.focus();
            }}
          />
        )}
        {wdPalette && (
          <WdPalette
            value={effectiveCwd}
            options={cwdOptions}
            initialQuery={wdQuery}
            // 全新项目目录还没在 ~/.claude/projects 下建过目录、搜不到,允许手输完整路径切过去
            allowManualPath
            labelOf={(p) => projects.find((x) => x.path === p)?.name ?? p.split('/').filter(Boolean).pop() ?? p}
            onPick={(p) => {
              setCwd(p);
              setWdPalette(false);
              taRef.current?.focus();
            }}
            onClose={() => {
              setWdPalette(false);
              taRef.current?.focus();
            }}
          />
        )}
        {modelPalette && (
          <WdPalette
            title="切换模型"
            placeholder="模糊搜索模型…(如 fable),或输入完整 id"
            emptyNoun="模型"
            value={shownModel ?? ''}
            options={modelOptions}
            searchOnlyOptions={olderModelOptions}
            labelOf={(m) => modelLabel(models, m)}
            detailOf={(m) => modelDetail(models, m)}
            badgeOf={(m) => badgeOf(models, modelBadges, m)}
            initialQuery={modelQuery}
            onPick={(m) => {
              applyModel(m);
              setModelPalette(false);
              taRef.current?.focus();
            }}
            onClose={() => {
              setModelPalette(false);
              taRef.current?.focus();
            }}
          />
        )}
        {effortPalette && (
          <EffortPalette
            value={shownEffort}
            options={effortOptions}
            autoLevel={prefs.autoEffort}
            note={isNewSession ? '设为新会话默认,已开始的会话不受影响。' : '只对本会话生效,从下一条消息起使用新档位。'}
            toggleKey={localPrefs.keymap['dispatch.effort']}
            onPick={(v) => {
              applyEffort(v);
              setEffortPalette(false);
              taRef.current?.focus();
            }}
            onClose={() => {
              setEffortPalette(false);
              taRef.current?.focus();
            }}
          />
        )}
        {/* 图片灯箱:点缩略图看原图,点任意处或 Esc 关闭 */}
        {lightbox && (
          <div
            className="lightbox open"
            role="dialog"
            aria-label="查看原图"
            onClick={() => setLightbox(null)}
          >
            <img src={lightbox} alt="原图" />
          </div>
        )}
        {showCwdNote && (
          <div className="cwd-note">
            <span className="dot" />
            <span>当前会话仍绑定 <span className="mono">{sessionCwd}</span> · 新目录对下一个会话生效</span>
            <button className="btn btn-sm" disabled={handoffBusy} onClick={() => void doHandoff()}>
              {handoffBusy ? '生成摘要中…' : `携带摘要在 ${effectiveCwd.split('/').pop()} 开新会话`}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/** 周配额窗口的时长(与 Claude 订阅口径一致):用于把 resetsAt 反推成「窗口已过去多少」。
 *  5 小时会话窗口已被 Claude 取消(2026-12),状态条只剩 Context 与 Weekly。 */
const SEVEN_DAY_MS = 7 * 24 * 60 * 60 * 1000;

/** 用量三档取色:<50% 玉(健康)/ 50–75% 琥珀(注意)/ ≥75% 红(告警) */
function usageColor(pct: number | null): string | undefined {
  if (pct === null) return undefined;
  if (pct >= 75) return 'var(--red)';
  if (pct >= 50) return 'var(--amber)';
  return 'var(--jade-dim)';
}

/** 剩余重置时长:resetsAt(ms) → 「Xh Ym 后重置」/「Ym 后重置」 */
function untilReset(resetsAt: number | null | undefined, now = Date.now()): string | null {
  if (!resetsAt) return null;
  const ms = resetsAt - now;
  if (ms <= 0) return '即将重置';
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h > 0 ? `${h}h ` : ''}${m}m 后重置`;
}

/** 紧凑倒计时(常驻状态条,不能占太宽):「2h41m」/「3d4h」/「41m」 */
function untilResetShort(resetsAt: number | null | undefined, now = Date.now()): string | null {
  if (!resetsAt) return null;
  const ms = resetsAt - now;
  if (ms <= 0) return '即将重置';
  const totalMin = Math.floor(ms / 60000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  if (d > 0) return `${d}d${h}h`;
  if (h > 0) return `${h}h${m}m`;
  return `${m}m`;
}

/** 轮次秒表:startedAt 为 null(空闲/起点未知)时不起 interval,也不返回数字 */
function useTurnElapsed(startedAt: number | null): number | null {
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    if (startedAt == null) {
      setMs(null);
      return;
    }
    setMs(Date.now() - startedAt);
    const t = setInterval(() => setMs(Date.now() - startedAt), 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  return ms;
}

/** 分钟级心跳:倒计时与时间刻度靠它自走,不再依赖流式事件顺带触发的重渲染 */
function useMinuteTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** 会话标识:名称按项目色荧光呈现,id 未到手前只显名称+项目;悬停给出完整信息(未命名时提示原因)。 */
function SessCtxBadge({ ctx }: { ctx: SessCtx }) {
  const named = !!ctx.name;
  const hue = projHue(ctx.project);
  const title = `${named ? ctx.name : '会话名称加载中…'} · 项目 ${ctx.project}(${ctx.cwd})`;
  return (
    <div className="sess-ctx" title={title}>
      <span className={cn('sc-title', named ? 'sc-named' : 'sc-unnamed')} style={{ '--ph': hue } as CSSProperties}>
        {named ? ctx.name : '未命名会话'}
      </span>
      {ctx.id && <span className="sc-id">{ctx.id.slice(0, 8)}</span>}
    </div>
  );
}

/**
 * 用量芯片:轨道本身即「配额窗口」,填充是已用比例,轨上那道亮刻度是当前时刻在窗口中的位置——
 * 填充越过刻度即「烧超了」,不读数字也一眼可见。紧凑倒计时常驻在百分比后作为兜底
 * (此前只写在 title 里,必须悬停才看得见,移动端根本摸不到)。
 * windowMs 缺省(Context 无重置窗口)时不画刻度、不显倒计时。
 */
function Chip({
  label,
  pct,
  resetsAt,
  windowMs,
  now,
}: {
  label: string;
  pct: number | null;
  resetsAt?: number | null;
  windowMs?: number;
  now: number;
}) {
  const color = usageColor(pct);
  const alert = pct !== null && pct >= 50;
  const reset = untilReset(resetsAt, now);
  // 窗口时间进度:剩余时长反推已流逝比例;数据异常(reset 早于/远超窗口)时夹到 0–100 不画到轨外
  const timePct =
    resetsAt && windowMs ? Math.min(100, Math.max(0, ((windowMs - (resetsAt - now)) / windowMs) * 100)) : null;
  const overspent = pct !== null && timePct !== null && pct > timePct + 5;
  const title =
    pct === null
      ? '会话产生用量数据后显示'
      : [
          `${label} ${pct}%`,
          reset,
          timePct === null ? null : `窗口已过去 ${Math.round(timePct)}%${overspent ? ' · 用量领先于时间' : ''}`,
        ]
          .filter(Boolean)
          .join(' · ');
  return (
    <span className="u-chip" title={title}>
      <span className="u-lab">{label}</span>
      <span className="u-bar">
        <i style={{ width: `${pct ?? 0}%`, background: color }} />
        {timePct !== null && <span className="u-tick" style={{ left: `${timePct}%` }} aria-hidden="true" />}
      </span>
      <b style={alert ? { color } : undefined}>{pct === null ? '—' : `${pct}%`}</b>
      {reset && <em className="u-reset">{untilResetShort(resetsAt, now)}</em>}
    </span>
  );
}

/**
 * Weekly 合并双轨芯片(原型 prototype-fable-quota.html 方案 B):
 * all models 与模型级周窗口(如 Fable)共用同一重置时刻,故并为一个芯片——
 * 上轨是 all models,下轨是模型级,两轨共用一道时间刻度,倒计时只写一遍。
 * 服务端未下发模型级窗口(modelPct 为 null)时退回单轨,与旧 Weekly 芯片等价。
 */
function WeeklyChip({
  pct,
  modelPct,
  modelName,
  resetsAt,
  now,
}: {
  pct: number | null;
  modelPct: number | null;
  modelName: string | null;
  resetsAt?: number | null;
  now: number;
}) {
  if (modelPct === null) {
    return <Chip label="Weekly" pct={pct} resetsAt={resetsAt} windowMs={SEVEN_DAY_MS} now={now} />;
  }
  const color = usageColor(pct);
  const mColor = usageColor(modelPct);
  const reset = untilReset(resetsAt, now);
  const timePct = resetsAt
    ? Math.min(100, Math.max(0, ((SEVEN_DAY_MS - (resetsAt - now)) / SEVEN_DAY_MS) * 100))
    : null;
  const name = modelName ?? 'Model';
  const title = [
    `Weekly(all models)${pct === null ? ' —' : ` ${pct}%`}`,
    `${name} 周限额 ${modelPct}%`,
    reset,
    timePct === null ? null : `窗口已过去 ${Math.round(timePct)}%`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className="u-chip wk2" title={title}>
      <span className="u-lab">Weekly</span>
      <span className="wk2-bars">
        <span className="u-bar">
          <i style={{ width: `${pct ?? 0}%`, background: color }} />
          {timePct !== null && <span className="u-tick" style={{ left: `${timePct}%` }} aria-hidden="true" />}
        </span>
        <span className="u-bar wk2-fb">
          <i style={{ width: `${modelPct}%`, background: mColor }} />
          {timePct !== null && <span className="u-tick" style={{ left: `${timePct}%` }} aria-hidden="true" />}
        </span>
      </span>
      <span className="wk2-vals">
        <b style={pct !== null && pct >= 50 ? { color } : undefined}>
          <span className="wk2-pfx">A</span> {pct === null ? '—' : `${pct}%`}
        </b>
        <b style={modelPct >= 50 ? { color: mColor } : undefined}>
          <span className="wk2-pfx fb">{name.charAt(0)}</span> {modelPct}%
        </b>
      </span>
      {reset && <em className="u-reset">{untilResetShort(resetsAt, now)}</em>}
    </span>
  );
}

/** agent 提问卡:单选点击即答;多问/多选/自定义 → 选完提交 */
function QuestionCard({
  item,
  onAnswer,
}: {
  item: Extract<ChatItem, { t: 'question' }>;
  onAnswer: (id: string, answers: Record<string, string>) => void;
}) {
  const [sel, setSel] = useState<Record<string, string[]>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const answered = item.answers;
  const single = item.questions.length === 1 && !item.questions[0]!.multiSelect;

  const submit = (answers: Record<string, string>) => onAnswer(item.requestId, answers);
  const answerOf = (q: QuestionSpec) =>
    composeAnswer(sel[q.question] ?? [], custom[q.question] ?? '', q.multiSelect === true);
  const ready = item.questions.every((q) => answerOf(q));

  return (
    <div className={cn('approval qcard', answered && 'resolved')}>
      <div className="a-head">❓ Claude 提问 · AskUserQuestion</div>
      {item.questions.map((q: QuestionSpec) => (
        <div key={q.question} className="q-block">
          <div className="q-text">
            {q.header && <span className="tag">{q.header}</span>} {q.question}
          </div>
          {answered ? (
            <div className="q-answered">↳ {answered[q.question] ?? '(未答)'}</div>
          ) : (
            <>
              <div className="q-opts">
                {q.options.map((o) => (
                  <button
                    key={o.label}
                    className={cn('q-opt', sel[q.question]?.includes(o.label) && 'sel')}
                    aria-pressed={q.multiSelect ? (sel[q.question]?.includes(o.label) ?? false) : undefined}
                    onClick={() => {
                      if (single) return submit({ [q.question]: o.label });
                      const next = toggleOption(sel[q.question] ?? [], o.label, q.multiSelect === true);
                      setSel((prev) => ({ ...prev, [q.question]: next }));
                    }}
                  >
                    <b>{o.label}</b>
                    {o.description && <span>{o.description}</span>}
                  </button>
                ))}
              </div>
              <input
                className="q-custom"
                placeholder="或输入自定义回答…"
                value={custom[q.question] ?? ''}
                onChange={(e) => setCustom((prev) => ({ ...prev, [q.question]: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && single && (custom[q.question] ?? '').trim()) {
                    submit({ [q.question]: custom[q.question]!.trim() });
                  }
                  e.stopPropagation();
                }}
              />
            </>
          )}
        </div>
      ))}
      {!answered && !single && (
        <div className="a-actions">
          <button
            className="btn btn-sm btn-primary"
            disabled={!ready}
            onClick={() => {
              const answers: Record<string, string> = {};
              for (const q of item.questions) {
                answers[q.question] = answerOf(q);
              }
              submit(answers);
            }}
          >
            提交回答
          </button>
        </div>
      )}
    </div>
  );
}

/** ChatRow 逐条独立 memo:d.items 每次增量都是新数组引用,不 memo 的话每个 delta 都会
 *  连带把已经渲染完的历史消息全部重渲染一遍——包括重新跑一遍它们的 Markdown 解析,是长会话
 *  流式卡顿的主因之一。item 引用不变的行(未在流式中的历史消息)据此完全跳过。 */
const ChatRow = memo(function ChatRow({
  item,
  turnOrd,
  flash,
  onDecide,
  onAnswer,
  onGrow,
  onZoom,
}: {
  item: ChatItem;
  /** 用户消息的全局轮次序号(0 基),供吸顶头与目录定位;非用户消息为 null */
  turnOrd?: number | null;
  /** 刚被跳转命中:描一圈玉环再淡出 */
  flash?: boolean;
  onDecide: (id: string, d: 'allow' | 'always' | 'deny') => void;
  onAnswer: (id: string, answers: Record<string, string>) => void;
  onGrow?: () => void;
  /** 点击消息里的图片缩略图 → 开灯箱看原图 */
  onZoom?: (url: string) => void;
}) {
  if (item.t === 'question') return <QuestionCard item={item} onAnswer={onAnswer} />;
  if (item.t === 'user')
    return (
      <div className={cn('chat-msg', 'user', flash && 'flash')} data-turn={turnOrd ?? undefined}>
        <div className="who">你<MsgTime ts={item.ts} /></div>
        {/* md 类:让气泡里的代码块/行内代码沿用消息区同一套代码样式 */}
        <div className="body md">
          {item.images && item.images.length > 0 && (
            <div className="msg-imgs">
              {item.images.map((im, i) => (
                <img
                  key={i}
                  src={`data:${im.media_type};base64,${im.data}`}
                  alt="图片"
                  onClick={() => onZoom?.(`data:${im.media_type};base64,${im.data}`)}
                />
              ))}
            </div>
          )}
          <UserText text={item.text} />
        </div>
      </div>
    );
  if (item.t === 'assistant')
    return (
      <div className="chat-msg">
        <div className="who">
          Claude
          <MsgTime ts={item.ts} />
          {item.turnMs != null && (
            <span
              className={cn('xj-turn-dur', item.turnMs >= LONG_TURN_MS && 'long')}
              title="本轮耗时:从你发出到回合结束"
            >
              {fmtTurnDur(item.turnMs)}
            </span>
          )}
        </div>
        <div className="body md">
          <TypewriterMd text={item.text} streaming={item.streaming} onGrow={onGrow} />
          {item.streaming && <span className="typing"><i /><i /><i /></span>}
        </div>
      </div>
    );
  if (item.t === 'thinking')
    return <ThinkingCard text={item.text} streaming={item.streaming} durationMs={item.durationMs} />;
  if (item.t === 'tool') return <ToolCard name={item.name} input={item.input} output={item.output} isError={item.isError} />;
  if (item.t === 'approval') {
    const label =
      item.decision === 'allow' ? '✓ 已允许(仅本次)'
      : item.decision === 'always' ? '✓ 已允许(本次会话内不再询问)'
      : item.decision === 'deny' ? '✕ 已拒绝'
      : null;
    return (
      <div className={cn('approval', item.decision && 'resolved')}>
        <div className="a-head">⏸ 权限审批 · canUseTool</div>
        <div className="a-tool">{item.title}</div>
        <div className="a-actions">
          {label ? (
            <span style={{ fontSize: '0.75rem', color: item.decision === 'deny' ? 'var(--red)' : 'var(--muted)' }}>{label}</span>
          ) : (
            <>
              <button className="btn btn-sm btn-primary" onClick={() => onDecide(item.requestId, 'allow')}>允许一次</button>
              <button className="btn btn-sm" onClick={() => onDecide(item.requestId, 'always')}>本次会话总是允许</button>
              <button className="btn btn-sm btn-danger" onClick={() => onDecide(item.requestId, 'deny')}>拒绝</button>
            </>
          )}
        </div>
      </div>
    );
  }
  if (item.t === 'note') return <div className="resume-note">{item.text}</div>;
  if (item.t === 'update') return <UpdateCard jobId={item.jobId} />;
  if (item.t === 'pr') return <PrLinkCard {...item} />;
  if (item.t === 'compact')
    return <CompactionCard trigger={item.trigger} preTokens={item.preTokens} durationMs={item.durationMs} summary={item.summary} />;
  return (
    <div className="raw-event">
      <div className="note">⚠ {item.text}</div>
    </div>
  );
});
