import { formatRatio } from '../../core/format';
import { usePalette } from '../theme';

interface Props {
  drawnRatio: number;
  dataRatio: number;
  shortLabel: string;
  longLabel: string;
  width?: number;
}

/**
 * Compares two ratios on one scale: how many times longer the longest bar is
 * drawn than the shortest, and how many times larger its value is. The unit
 * tick marks the length of the shortest bar.
 */
export function ProportionGauge({ drawnRatio, dataRatio, shortLabel, longLabel, width = 360 }: Props) {
  const theme = usePalette();
  const labelW = 92;
  const valueW = 54;
  const inner = width - labelW - valueW;
  const maxRatio = Math.max(drawnRatio, dataRatio, 1);
  const unit = Math.max(3, inner / maxRatio);
  const rows = [
    { label: 'As drawn', ratio: drawnRatio, fill: theme.data },
    { label: 'In the data', ratio: dataRatio, fill: theme.graphite },
  ];
  const rowH = 26;
  const height = rows.length * rowH + 30;
  const desc = `${longLabel} is drawn ${formatRatio(drawnRatio)} times as long as ${shortLabel}; its value is ${formatRatio(dataRatio)} times as large.`;
  return (
    <figure className="gauge">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={desc} fontFamily={theme.font}>
        {rows.map((r, i) => {
          const y0 = i * rowH + 6;
          const len = Math.min(inner, r.ratio * unit);
          return (
            <g key={r.label}>
              <text x={0} y={y0 + 10} fontSize={12} fill={theme.graphite} fontWeight={600}>
                {r.label}
              </text>
              <rect x={labelW} y={y0 + 2} width={len} height={10} rx={2} fill={r.fill} />
              <text x={labelW + inner + 8} y={y0 + 11} fontSize={13} fill={theme.ink} fontWeight={650} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatRatio(r.ratio)}×
              </text>
            </g>
          );
        })}
        <line x1={labelW + unit} x2={labelW + unit} y1={2} y2={rows.length * rowH + 4} stroke={theme.ink} strokeWidth={1} />
        <text x={labelW + unit} y={rows.length * rowH + 20} fontSize={11} fill={theme.slate} textAnchor={unit < 40 ? 'start' : 'middle'}>
          1× = {shortLabel}
        </text>
      </svg>
      <figcaption className="visually-hidden">{desc}</figcaption>
    </figure>
  );
}
