import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODEL,
  defaultEffortOf,
  findModel,
  looksLikeModelId,
  modelDetail,
  modelLabel,
  normalizeModelValue,
  olderModels,
  primaryModels,
  toSdkModel,
  badgeOf,
  type ModelOption,
} from './models';

/**
 * 模型目录的值域约定(lib/models.ts):选项值是目录行的 value(别名),持久化的旧值可能是
 * 升级前的完整 id,得能反查回目录行;目录里没有但长得像完整 id 的当手输值保留 —— 这是
 * 「目录只列 CLI 想展示的几行,200K opus 之类仍可用」的旁路。
 */
const CAT: ModelOption[] = [
  { value: 'default', resolvedModel: 'claude-opus-5-5[1m]', displayName: 'Default (recommended)', description: 'Opus 5.5 1M' },
  { value: 'opus[1m]', resolvedModel: 'claude-opus-5-5[1m]', displayName: 'Opus (1M context)', description: '' },
  { value: 'claude-fable-5-1[1m]', resolvedModel: 'claude-fable-5-1', displayName: 'Fable', description: '' },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-5', displayName: 'Sonnet', description: '' },
];

describe('findModel / normalizeModelValue', () => {
  it('按 value、resolvedModel、显示名(不分大小写)都能命中同一行', () => {
    expect(findModel(CAT, 'sonnet')?.value).toBe('sonnet');
    expect(findModel(CAT, 'claude-sonnet-5')?.value).toBe('sonnet');
    expect(findModel(CAT, 'Fable')?.value).toBe('claude-fable-5-1[1m]');
    expect(findModel(CAT, 'claude-fable-5-1')?.value).toBe('claude-fable-5-1[1m]');
  });

  it('升级前存的完整 id 命中新目录行时归一成别名,之后跟着 CLI 升级走', () => {
    expect(normalizeModelValue(CAT, 'claude-sonnet-5')).toBe('sonnet');
    // 同一真实 id 被多行解析到时取第一行(default 排最前 = CLI 的推荐)
    expect(normalizeModelValue(CAT, 'claude-opus-5-5[1m]')).toBe('default');
  });

  it('不在目录但长得像完整 id → 原样保留(手输旁路);其余 → null 让调用方回落默认', () => {
    expect(normalizeModelValue(CAT, 'claude-opus-5[1m]')).toBe('claude-opus-5[1m]');
    expect(normalizeModelValue(CAT, 'claude-opus-5')).toBe('claude-opus-5');
    expect(normalizeModelValue(CAT, 'gpt-5')).toBeNull();
    expect(normalizeModelValue(CAT, '(默认)')).toBeNull();
    expect(normalizeModelValue(CAT, '')).toBeNull();
    expect(normalizeModelValue(CAT, undefined)).toBeNull();
  });

  it('looksLikeModelId 只认 claude- 前缀,可带 [1m]', () => {
    expect(looksLikeModelId('claude-opus-5[1m]')).toBe(true);
    expect(looksLikeModelId('claude-haiku-4-5-20251001')).toBe(true);
    expect(looksLikeModelId('opus')).toBe(false);
    expect(looksLikeModelId('claude-opus-5 x')).toBe(false);
  });
});

describe('展示与下发', () => {
  it('default 行不传 model 给 SDK,其余原样', () => {
    expect(toSdkModel(DEFAULT_MODEL)).toBeUndefined();
    expect(toSdkModel('opus[1m]')).toBe('opus[1m]');
    expect(toSdkModel('claude-opus-5')).toBe('claude-opus-5');
  });

  it('左列显示名、右列真实 id;手输值两列都是它自己', () => {
    expect(modelLabel(CAT, 'opus[1m]')).toBe('Opus (1M context)');
    expect(modelDetail(CAT, 'opus[1m]')).toBe('claude-opus-5-5[1m]');
    expect(modelLabel(CAT, 'claude-opus-5')).toBe('claude-opus-5');
    expect(modelDetail(CAT, 'claude-opus-5')).toBe('claude-opus-5');
  });

  it('「自动」思考档:解析到 opus 的行(含 default 别名与手输 id)→ low,其余不下发', () => {
    expect(defaultEffortOf(CAT, 'default')).toBe('low');
    expect(defaultEffortOf(CAT, 'opus[1m]')).toBe('low');
    expect(defaultEffortOf(CAT, 'claude-opus-5')).toBe('low');
    expect(defaultEffortOf(CAT, 'sonnet')).toBeUndefined();
    expect(defaultEffortOf(CAT, 'claude-fable-5-1[1m]')).toBeUndefined();
  });
});

describe('primaryModels / olderModels(旧版本收起)', () => {
  const row = (value: string, resolvedModel: string): ModelOption => ({ value, resolvedModel, displayName: value, description: '' });
  // CLI 2.1.321 supportedModels() 真实目录(2026-11-10 探测)
  const NEW = [
    row('default', 'claude-opus-5-5'),
    row('opus', 'claude-opus-5-5'),
    row('fable', 'claude-fable-5-2'),
    row('sonnet', 'claude-sonnet-5-5'),
    row('haiku', 'claude-haiku-5-5'),
    row('claude-fable-5-1', 'claude-fable-5-1'),
    row('claude-haiku-4-5-20251001', 'claude-haiku-4-5-20251001'),
    row('claude-sonnet-5', 'claude-sonnet-5'),
    row('claude-opus-5', 'claude-opus-5'),
    row('claude-fable-5', 'claude-fable-5'),
    row('claude-opus-4-8', 'claude-opus-4-8'),
    row('claude-opus-4-7', 'claude-opus-4-7'),
    row('claude-opus-4-6', 'claude-opus-4-6'),
    row('claude-sonnet-4-6', 'claude-sonnet-4-6'),
  ];
  // CLI 2.1.280 目录:fable 家族没有别名行,只有完整 id 行
  const OLD = [
    row('default', 'claude-opus-5-5[1m]'),
    row('opus[1m]', 'claude-opus-5-5[1m]'),
    row('claude-fable-5-1[1m]', 'claude-fable-5-1'),
    row('sonnet', 'claude-sonnet-5'),
    row('haiku', 'claude-haiku-4-5-20251001'),
  ];

  it('同家族已有别名行时,完整 id 行收进旧版本', () => {
    expect(primaryModels(NEW).map((m) => m.value)).toEqual(['default', 'opus', 'fable', 'sonnet', 'haiku']);
    expect(olderModels(NEW).map((m) => m.value)).toEqual(NEW.slice(5).map((m) => m.value));
  });

  // CLI 2.1.354 真实目录(2026-12-22 探测):换代后上一代钉死行紧跟在别名行下面
  const GEN = [
    row('default', 'claude-opus-5-5'),
    row('opus', 'claude-opus-5-6'),
    row('claude-opus-5-5', 'claude-opus-5-5'),
    row('fable', 'claude-fable-5-2'),
    row('sonnet', 'claude-sonnet-5-6'),
    row('claude-sonnet-5-5', 'claude-sonnet-5-5'),
    row('haiku', 'claude-haiku-5-5'),
    row('claude-fable-5-1', 'claude-fable-5-1'),
    row('claude-haiku-4-5-20251001', 'claude-haiku-4-5-20251001'),
    row('claude-sonnet-5', 'claude-sonnet-5'),
    row('claude-opus-5', 'claude-opus-5'),
  ];

  it('紧跟同家族别名行的「上一代」照常显示,沿用 CLI 原序;其余旧版本仍只在搜索里', () => {
    expect(primaryModels(GEN).map((m) => m.value)).toEqual([
      'default', 'opus', 'claude-opus-5-5', 'fable', 'sonnet', 'claude-sonnet-5-5', 'haiku',
    ]);
    expect(olderModels(GEN).map((m) => m.value)).toEqual(['claude-fable-5-1', 'claude-haiku-4-5-20251001', 'claude-sonnet-5', 'claude-opus-5']);
  });

  it('紧跟的是别家族的别名行(haiku 后面的 claude-fable-5-1)不算上一代', () => {
    expect(primaryModels(NEW).some((m) => m.value === 'claude-fable-5-1')).toBe(false);
  });

  it('家族没有别名行时,完整 id 行是唯一入口,照常显示', () => {
    expect(primaryModels(OLD).map((m) => m.value)).toEqual(OLD.map((m) => m.value));
    expect(olderModels(OLD)).toEqual([]);
  });
});

describe('badgeOf(new / latest 角标)', () => {
  const cat: ModelOption[] = [
    { value: 'default', resolvedModel: 'claude-opus-5-6', displayName: 'Default', description: '' },
    { value: 'opus[1m]', resolvedModel: 'claude-opus-5-6[1m]', displayName: 'Opus 5.6 (1M)', description: '' },
    { value: 'claude-opus-5-5', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' },
  ];
  const badges = { 'claude-opus-5-6': 'new' as const };

  it('按真实 id 去掉 [1m] 匹配;default 行哪怕指向新模型也不挂', () => {
    expect(badgeOf(cat, badges, 'opus[1m]')).toBe('new');
    expect(badgeOf(cat, badges, 'default')).toBeUndefined();
    expect(badgeOf(cat, badges, 'claude-opus-5-5')).toBeUndefined();
  });

  it('不在目录里的手输 id 按自身匹配', () => {
    expect(badgeOf(cat, badges, 'claude-opus-5-6')).toBe('new');
  });
});
