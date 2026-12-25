import { describe, expect, it } from 'vitest';
import { resumableModel } from '../src/services/resume-defaults.js';

const row = (value: string, resolvedModel?: string) => ({ value, resolvedModel, displayName: value, description: '' });
const CAT = [row('default', 'claude-opus-5-6'), row('opus', 'claude-opus-5-6'), row('sonnet', 'claude-sonnet-5-6'), row('claude-opus-5-5', 'claude-opus-5-5'), row('fable', 'claude-fable-5-2[1m]')];

describe('resumableModel:续接沿用原模型', () => {
  it('目录里有就用真实 id,落在 default 行也不返回 default', () => {
    expect(resumableModel(CAT, 'claude-opus-5-6')).toBe('claude-opus-5-6');
    expect(resumableModel(CAT, 'claude-opus-5-5')).toBe('claude-opus-5-5');
  });
  it('转录不带 [1m] 后缀,仍对得上目录里的 1M 行', () => {
    expect(resumableModel(CAT, 'claude-fable-5-2')).toBe('claude-fable-5-2[1m]');
  });
  it('已下线或缺失的模型不硬传', () => {
    expect(resumableModel(CAT, 'claude-opus-4-1')).toBeUndefined();
    expect(resumableModel(CAT, undefined)).toBeUndefined();
    expect(resumableModel([], 'claude-opus-5-6')).toBeUndefined();
  });
});
