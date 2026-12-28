/**
 * Claude 登录状态 —— 包装 `claude auth status`(只读)。
 * 到期时间直接取 CLI 给出的 loginExpiresAt,不读钥匙串:token 不经过璇玑,凭据格式变了也不受影响。
 * 输出里的邮箱、组织等账号信息在这里就丢掉,不往上层传。
 */
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ExecFn } from './plugins-cli.js';

const defaultExec: ExecFn = promisify(execFile) as unknown as ExecFn;

export interface ClaudeAuth {
  loggedIn: boolean;
  /** 登录到期时刻(ms);CLI 没给(旧版本 / API key)时为 null */
  expiresAt: number | null;
  /** 展示用登录方式,如「claude.ai · Max 20x」 */
  method: string | null;
}

/** 读不到(命令失败 / 输出不是预期 JSON)返回 null,与「未登录」区分开 */
export async function readClaudeAuth(claudeDir: string, exec: ExecFn = defaultExec): Promise<ClaudeAuth | null> {
  const env = { ...process.env };
  if (path.resolve(claudeDir) !== path.join(os.homedir(), '.claude')) env.CLAUDE_CONFIG_DIR = claudeDir;
  let stdout = '';
  try {
    stdout = (await exec('claude', ['auth', 'status'], { timeout: 15_000, env })).stdout;
  } catch (e) {
    // 未登录时 CLI 以非 0 退出,JSON 仍在 stdout 上
    stdout = (e as { stdout?: string }).stdout ?? '';
  }
  return parseClaudeAuth(stdout);
}

export function parseClaudeAuth(stdout: string): ClaudeAuth | null {
  let d: Record<string, unknown> | null;
  try {
    d = JSON.parse(stdout) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  if (typeof d?.loggedIn !== 'boolean') return null;
  const t = typeof d.loginExpiresAt === 'string' ? Date.parse(d.loginExpiresAt) : NaN;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const plan = str(d.planTier) ?? str(d.subscriptionType);
  const planLabel = plan && plan.charAt(0).toUpperCase() + plan.slice(1).replaceAll('_', ' ');
  return {
    loggedIn: d.loggedIn,
    expiresAt: Number.isFinite(t) ? t : null,
    method: [str(d.authMethod), planLabel].filter(Boolean).join(' · ') || null,
  };
}
