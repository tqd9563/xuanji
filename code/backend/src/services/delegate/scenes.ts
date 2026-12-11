/**
 * 委派场景:每个场景一份模板,规定外部 agent 的角色、输出格式与各自的硬规则。
 *
 * 首版四个(2026-12-10 定):审方案 / 独立出方案 / 写文档 / 随便问。
 * check / plan / ask 三份模板借自 agent-cast(MIT)的同名场景,write 是自己写的——
 * 四份都在阶段 0 用真实任务试跑过,格式遵从度没有问题。
 *
 * 模板是提示词不是代码:改措辞前先想清楚它在约束什么。
 */

export type SceneId = 'check' | 'plan' | 'write' | 'ask';

export const SCENE_IDS: readonly SceneId[] = ['check', 'plan', 'write', 'ask'];

interface Scene {
  id: SceneId;
  /** 中文名:写给 Claude 看的说明里用 */
  label: string;
  /** 英文短标签:界面卡片与看板活动摘要里用(2026-12-11 原型评审定) */
  tag: string;
  /** 首次调用时的角色与输出格式说明 */
  first: string;
  /** 续接(同一 agent 会话再来一轮)时的说明;空串 = 续接时不再重复角色说明 */
  again: string;
  /** 是否允许续接上一次委派。「独立出方案」要的是独立性,一律全新会话 */
  resumable: boolean;
  /** 产出是否是一份要落盘的成稿(成稿原样落草稿文件,不经主助手转写) */
  draft: boolean;
}

/** 成稿的起止标记:标记之间的内容原样落盘,标记之后是给主助手看的说明 */
export const DRAFT_OPEN = '<<<DRAFT';
export const DRAFT_CLOSE = 'DRAFT>>>';

const SCENES: Record<SceneId, Scene> = {
  check: {
    id: 'check',
    label: '审方案',
    tag: 'review',
    resumable: true,
    draft: false,
    first: `下面这份方案请你当顾问看一遍。写方案的一方容易过于自信,把没查过的事说成事实。
你只负责列出核对出的事实出入和风险,不替对方决定方案能不能做:采纳哪些、不改哪些,由对方结合目标自己定。
逐条核对方案里说到的事实(代码在哪、怎么写的、接口和配置什么样、数字和现状)跟目录里实际的是否一致;再看照它做会不会漏掉要一起改的同类位置、踩中边界,或有更简单稳妥的做法。只说查过的,查不了的写进“没法核实的”。
把结果写在最后一条回复里,按下面的格式,每项都写,没有内容写“无”:
事实出入:逐条写“方案原话 → 实际情况(文件和行号)”
高风险:会算错钱、丢数据、越权、发错消息、破坏对外约定或让上线出事故,每条写清怎么发生
中风险:明确的行为缺陷、漏掉要一起改的地方、状态或恢复上的缺口,或明显更稳妥的做法
低风险(供参考):其余边角和优化建议
换我会怎么做:有明显更好的路子就写三五句,没有就写“无”
没法核实的:……`,
    again: `对方已按上一轮清单改了方案,也可能明确保留了部分原设计;保留的已经结案,不要再争。
按同样格式只核对这次改过的部分有没有新的事实出入和高、中风险,不报低风险。`,
  },
  plan: {
    id: 'plan',
    label: '独立出方案',
    tag: 'plan',
    resumable: false,
    draft: false,
    first: `这一轮你只出方案。只照下面的任务和背景独立想,不用猜别人会怎么做;拿不准的直说,不编。
把完整方案写在最后一条回复里,按下面的格式,每项都写,没有内容写“无”:
结论:三五句
建议:逐条编号,每条写做什么、依据(代码位置或核对到的事实)、代价;依据标明“查过”还是“推测”
风险:……
要用户拍板的:问题、可选做法、推荐哪个
没查到的:……`,
    again: '',
  },
  write: {
    id: 'write',
    label: '写文档',
    tag: 'doc',
    resumable: true,
    draft: true,
    first: `你是这次文档任务的执笔人。文档里每一处事实(命令、端口、路径、文件名、功能、版本要求)都必须先在项目目录里核对过再写;核对不了的不要写进正文,列到“没核实的”里。不要编造项目里不存在的功能、命令或徽章。
你没有写文件的权限:成稿写在回复里,由调用方落盘。
把结果写在最后一条回复里,严格按下面的格式:
第一部分:成稿全文。放在单独一行的 \`${DRAFT_OPEN}\` 和单独一行的 \`${DRAFT_CLOSE}\` 之间,中间是可以直接存成文件的完整内容,不要加任何解释、不要用代码围栏包住整篇。
第二部分:标记之后,按下面三项写说明,没有内容写“无”:
改了什么:逐条写“原来怎样 → 现在怎样,为什么”(全新文档写“新写”)
核对过的事实:列出你在哪些文件里核对了哪些内容
没核实的:……`,
    again: `主助手核对了你的上一稿,下面是需要改正的地方。只改被指出的部分,其余内容和文风不要动。
按与上次完全相同的格式交回:\`${DRAFT_OPEN}\` 与 \`${DRAFT_CLOSE}\` 之间是完整的全文,之后写“改了什么 / 核对过的事实 / 没核实的”。`,
  },
  ask: {
    id: 'ask',
    label: '随便问',
    tag: 'ask',
    resumable: true,
    draft: false,
    first: `下面是另一个助手替用户来问你的,请直接回答。
说到事实的地方标明“查过”还是“推测”,拿不准的直说,不编。把回答写在最后一条回复里。`,
    again: '',
  },
};

export function sceneOf(id: string): Scene | null {
  return (SCENES as Record<string, Scene | undefined>)[id] ?? null;
}

const ACCESS = '【权限】本次任务只读:只看不改,不写任何文件,不提交,不再把任务转派给别的助手。';
const CONVENTIONS = '开始前,如果项目根目录有 CLAUDE.md 或 AGENTS.md,先读它了解项目约定。';

/**
 * 拼出发给外部 agent 的完整提示词。
 * 顺序固定:权限 → 场景说明 → 项目约定 → 项目目录 → 用户原话(逐字) → 主助手的简报。
 * 用户原话由后端逐字附上,外部 agent 看到的不只是主助手的转述。
 */
export function composePrompt(opts: {
  scene: SceneId;
  cwd: string;
  /** 用户点名的那条消息原文 */
  userText: string;
  /** 主助手写的任务简报 */
  brief: string;
  /** 是否续接上一次委派(同一个外部会话) */
  resume: boolean;
}): string {
  const scene = SCENES[opts.scene];
  const parts: string[] = [ACCESS];
  const head = opts.resume ? scene.again : scene.first;
  if (head) parts.push(head);
  if (!opts.resume) {
    parts.push(CONVENTIONS);
    parts.push(`项目目录:${opts.cwd}`);
  }
  if (opts.userText.trim()) parts.push(`====== 用户原话(逐字) ======\n${opts.userText.trim()}`);
  parts.push(`====== 任务简报(主助手撰写) ======\n${opts.brief.trim()}`);
  return parts.join('\n\n');
}

/**
 * 从「写文档」的回复里切出成稿与说明。
 * 标记缺失时不算失败:把整篇回复当成稿交回,并告诉主助手标记缺失——丢掉一篇已经写完的稿子更不划算。
 */
export function splitDraft(answer: string): { draft: string; notes: string; marked: boolean } {
  const a = answer.indexOf(DRAFT_OPEN);
  const b = answer.lastIndexOf(DRAFT_CLOSE);
  if (a === -1 || b === -1 || b <= a) return { draft: answer.trim() + '\n', notes: '', marked: false };
  const draft = answer.slice(a + DRAFT_OPEN.length, b).replace(/^\n+|\n+$/g, '') + '\n';
  const notes = (answer.slice(0, a) + '\n' + answer.slice(b + DRAFT_CLOSE.length)).trim();
  return { draft, notes, marked: true };
}
