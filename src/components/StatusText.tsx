import type { ParamSource, VerdictStatus } from '../types/mosfet';

export function VerdictText({ status, compact = false }: { status: VerdictStatus; compact?: boolean }) {
  const map: Record<VerdictStatus, { glyph: string; label: string; cls: string }> = {
    PASS: { glyph: '✓', label: 'PASS', cls: 'text-emerald-700' },
    WARN: { glyph: '▲', label: 'WARN', cls: 'text-amber-700' },
    FAIL: { glyph: '✕', label: 'FAIL', cls: 'text-red-700' },
    'N/A': { glyph: '—', label: 'N/A', cls: 'text-slate-500' },
  };
  const info = map[status] || map['N/A'];
  return (
    <span className={`inline-flex items-center gap-1 font-mono font-semibold whitespace-nowrap ${compact ? 'text-[11px]' : 'text-xs'} ${info.cls}`}>
      <span aria-hidden="true">{info.glyph}</span>
      <span>{info.label}</span>
    </span>
  );
}

export function SourceText({ src }: { src: ParamSource }) {
  if (src === 'orig') {
    return <span className="font-medium text-xs text-emerald-700 whitespace-nowrap">规格书原值</span>;
  }
  if (src === 'derived') {
    return <span className="font-medium text-xs text-amber-700 whitespace-nowrap">自动推算</span>;
  }
  return <span className="font-semibold text-xs text-red-700 whitespace-nowrap">关键缺失</span>;
}

export function fmtNum(n: number | null | undefined, digits = 3): string {
  return typeof n === 'number' && Number.isFinite(n) ? n.toFixed(digits) : '—';
}
