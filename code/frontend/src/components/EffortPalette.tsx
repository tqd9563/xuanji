/**
 * 思考深度弹窗(⌘E / 无参数的 /effort):与 ⌘M 模型弹窗同款外观,但只有五六行,不设搜索框,
 * 数字键直接选定。再按一次触发键即关闭。
 */
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { AUTO_EFFORT, EFFORT_DESC, EFFORT_LEVELS, effortByDigit } from '@/lib/effort';
import { matchKey } from '@/lib/keymap';
import { EffortLabel } from './EffortLabel';

export function EffortPalette({
  value,
  options,
  autoLevel,
  note,
  toggleKey,
  onPick,
  onClose,
}: {
  value: string | null;
  options: readonly string[];
  /** 「自动」当前落到哪一档 */
  autoLevel: string;
  /** 底部说明:这次选择的作用范围 */
  note: string;
  toggleKey: string;
  onPick: (v: string) => void;
  onClose: () => void;
}) {
  const [sel, setSel] = useState(() => Math.max(0, options.indexOf(value ?? '')));
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => boxRef.current?.focus(), []);

  // capture + stopImmediatePropagation:与 WdPalette 同理,不让 Esc/↑↓/数字键漏给派发页的 document 级监听
  const stateRef = useRef({ options, sel, toggleKey, onPick, onClose });
  stateRef.current = { options, sel, toggleKey, onPick, onClose };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      const len = s.options.length;
      const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
      const digit = plain ? effortByDigit(e.key, s.options) : undefined;
      if (e.key === 'Escape' || matchKey(e, s.toggleKey)) s.onClose();
      else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) setSel((c) => (c + 1) % len);
      else if (e.key === 'ArrowUp' || e.key === 'Tab') setSel((c) => (c - 1 + len) % len);
      else if (e.key === 'Enter') s.onPick(s.options[s.sel]!);
      else if (digit) s.onPick(digit);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div className="confirm-mask" onClick={onClose}>
      <div
        ref={boxRef}
        tabIndex={-1}
        className="rp-box wd-box xj-ef-box"
        role="dialog"
        aria-modal="true"
        aria-label="切换思考深度"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rp-head">
          切换思考深度
          <span className="rp-hint">↑↓ 选择 · {options.includes(AUTO_EFFORT) ? 0 : 1}–5 直选 · Enter 切换 · Esc 关闭</span>
        </div>
        <div className="rp-list">
          {options.map((o, i) => (
            <button
              key={o}
              className={cn('rp-item', i === sel && 'sel')}
              tabIndex={-1}
              // 不用 onMouseEnter:弹窗在静止的鼠标下方弹出也会触发,选中框会从当前档跳走,Enter 就选错了
              onMouseMove={(e) => (e.movementX || e.movementY) && setSel(i)}
              onClick={() => onPick(o)}
            >
              <span className="xj-ef-key">{o === AUTO_EFFORT ? 0 : (EFFORT_LEVELS as readonly string[]).indexOf(o) + 1}</span>
              {o === AUTO_EFFORT ? <EffortLabel level={autoLevel} text={`自动(${autoLevel})`} /> : <EffortLabel level={o} />}
              <span className="xj-ef-d">{EFFORT_DESC[o]}</span>
              {o === value && <span className="rp-meta wd-cur">当前</span>}
            </button>
          ))}
        </div>
        <div className="xj-ef-foot">{note}</div>
      </div>
    </div>
  );
}
