import type { FindingKind } from '../../core/types';
import { usePalette } from '../theme';

/** Status marks. Always shown next to a word, never alone. */
export function KindIcon({ kind, size = 16 }: { kind: FindingKind | 'unevaluated'; size?: number }) {
  const theme = usePalette();
  const s = size;
  switch (kind) {
    case 'discrepancy':
      // A "not equal" sign: the drawing does not equal the data.
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <rect x="0.5" y="0.5" width="15" height="15" rx="3.5" fill={theme.oxblood} />
          <path d="M4 6.2h8M4 9.8h8M10.2 3.6 5.8 12.4" stroke={theme.onStatus} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'consider':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M8 1.4 14.6 8 8 14.6 1.4 8Z" fill="none" stroke={theme.ochre} strokeWidth="1.6" strokeLinejoin="round" />
          <circle cx="8" cy="8" r="1.7" fill={theme.ochre} />
        </svg>
      );
    case 'note':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="6.6" fill="none" stroke={theme.slate} strokeWidth="1.5" />
          <path d="M8 7.2v4" stroke={theme.slate} strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="8" cy="4.9" r="1" fill={theme.slate} />
        </svg>
      );
    case 'pass':
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="6.6" fill="none" stroke={theme.forest} strokeWidth="1.5" />
          <path d="m5 8.2 2 2 4-4.4" fill="none" stroke={theme.forest} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg width={s} height={s} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <circle cx="8" cy="8" r="6.6" fill="none" stroke={theme.slate} strokeWidth="1.5" strokeDasharray="2.4 2" />
        </svg>
      );
  }
}

export const KIND_WORD: Record<FindingKind | 'unevaluated', string> = {
  discrepancy: 'Discrepancy',
  consider: 'Consider',
  note: 'Note',
  pass: 'Consistent',
  unevaluated: 'Not evaluated',
};

/**
 * The PlotProof mark: two bars of different heights and, beside them, a
 * measuring bracket. Drawn, then checked.
 */
export function Logo({ size = 22 }: { size?: number }) {
  const theme = usePalette();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="2.5" y="10" width="5" height="11" rx="1.2" fill={theme.data} />
      <rect x="9.5" y="4" width="5" height="17" rx="1.2" fill={theme.data} />
      <path d="M18.5 4v17M17 4h3M17 21h3" stroke={theme.ink} strokeWidth="1.5" strokeLinecap="round" />
      <path d="M1.5 21.5h14" stroke={theme.ink} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
