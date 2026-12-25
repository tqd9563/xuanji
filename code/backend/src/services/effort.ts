import type { EffortLevel } from '@anthropic-ai/claude-agent-sdk';

const EFFORT_LEVELS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max'];

/** 外部输入(WS 消息 / REST body / 转录字段)转 EffortLevel:非法值一律当未指定,不让脏值传进 SDK */
export function parseEffort(v: unknown): EffortLevel | undefined {
  return typeof v === 'string' && EFFORT_LEVELS.includes(v) ? (v as EffortLevel) : undefined;
}
