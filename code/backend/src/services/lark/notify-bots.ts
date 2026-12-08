/**
 * 定时任务的「通知机器人」(DESIGN.md「定时任务飞书通知」,获批原型 wiki/design/prototype-lark-bots.html)。
 *
 * 定位:不做系统级状态推送。定时任务派出的会话里的 agent 需要通知用户时,调用璇玑注入的
 * notify_user 工具,经任务所选机器人私聊用户;发不发、何时发、写什么由任务 prompt 决定。
 *
 * - 「璇玑」= 飞书中控那个应用(配置档 LARK_PROFILE),永远在列表里、不可移除,接收人直接用飞书中控绑定的 owner。
 * - 其余机器人由用户在设置 › 飞书添加:凭证交给 lark-cli 配置档(app_secret 只经 stdin 交给 lark-cli),
 *   璇玑只记 app_id / 配置档名 / 名称头像缓存 / 接收人。
 * - open_id 按应用区分:每个机器人都要单独知道「你是谁」——配置档里有用户登录身份的直接取;
 *   否则用 6 位绑定码,在飞书单聊里发 /bind。
 * - 机器人列表与默认机器人存 meta 独立键,不进可被前端整体回写的 prefs(同 lark.owner 的先例)。
 */
import type { Storage } from '../../storage/db.js';
import {
  LARK_PROFILE,
  addProfile,
  botInfo,
  consumeFor,
  listProfiles,
  removeProfile,
  sendCardAs,
  sendMarkdownAs,
  userOpenId,
  type BotInfo,
  type CliProfile,
  type Consumer,
  type LarkRecipient,
  type LarkResult,
  type SentMessage,
} from '../../adapters/lark-cli.js';
import { reminderCard, type ReminderLevel } from './cards.js';

/** 飞书中控那个机器人在列表里的固定 id */
export const CENTER_BOT_ID = 'xuanji';
/** 任务「不通过飞书通知」 */
export const NOTIFY_NONE = 'none';

const BOTS_KEY = 'lark.notifyBots';
const DEFAULT_KEY = 'lark.notifyDefault';
/** 已移除机器人的名字(id → name):任务详情要写出「所选机器人「X」已移除」 */
const GONE_KEY = 'lark.notifyGone';
/** 「璇玑」的名称 / 头像 / app_id 缓存 */
const CENTER_CACHE_KEY = 'lark.notifyCenter';
const OWNER_KEY = 'lark.owner';
const CENTER_CACHE_TTL_MS = 24 * 3_600_000;
const BIND_TTL_SEC = 600;

interface Recipient {
  openId: string;
  chatId?: string;
  /** cli = 取自 lark-cli 配置档的用户登录身份;bind = 绑定码 */
  source: 'cli' | 'bind';
  boundAt: number;
}

export interface StoredBot {
  /** = app_id */
  id: string;
  appId: string;
  profile: string;
  name: string;
  avatar: string | null;
  /** 配置档是否由璇玑创建:是则移除机器人时一并删除;复用用户已有的配置档则不碰 */
  ownsProfile: boolean;
  recipient?: Recipient;
  addedAt: number;
}

export interface NotifyBotView {
  id: string;
  appId: string;
  name: string;
  avatar: string | null;
  /** 飞书中控那个(不可移除) */
  center: boolean;
  isDefault: boolean;
  /** 配置档由璇玑创建(移除机器人时一并删除);复用用户已有配置档为 false */
  managedProfile: boolean;
  /** 已知接收人,可以私聊 */
  ready: boolean;
  recipient?: { openId: string; source: 'center' | 'cli' | 'bind' };
  binding?: { code: string; expiresAt: number };
  bindError?: string;
  testError?: string;
}

export interface NotifyBotsList {
  bots: NotifyBotView[];
  defaultId: string;
  /** 已移除机器人的名字:前端据此写「所选机器人「X」已移除」 */
  gone: Record<string, string>;
}

/** 发送目标:配置档 + 接收人 */
export interface NotifyTarget {
  id: string;
  name: string;
  profile: string;
  recipient: LarkRecipient | null;
}

export type ResolvedNotify =
  | { kind: 'none' }
  | { kind: 'bot'; target: NotifyTarget; fallbackFrom?: { id: string; name: string } };

export type VerifyError = 'secret' | 'nobot' | 'dup' | 'empty' | 'needSecret' | 'other';
export type VerifyResult =
  | { ok: true; appId: string; name: string; avatar: string | null; reused: boolean; profile: string }
  | { ok: false; code: VerifyError; error: string };

/** adapter 依赖(测试注入假实现) */
export interface NotifyDeps {
  botInfo: (profile?: string) => Promise<LarkResult<BotInfo>>;
  listProfiles: () => Promise<CliProfile[]>;
  addProfile: (name: string, appId: string, secret: string) => Promise<LarkResult>;
  removeProfile: (name: string) => Promise<LarkResult>;
  userOpenId: (profile: string) => Promise<string | null>;
  sendCardAs: (profile: string, to: LarkRecipient, card: object) => Promise<LarkResult<SentMessage>>;
  sendMarkdownAs: (profile: string, chatId: string, md: string) => Promise<LarkResult<SentMessage>>;
  consumeFor: typeof consumeFor;
}

const realDeps: NotifyDeps = { botInfo, listProfiles, addProfile, removeProfile, userOpenId, sendCardAs, sendMarkdownAs, consumeFor };

const VERIFY_MSG: Record<VerifyError, string> = {
  secret: 'app_secret 不正确:飞书拒绝签发 tenant_access_token(app_id 与 app_secret 不匹配)。到开发者后台「凭证与基础信息」重新复制后再试。',
  nobot: '这个应用没有开启机器人能力,读不到机器人信息,也无法私聊你。到开发者后台「添加应用能力 › 机器人」启用并发布新版本后再试。',
  dup: '这个应用已在列表里了。',
  empty: 'app_id 与 app_secret 都要填。',
  needSecret: '这个应用还没在 lark-cli 中配置,需要填 app_secret。',
  other: '',
};

/** bot/v3/info 失败的分类:凭证类(app 不存在 / 密钥不对)→ secret;提到机器人能力 → nobot */
export function classifyVerifyError(r: LarkResult): VerifyError {
  const msg = `${r.errorType ?? ''} ${r.error ?? ''}`;
  if (/invalid_client|secret|does not exist|app_id|appid|20002|20048|10014/i.test(msg)) return 'secret';
  if (/bot|机器人|ability|capabilit/i.test(msg)) return 'nobot';
  return 'other';
}

function readJson<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getMeta(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export class NotifyBotService {
  /** 验证通过、还没点「添加」的:appId → 配置档信息 */
  private pending = new Map<string, { profile: string; owns: boolean; name: string; avatar: string | null }>();
  private binds = new Map<string, { code: string; expiresAt: number; consumer: Consumer }>();
  private bindErrors = new Map<string, string>();
  private testErrors = new Map<string, string>();

  constructor(
    private storage: Storage,
    private deps: NotifyDeps = realDeps,
  ) {}

  // ---------- 存储 ----------

  stored(): StoredBot[] {
    const v = readJson<StoredBot[]>(this.storage, BOTS_KEY, []);
    return Array.isArray(v) ? v.filter((b) => b && typeof b.id === 'string' && b.id !== CENTER_BOT_ID) : [];
  }

  private save(bots: StoredBot[]) {
    this.storage.setMeta(BOTS_KEY, JSON.stringify(bots));
  }

  private gone(): Record<string, string> {
    const g = readJson<Record<string, string>>(this.storage, GONE_KEY, {});
    return g && typeof g === 'object' ? g : {};
  }

  defaultId(): string {
    const d = this.storage.getMeta(DEFAULT_KEY);
    return d && (d === CENTER_BOT_ID || this.stored().some((b) => b.id === d)) ? d : CENTER_BOT_ID;
  }

  private owner(): { openId: string; chatId?: string } | null {
    const o = readJson<{ openId?: string; chatId?: string } | null>(this.storage, OWNER_KEY, null);
    return o?.openId ? { openId: o.openId, chatId: o.chatId || undefined } : null;
  }

  private center(): { name: string; avatar: string | null; appId: string; at: number } {
    const c = readJson<{ name?: string; avatar?: string | null; appId?: string; at?: number } | null>(this.storage, CENTER_CACHE_KEY, null);
    return { name: c?.name || '璇玑', avatar: c?.avatar ?? null, appId: c?.appId ?? '', at: c?.at ?? 0 };
  }

  /** 「璇玑」名称头像:缓存一天;读不到就用上次的(或默认名) */
  private async refreshCenter(force = false) {
    const c = this.center();
    if (!force && c.at && Date.now() - c.at < CENTER_CACHE_TTL_MS && c.appId) return;
    const [info, profiles] = await Promise.all([this.deps.botInfo(LARK_PROFILE), this.deps.listProfiles().catch(() => [])]);
    const appId = profiles.find((p) => p.name === LARK_PROFILE)?.appId ?? c.appId;
    if (!info.ok || !info.data) {
      if (appId !== c.appId) this.storage.setMeta(CENTER_CACHE_KEY, JSON.stringify({ ...c, appId }));
      return;
    }
    this.storage.setMeta(
      CENTER_CACHE_KEY,
      JSON.stringify({ name: info.data.app_name || c.name, avatar: info.data.avatar_url || null, appId, at: Date.now() }),
    );
  }

  // ---------- 列表 ----------

  async list(): Promise<NotifyBotsList> {
    await this.refreshCenter().catch(() => {});
    return this.snapshot();
  }

  /** 不触网的列表(定时任务列表与运行时解析用) */
  snapshot(): NotifyBotsList {
    const def = this.defaultId();
    const c = this.center();
    const owner = this.owner();
    const view = (id: string): Pick<NotifyBotView, 'binding' | 'bindError' | 'testError'> => {
      const b = this.binds.get(id);
      return {
        ...(b && b.expiresAt > Date.now() ? { binding: { code: b.code, expiresAt: b.expiresAt } } : {}),
        ...(this.bindErrors.has(id) ? { bindError: this.bindErrors.get(id) } : {}),
        ...(this.testErrors.has(id) ? { testError: this.testErrors.get(id) } : {}),
      };
    };
    const bots: NotifyBotView[] = [
      {
        id: CENTER_BOT_ID,
        appId: c.appId,
        name: c.name,
        avatar: c.avatar,
        center: true,
        managedProfile: false,
        isDefault: def === CENTER_BOT_ID,
        ready: !!owner,
        ...(owner ? { recipient: { openId: owner.openId, source: 'center' as const } } : {}),
        ...view(CENTER_BOT_ID),
      },
      ...this.stored().map((b) => ({
        id: b.id,
        appId: b.appId,
        name: b.name,
        avatar: b.avatar,
        center: false,
        managedProfile: b.ownsProfile,
        isDefault: def === b.id,
        ready: !!b.recipient,
        ...(b.recipient ? { recipient: { openId: b.recipient.openId, source: b.recipient.source } } : {}),
        ...view(b.id),
      })),
    ];
    return { bots, defaultId: def, gone: this.gone() };
  }

  // ---------- 解析(运行时) ----------

  private target(id: string): NotifyTarget | null {
    if (id === CENTER_BOT_ID) {
      const owner = this.owner();
      return { id, name: this.center().name, profile: LARK_PROFILE, recipient: owner ? { chatId: owner.chatId, openId: owner.openId } : null };
    }
    const b = this.stored().find((x) => x.id === id);
    if (!b) return null;
    return {
      id,
      name: b.name,
      profile: b.profile,
      recipient: b.recipient ? { chatId: b.recipient.chatId, openId: b.recipient.openId } : null,
    };
  }

  /** 任务的 notify_bot → 实际发送目标。'none' 不发;所选机器人已移除 → 回落当前默认 */
  resolve(notifyBot: string | null | undefined): ResolvedNotify {
    if (!notifyBot || notifyBot === NOTIFY_NONE) return { kind: 'none' };
    const t = this.target(notifyBot);
    if (t) return { kind: 'bot', target: t };
    const fallback = this.target(this.defaultId()) ?? this.target(CENTER_BOT_ID)!;
    return { kind: 'bot', target: fallback, fallbackFrom: { id: notifyBot, name: this.gone()[notifyBot] ?? notifyBot } };
  }

  /** 经某个目标发一张提醒卡 */
  async send(target: NotifyTarget, title: string, level: ReminderLevel, markdown: string): Promise<LarkResult<SentMessage>> {
    if (!target.recipient) return { ok: false, error: `机器人「${target.name}」还没有绑定接收人,到璇玑设置 › 飞书 › 通知机器人里绑定` };
    return this.deps.sendCardAs(target.profile, target.recipient, reminderCard(title, level, markdown));
  }

  // ---------- 添加 / 移除 ----------

  async verify(appIdIn: string, secretIn?: string): Promise<VerifyResult> {
    const appId = appIdIn.trim();
    const secret = (secretIn ?? '').trim();
    const fail = (code: VerifyError, error?: string): VerifyResult => ({ ok: false, code, error: error || VERIFY_MSG[code] });
    if (!appId) return fail('empty');
    if (!/^cli_[A-Za-z0-9]+$/.test(appId)) return fail('other', 'app_id 格式不对,应形如 cli_a1b2c3…(开发者后台「凭证与基础信息」)');
    await this.refreshCenter().catch(() => {});
    if (this.center().appId === appId || this.stored().some((b) => b.appId === appId)) return fail('dup');

    const profiles = await this.deps.listProfiles();
    const existing = profiles.find((p) => p.appId === appId);
    let profile: string;
    let owns = false;
    if (existing) {
      profile = existing.name;
      // 上次验证通过但没添加、留下来的那份仍算璇玑建的
      owns = this.pending.get(appId)?.owns ?? false;
    } else {
      if (!secret) return fail('needSecret');
      profile = appId;
      const r = await this.deps.addProfile(profile, appId, secret);
      if (!r.ok) return fail('other', `lark-cli 保存凭证失败:${r.error ?? '未知错误'}`);
      owns = true;
    }
    const info = await this.deps.botInfo(profile);
    const status = info.data?.activate_status;
    const bad: VerifyError | null = !info.ok || !info.data ? classifyVerifyError(info) : status !== undefined && status !== 2 ? 'nobot' : null;
    if (bad) {
      if (owns) {
        await this.deps.removeProfile(profile).catch(() => {});
        this.pending.delete(appId);
      }
      return fail(bad, bad === 'other' ? `读取机器人信息失败:${info.error ?? '未知错误'}` : undefined);
    }
    const name = info.data!.app_name || appId;
    const avatar = info.data!.avatar_url || null;
    this.pending.set(appId, { profile, owns, name, avatar });
    return { ok: true, appId, name, avatar, reused: !!existing && !owns, profile };
  }

  /** 验证后没添加(取消 / 重新填写):删掉为它新建的配置档 */
  async discard(appId: string) {
    const p = this.pending.get(appId);
    if (!p) return;
    this.pending.delete(appId);
    if (p.owns) await this.deps.removeProfile(p.profile).catch(() => {});
  }

  async add(appId: string): Promise<NotifyBotView> {
    const p = this.pending.get(appId);
    if (!p) throw new Error('请先验证');
    if (this.stored().some((b) => b.appId === appId)) throw new Error(VERIFY_MSG.dup);
    // 配置档里登录过用户身份的,直接用它当接收人,不需要绑定
    const openId = await this.deps.userOpenId(p.profile).catch(() => null);
    const bot: StoredBot = {
      id: appId,
      appId,
      profile: p.profile,
      name: p.name,
      avatar: p.avatar,
      ownsProfile: p.owns,
      ...(openId ? { recipient: { openId, source: 'cli' as const, boundAt: Date.now() } } : {}),
      addedAt: Date.now(),
    };
    this.save([...this.stored(), bot]);
    this.pending.delete(appId);
    const g = this.gone();
    if (g[appId]) {
      delete g[appId];
      this.storage.setMeta(GONE_KEY, JSON.stringify(g));
    }
    return this.snapshot().bots.find((b) => b.id === appId)!;
  }

  async remove(id: string): Promise<void> {
    if (id === CENTER_BOT_ID) throw new Error('「璇玑」与飞书中控是同一个应用,不能移除');
    const bots = this.stored();
    const b = bots.find((x) => x.id === id);
    if (!b) throw new Error('机器人不存在');
    this.stopBind(id);
    this.save(bots.filter((x) => x.id !== id));
    if (this.storage.getMeta(DEFAULT_KEY) === id) this.storage.setMeta(DEFAULT_KEY, CENTER_BOT_ID);
    this.storage.setMeta(GONE_KEY, JSON.stringify({ ...this.gone(), [id]: b.name }));
    this.testErrors.delete(id);
    this.bindErrors.delete(id);
    if (b.ownsProfile) await this.deps.removeProfile(b.profile).catch(() => {});
  }

  setDefault(id: string) {
    const v = this.snapshot().bots.find((b) => b.id === id);
    if (!v) throw new Error('机器人不存在');
    if (!v.ready) throw new Error('绑定接收人后才能设为默认');
    this.storage.setMeta(DEFAULT_KEY, id);
  }

  async test(id: string): Promise<{ ok: boolean; error?: string; messageId?: string }> {
    const t = this.target(id);
    if (!t) return { ok: false, error: '机器人不存在' };
    const r = await this.send(t, '璇玑测试消息', 'info', `这是一条测试消息:定时任务需要提醒你时,会经「${t.name}」像这样私聊你。`);
    if (r.ok) this.testErrors.delete(id);
    else this.testErrors.set(id, r.error ?? '未知错误');
    return r.ok ? { ok: true, messageId: r.data?.message_id } : { ok: false, error: r.error };
  }

  // ---------- 绑定接收人 ----------

  /** 生成 6 位绑定码,临时消费该机器人的消息事件 10 分钟,收到单聊 `/bind 码` 即记下发送人 */
  startBind(id: string): { code: string; expiresAt: number } {
    if (id === CENTER_BOT_ID) throw new Error('「璇玑」的接收人在上方「白名单」绑定');
    const b = this.stored().find((x) => x.id === id);
    if (!b) throw new Error('机器人不存在');
    this.stopBind(id);
    this.bindErrors.delete(id);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = Date.now() + BIND_TTL_SEC * 1000;
    let finished = false;
    const consumer = this.deps.consumeFor(
      b.profile,
      'im.message.receive_v1',
      BIND_TTL_SEC,
      (e) => {
        if (finished) return;
        const cur = this.binds.get(id);
        if (!cur || cur.code !== code) return;
        if (e.chat_type !== 'p2p') return;
        const m = /^\/bind\s+(\d{6})$/.exec(String(e.content ?? '').trim());
        if (!m || m[1] !== code) return;
        const openId = String(e.sender_id ?? '');
        const chatId = String(e.chat_id ?? '');
        if (!openId) return;
        finished = true;
        this.bindRecipient(id, { openId, chatId: chatId || undefined, source: 'bind', boundAt: Date.now() });
        this.stopBind(id);
        if (chatId) void this.deps.sendMarkdownAs(b.profile, chatId, '绑定成功。之后璇玑的定时任务需要提醒你时,会经这个机器人私聊你。').catch(() => {});
      },
      (error) => {
        const cur = this.binds.get(id);
        if (!cur || cur.code !== code) return;
        this.binds.delete(id);
        if (!finished) this.bindErrors.set(id, error ? `绑定失败:${error}` : '绑定码已过期,重新点「绑定」');
      },
    );
    this.binds.set(id, { code, expiresAt, consumer });
    return { code, expiresAt };
  }

  bindState(id: string): { ready: boolean; binding?: { code: string; expiresAt: number }; error?: string } {
    const v = this.snapshot().bots.find((b) => b.id === id);
    if (!v) throw new Error('机器人不存在');
    return { ready: v.ready, ...(v.binding ? { binding: v.binding } : {}), ...(v.bindError ? { error: v.bindError } : {}) };
  }

  private bindRecipient(id: string, r: Recipient) {
    this.save(this.stored().map((b) => (b.id === id ? { ...b, recipient: r } : b)));
  }

  private stopBind(id: string) {
    const b = this.binds.get(id);
    if (!b) return;
    this.binds.delete(id);
    b.consumer.stop();
  }

  shutdown() {
    for (const id of [...this.binds.keys()]) this.stopBind(id);
  }
}
