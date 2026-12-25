import { EFFORT_LEVELS } from '@/lib/effort';

/**
 * 思考深度标签:强度格 + 档位名,颜色随档位由冷到暖(DESIGN.md「思考深度色阶」)。
 * level 决定颜色与格数;text 缺省同 level,「自动(medium)」这类文字与档位不同名时单独给。
 */
export function EffortLabel({ level, text, prefix }: { level: string | null; text?: string; prefix?: boolean }) {
  const n = (EFFORT_LEVELS as readonly string[]).indexOf(level ?? '') + 1;
  return (
    <span className="xj-ef" data-lv={n ? level : undefined}>
      {prefix && <span>思考</span>}
      <span className="xj-ef-bars" aria-hidden="true">
        {EFFORT_LEVELS.map((l, i) => (
          <i key={l} className={i < n ? 'on' : undefined} />
        ))}
      </span>
      <span className="xj-ef-v">{text ?? level ?? '—'}</span>
    </span>
  );
}
