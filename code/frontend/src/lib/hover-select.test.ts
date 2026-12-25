import { describe, expect, it, vi } from 'vitest';
import { onHoverMove } from './hover-select';

/** 源码守卫走 import.meta.glob:前端 tsconfig 不含 node 类型 */
const palettes = import.meta.glob('../components/*Palette.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('弹窗悬停选中', () => {
  it('指针没动不改选中,动了才改', () => {
    const f = vi.fn();
    onHoverMove(f)({ movementX: 0, movementY: 0 });
    expect(f).not.toHaveBeenCalled();
    onHoverMove(f)({ movementX: 0, movementY: 1 });
    expect(f).toHaveBeenCalledOnce();
  });

  it('所有 *Palette 组件都不用 onMouseEnter 改选中', () => {
    expect(Object.keys(palettes).length).toBeGreaterThanOrEqual(4);
    for (const [f, src] of Object.entries(palettes)) expect(/onMouseEnter=/.test(src), f).toBe(false);
  });
});
