// ============================================================
// components/CategoryBadge.tsx — бейдж категории доступа (FAN / BACKSTAGE / ...)
// Цвета как у браслетов: FAN — красный, BACKSTAGE — зелёный, TABLE — оранжевый.
// ============================================================
export const CATEGORY_COLORS: Record<string, string> = {
  FAN: '#E11D2E',
  BACKSTAGE: '#4CB82B',
  TABLE: '#F97316',
  YBC: '#E11D2E',
};

export const normCategory = (v: unknown): string => (typeof v === 'string' ? v.trim().toUpperCase() : '');

export default function CategoryBadge({ category, size = 'sm' }: { category?: string | null; size?: 'sm' | 'xs' }) {
  const c = normCategory(category);
  if (!c) return null;
  const color = CATEGORY_COLORS[c] || '#71717a';
  return (
    <span
      className={`shrink-0 inline-flex items-center font-black text-white rounded-md tracking-wide ${size === 'xs' ? 'text-[9px] px-1.5 py-0.5' : 'text-[10px] px-2 py-0.5'}`}
      style={{ backgroundColor: color }}
    >
      {c}
    </span>
  );
}
