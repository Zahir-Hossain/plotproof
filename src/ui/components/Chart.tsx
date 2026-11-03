import { useMemo, useState, type Ref } from 'react';
import { scaleBand, scaleLinear, scaleLog, scalePoint, scaleUtc } from 'd3-scale';
import { line as d3line } from 'd3-shape';
import { format as d3format } from 'd3-format';
import { ticksFor } from '../../core/model';
import { formatValue } from '../../core/format';
import { maxOf, minOf } from '../../core/stats/descriptive';
import type { ChartModel, Mark } from '../../core/types';
import { usePalette } from '../theme';
import { useAnimatedPair, usePrefersReducedMotion } from '../lib/hooks';

export interface ChartMeta {
  yLabel: string;
  yUnit: string;
  xLabel: string;
}

export interface ChartProps {
  model: ChartModel;
  meta: ChartMeta;
  width: number;
  height: number;
  /** Keys to emphasize; everything else is dimmed. null means no emphasis. */
  highlight: ReadonlySet<string> | null;
  /** PlotProof's own overlay: gaps, flags, off axis markers. */
  annotations: boolean;
  label: string;
  idPrefix: string;
  svgRef?: Ref<SVGSVGElement>;
}

const MARGIN = { top: 36, right: 20, bottom: 44 };
const BAR_MAX = 28;
const FONT_SIZE = 12;

function tickFormat(domain: [number, number], log: boolean): (v: number) => string {
  const span = Math.abs(domain[1] - domain[0]);
  if (log) return (v) => (v >= 1e4 ? d3format('.2~s')(v) : d3format(',~g')(v));
  if (Math.max(Math.abs(domain[0]), Math.abs(domain[1])) >= 1e5) return d3format('.3~s');
  if (span >= 10) return d3format(',~f');
  if (span >= 1) return d3format(',.1~f');
  return d3format(',.3~r');
}

/** Deterministic jitter in [-1, 1] from a row index. */
function jitter(row: number): number {
  let h = (row + 1) * 2654435761;
  h = (h ^ (h >>> 16)) >>> 0;
  return ((h % 1000) / 1000) * 2 - 1;
}

function barPath(x: number, w: number, y0: number, y1: number): string {
  // Rounded at the data end (y1), square at the baseline (y0).
  const h = Math.abs(y1 - y0);
  const r = Math.min(4, w / 2, h);
  if (h < 0.5) return '';
  if (y1 < y0) {
    return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, Math.max(1, maxChars - 1)) + '…';
}

function describeMark(m: Mark, model: ChartModel, unit: string): string[] {
  const v = `${formatValue(m.value)}${unit ? ` ${unit}` : ''}`;
  const lines = [v, m.label];
  if (model.spec.aggregate !== 'count') lines.push(`${model.spec.aggregate} of ${m.stats.n} ${m.stats.n === 1 ? 'value' : 'values'}`);
  if (m.interval) lines.push(`interval ${formatValue(m.interval[0])} to ${formatValue(m.interval[1])}`);
  if (m.visibility !== 'visible') lines.push(m.visibility === 'nonpositive-log' ? 'not drawn: not positive' : 'beyond the axis range');
  if (m.flagged) lines.push('flagged: departs from neighbours');
  return lines;
}

export function Chart({ model, meta, width, height, highlight, annotations, label, idPrefix, svgRef }: ChartProps) {
  const theme = usePalette();
  const reduced = usePrefersReducedMotion();
  const spec = model.spec;
  const isLog = spec.yScale === 'log';
  const domain = useAnimatedPair(model.yDomain, isLog, reduced);
  const [active, setActive] = useState<number | null>(null);

  const fmt = useMemo(() => tickFormat(model.yDomain, isLog), [model.yDomain, isLog]);
  const ticks = useMemo(() => ticksFor(spec, domain), [spec, domain]);
  const tickLabels = ticks.map(fmt);
  const left = Math.max(44, Math.max(0, ...tickLabels.map((t) => t.length)) * 7.4 + 18);
  const innerW = Math.max(140, width - left - MARGIN.right);
  const innerH = Math.max(120, height - MARGIN.top - MARGIN.bottom);

  const y = isLog
    ? scaleLog().domain(domain).range([innerH, 0])
    : scaleLinear().domain(domain).range([innerH, 0]);
  const yc = (v: number) => {
    const lo = Math.min(domain[0], domain[1]);
    const hi = Math.max(domain[0], domain[1]);
    return y(Math.min(Math.max(v, lo), hi));
  };

  const marks = model.marks;
  const positional = spec.kind === 'line' && model.xType !== 'category';
  const dim = (key: string) => (highlight && !highlight.has(key) ? 0.28 : 1);

  // X positioning.
  let xOf: (m: Mark, i: number) => number;
  let band = 0;
  let xTicks: { x: number; label: string }[];
  if (spec.kind === 'line') {
    if (positional) {
      const xs = marks.map((m) => m.x as number);
      const lo = minOf(xs);
      const hi = maxOf(xs);
      if (model.xType === 'date') {
        const sx = scaleUtc().domain([new Date(lo), new Date(hi === lo ? lo + 1 : hi)]).range([0, innerW]);
        xOf = (m) => sx(new Date(m.x as number));
        const tf = sx.tickFormat(Math.max(2, Math.floor(innerW / 90)));
        xTicks = sx.ticks(Math.max(2, Math.floor(innerW / 90))).map((d) => ({ x: sx(d), label: tf(d) }));
      } else {
        const sx = scaleLinear().domain([lo, hi === lo ? lo + 1 : hi]).range([0, innerW]);
        xOf = (m) => sx(m.x as number);
        xTicks = sx.ticks(Math.max(2, Math.floor(innerW / 80))).map((v) => ({ x: sx(v), label: d3format('~g')(v) }));
      }
    } else {
      const sx = scalePoint<string>().domain(marks.map((m) => m.key)).range([0, innerW]).padding(0.5);
      xOf = (m) => sx(m.key) ?? 0;
      xTicks = marks.map((m) => ({ x: sx(m.key) ?? 0, label: m.label }));
    }
  } else {
    const sx = scaleBand<string>().domain(marks.map((m) => m.key)).range([0, innerW]).paddingInner(0.3).paddingOuter(0.2);
    band = sx.bandwidth();
    xOf = (m) => (sx(m.key) ?? 0) + band / 2;
    // Labels may use the padding between bands as well.
    const maxChars = Math.max(3, Math.floor((sx.step() * 0.94) / 6.6));
    xTicks = marks.map((m) => ({ x: (sx(m.key) ?? 0) + band / 2, label: truncate(m.label, maxChars) }));
  }

  const barW = Math.min(BAR_MAX, Math.max(4, band * 0.5));
  const anchorValue =
    spec.kind === 'bar' ? (isLog ? domain[0] : Math.min(Math.max(0, domain[0]), domain[1])) : null;
  const showValueLabels = spec.kind !== 'line' && marks.length <= 10 && band >= 34;
  const yTitle = `${meta.yLabel}${meta.yUnit ? ` (${meta.yUnit})` : ''}${spec.aggregate !== 'mean' || spec.kind === 'line' ? '' : ', mean'}`;
  const clipId = `${idPrefix}-clip`;

  const linePath = useMemo(() => {
    if (spec.kind !== 'line') return [];
    const gen = d3line<Mark>()
      .x((m) => xOf(m, 0))
      .y((m) => y(m.value));
    return model.segments.map((seg) => gen(seg.map((i) => marks[i]!).filter((m) => m.visibility !== 'nonpositive-log')) ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, domain[0], domain[1], innerW, innerH]);

  // Pointer interaction: nearest mark along x.
  const positions = marks.map((m, i) => xOf(m, i));
  const onPointer = (clientX: number, rect: DOMRect) => {
    const px = clientX - rect.left - left;
    let best = -1;
    let dist = Infinity;
    positions.forEach((p, i) => {
      const d = Math.abs(p - px);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    const limit = spec.kind === 'line' ? Infinity : band / 2 + 6;
    setActive(best >= 0 && dist <= limit ? best : null);
  };
  const activeMark = active !== null ? marks[active] : undefined;
  const tooltipLines = activeMark ? describeMark(activeMark, model, meta.yUnit) : [];

  const summary = `${label}. ${spec.kind === 'bar' ? 'Bar chart' : spec.kind === 'dot' ? 'Dot chart' : 'Line chart'} of ${meta.yLabel} by ${meta.xLabel}, ${marks.length} ${marks.length === 1 ? 'mark' : 'marks'}, value axis from ${formatValue(model.yDomain[0])} to ${formatValue(model.yDomain[1])}${isLog ? ', logarithmic' : ''}. Use the left and right arrow keys to read values.`;

  return (
    <div className="chart" style={{ position: 'relative', width }}>
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label={summary}
        tabIndex={0}
        fontFamily={theme.font}
        onPointerMove={(e) => onPointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const step = e.key === 'ArrowRight' ? 1 : -1;
            setActive((a) => (a === null ? (step > 0 ? 0 : marks.length - 1) : Math.min(marks.length - 1, Math.max(0, a + step))));
          }
          if (e.key === 'Escape') setActive(null);
        }}
        style={{ display: 'block', outline: 'none' }}
      >
        <rect x={0} y={0} width={width} height={height} fill={theme.surface} />
        <defs>
          <clipPath id={clipId}>
            <rect x={0} y={-1} width={innerW} height={innerH + 2} />
          </clipPath>
        </defs>
        <text x={left} y={16} fontSize={FONT_SIZE} fontWeight={600} fill={theme.graphite}>
          {yTitle}
        </text>
        <g transform={`translate(${left},${MARGIN.top})`}>
          {/* Grid and value axis */}
          {ticks.map((t, i) => (
            <g key={`t${t}`}>
              <line x1={0} x2={innerW} y1={y(t)} y2={y(t)} stroke={theme.rule} strokeWidth={1} shapeRendering="crispEdges" />
              <text x={-10} y={y(t)} dy="0.32em" textAnchor="end" fontSize={FONT_SIZE} fill={theme.slate} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {tickLabels[i]}
              </text>
            </g>
          ))}

          {/* Missing periods (PlotProof overlay) */}
          {annotations &&
            spec.kind === 'line' &&
            model.gaps.map((g) => {
              const a = marks[g.after];
              const b = marks[g.after + 1];
              if (!a || !b) return null;
              const x0 = xOf(a, g.after);
              const x1 = xOf(b, g.after + 1);
              return (
                <g key={`gap${g.after}`}>
                  <rect x={x0} y={0} width={Math.max(1, x1 - x0)} height={innerH} fill={theme.gapWash} />
                  {x1 - x0 > 44 && (
                    <text x={(x0 + x1) / 2} y={12} textAnchor="middle" fontSize={11} fill={theme.slate}>
                      No data
                    </text>
                  )}
                </g>
              );
            })}

          <g clipPath={`url(#${clipId})`}>
            {/* Bars */}
            {spec.kind === 'bar' &&
              anchorValue !== null &&
              marks.map((m, i) => {
                if (m.visibility === 'nonpositive-log' || !Number.isFinite(m.value)) return null;
                const cx = xOf(m, i);
                return (
                  <path
                    key={m.key}
                    d={barPath(cx - barW / 2, barW, yc(anchorValue), yc(m.value))}
                    fill={theme.data}
                    opacity={dim(m.key) * (active === null || active === i ? 1 : 0.82)}
                    data-emphasis="1"
                  />
                );
              })}

            {/* Observations */}
            {spec.showObservations &&
              spec.kind !== 'line' &&
              marks.flatMap((m, i) => {
                const cx = xOf(m, i);
                const spread = Math.min(band * 0.32, barW / 2 + 10);
                return [...m.observations, ...m.excluded].map((o) => {
                  if (isLog && !(o.y > 0)) return null;
                  const excluded = m.excluded.includes(o);
                  return (
                    <circle
                      key={`${m.key}-${o.row}`}
                      cx={cx + jitter(o.row) * spread}
                      cy={y(o.y)}
                      r={2.6}
                      fill={excluded ? 'none' : theme.graphite}
                      fillOpacity={0.5}
                      stroke={o.flagged && annotations ? theme.ochre : excluded ? theme.slate : 'none'}
                      strokeWidth={o.flagged && annotations ? 1.6 : 1}
                      opacity={dim(m.key)}
                      data-emphasis="1"
                    />
                  );
                });
              })}

            {/* Intervals */}
            {marks.map((m, i) => {
              if (!m.interval) return null;
              const cx = xOf(m, i);
              const [lo, hi] = m.interval;
              if (isLog && !(lo > 0)) return null;
              return (
                <g key={`ci${m.key}`} stroke={theme.ink} strokeWidth={1.5} opacity={dim(m.key)} data-emphasis="1">
                  <line x1={cx} x2={cx} y1={yc(lo)} y2={yc(hi)} />
                  <line x1={cx - 5} x2={cx + 5} y1={yc(lo)} y2={yc(lo)} />
                  <line x1={cx - 5} x2={cx + 5} y1={yc(hi)} y2={yc(hi)} />
                </g>
              );
            })}

            {/* Dots */}
            {spec.kind === 'dot' &&
              marks.map((m, i) =>
                m.visibility === 'visible' ? (
                  <circle key={m.key} cx={xOf(m, i)} cy={y(m.value)} r={5.5} fill={theme.data} stroke={theme.surface} strokeWidth={2} opacity={dim(m.key)} data-emphasis="1" />
                ) : null,
              )}

            {/* Line */}
            {spec.kind === 'line' && (
              <g opacity={highlight ? 0.55 : 1} data-emphasis="1">
                {linePath.map((d, i) => (
                  <path key={i} d={d} fill="none" stroke={theme.data} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                ))}
              </g>
            )}
            {spec.kind === 'line' &&
              model.segments
                .filter((s) => s.length === 1)
                .map((s) => {
                  const m = marks[s[0]!]!;
                  return <circle key={`iso${m.key}`} cx={xOf(m, s[0]!)} cy={y(m.value)} r={3.5} fill={theme.data} stroke={theme.surface} strokeWidth={1.5} />;
                })}
            {spec.kind === 'line' &&
              highlight &&
              marks.map((m, i) =>
                highlight.has(m.key) ? <circle key={`hl${m.key}`} cx={xOf(m, i)} cy={y(m.value)} r={4.5} fill={theme.data} stroke={theme.surface} strokeWidth={2} /> : null,
              )}
            {spec.kind === 'line' &&
              annotations &&
              marks.map((m, i) =>
                m.flagged ? <circle key={`fl${m.key}`} cx={xOf(m, i)} cy={y(m.value)} r={7} fill="none" stroke={theme.ochre} strokeWidth={2} /> : null,
              )}
          </g>

          {/* Baseline for bars, drawn where the bars start */}
          {spec.kind === 'bar' && anchorValue !== null && (
            <line x1={0} x2={innerW} y1={yc(anchorValue)} y2={yc(anchorValue)} stroke={theme.graphite} strokeWidth={1} shapeRendering="crispEdges" />
          )}

          {/* Value labels on bar caps and above dots */}
          {showValueLabels &&
            marks.map((m, i) => {
              // Marks the axis cannot show get the off axis marker instead of a label.
              if (m.visibility === 'nonpositive-log' || m.visibility === 'outside-low' || m.visibility === 'outside-high') return null;
              if (!Number.isFinite(m.value)) return null;
              const top = m.interval ? Math.max(m.interval[1], m.value) : m.value;
              // Labels may sit in the margin above the plot, never on top of the axis title.
              const yy = Math.max(-MARGIN.top + 26, yc(top) - (m.interval ? 9 : 7));
              const below = spec.kind === 'bar' && anchorValue !== null && m.value < anchorValue;
              return (
                <text
                  key={`v${m.key}`}
                  x={xOf(m, i)}
                  y={below ? yc(m.value) + 14 : yy}
                  textAnchor="middle"
                  fontSize={FONT_SIZE}
                  fill={theme.graphite}
                  opacity={dim(m.key)}
                  data-emphasis="1"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatValue(m.value)}
                </text>
              );
            })}

          {/* Marks the axis cannot show (PlotProof overlay) */}
          {annotations &&
            marks.map((m, i) => {
              if (m.visibility === 'visible') return null;
              const up = m.visibility === 'outside-high' || m.visibility === 'clipped-high';
              const cx = xOf(m, i);
              const yy = up ? -6 : innerH + 6;
              const d = up ? `M${cx - 5},${yy + 4}L${cx},${yy - 4}L${cx + 5},${yy + 4}Z` : `M${cx - 5},${yy - 4}L${cx},${yy + 4}L${cx + 5},${yy - 4}Z`;
              return <path key={`off${m.key}`} d={d} fill={theme.oxblood} />;
            })}

          {/* Category or time axis */}
          {xTicks.map((t, i) => (
            <text key={`x${i}`} x={t.x} y={innerH + 20} textAnchor="middle" fontSize={FONT_SIZE} fill={theme.graphite}>
              {t.label}
            </text>
          ))}
          {spec.kind !== 'bar' && (
            <line x1={0} x2={innerW} y1={innerH} y2={innerH} stroke={theme.ruleStrong} strokeWidth={1} shapeRendering="crispEdges" />
          )}

          {/* Active mark crosshair */}
          {activeMark && spec.kind === 'line' && (
            <g pointerEvents="none">
              <line x1={positions[active!]} x2={positions[active!]} y1={0} y2={innerH} stroke={theme.slate} strokeWidth={1} />
              <circle cx={positions[active!]} cy={yc(activeMark.value)} r={4.5} fill={theme.data} stroke={theme.surface} strokeWidth={2} />
            </g>
          )}
          {activeMark && spec.kind !== 'line' && (
            <rect
              x={positions[active!]! - band / 2}
              y={0}
              width={band}
              height={innerH}
              fill={theme.ink}
              fillOpacity={0.035}
              pointerEvents="none"
            />
          )}
        </g>
      </svg>
      <div className="chart-live" aria-live="polite">
        {activeMark ? tooltipLines.join(', ') : ''}
      </div>
      {activeMark && (
        <div
          className="tooltip"
          style={{
            left: Math.min(Math.max(8, left + positions[active!]! + 12), width - 190),
            top: Math.max(4, MARGIN.top + yc(activeMark.value) - 30),
          }}
          aria-hidden="true"
        >
          <strong>{tooltipLines[0]}</strong>
          {tooltipLines.slice(1).map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      )}
    </div>
  );
}
