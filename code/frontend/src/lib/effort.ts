/** 思考深度(SDK effort)的档位与解析:派发页底栏、⌘E 弹窗、设置页共用 */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];
/** 新会话专用的「自动」:落到设置里的 autoEffort。会话开始后只有具体档位 */
export const AUTO_EFFORT = 'auto';

export const EFFORT_DESC: Record<string, string> = {
  [AUTO_EFFORT]: '取「设置 › 派发」里的自动思考深度',
  low: '最快最省,适合明确的小改动',
  medium: '速度与深度均衡',
  high: '推理更充分,适合排查与设计',
  xhigh: '更深,耗时明显变长',
  max: '不设上限,最慢也最耗额度',
};

export const isEffortLevel = (v: unknown): v is EffortLevel =>
  typeof v === 'string' && (EFFORT_LEVELS as readonly string[]).includes(v);

/** 数字键 → 档位(0 = 自动,仅当候选里有它);不对应任何候选时 undefined */
export function effortByDigit(key: string, options: readonly string[]): string | undefined {
  const v = key === '0' ? AUTO_EFFORT : /^[1-5]$/.test(key) ? EFFORT_LEVELS[Number(key) - 1] : undefined;
  return v && options.includes(v) ? v : undefined;
}

/** 待续接会话的档位。带 sessionId 归属:历史是异步读回的,迟到的结果不能落到另一个会话上 */
export interface ResumeEffort {
  sessionId: string;
  level: string | null;
  /** 用户在续接前手动选过:之后读回的历史值不得覆盖 */
  picked: boolean;
}

/** 历史读回 → 合并进当前待续接档位。已换到别的会话、或用户手选过时原样返回 */
export function mergeResumeEffort(prev: ResumeEffort | null, sessionId: string, level: string | undefined): ResumeEffort | null {
  if (prev?.sessionId !== sessionId || prev.picked) return prev;
  return { sessionId, level: isEffortLevel(level) ? level : null, picked: false };
}

/**
 * 底栏该显示、发送时该下发哪一档。三种处境各认各的来源,互不串:
 * 已开始 = 后端回读的真实值;待续接 = 该会话上次的档位(或续接前手选);新会话 = 新会话默认。
 * null = 不知道(历史没读到 / 模型不支持):显示「—」且不下发,由后端兜底。
 */
export function currentEffort(s: {
  started: boolean;
  live: string | null;
  resumeId: string | null;
  resume: ResumeEffort | null;
  draft: string;
}): string | null {
  if (s.started) return s.live;
  if (s.resumeId) return s.resume?.sessionId === s.resumeId ? s.resume.level : null;
  return s.draft;
}
