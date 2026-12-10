import { scaleLinear, scaleLog } from 'd3-scale';
import { extent, mean, median, medianAbsoluteDeviation, standardDeviation, sum } from './stats/descriptive';
import { normalQuantile } from './stats/distributions';
import { meanInterval } from './stats/intervals';
import { MIN_OBSERVATIONS_FOR_OUTLIERS, MODIFIED_Z_THRESHOLD, modifiedZScores } from './stats/robust';
import { formatDate } from './format';
import type {
  ChartModel,
  ChartSpec,
  ColumnProfile,
  Dataset,
  Gap,
  Mark,
  MarkStats,
  MarkVisibility,
  Observation,
  Regularity,
  RowAccounting,
  SpreadEstimate,
  UndrawnGroup,
} from './types';

export class SpecError extends Error {}

function column(dataset: Dataset, name: string): ColumnProfile {
  const c = dataset.columns.find((col) => col.name === name);
  if (!c) throw new SpecError(`There is no column named "${name}".`);
  return c;
}

function computeStats(values: number[]): MarkStats {
  const n = values.length;
  const ci = meanInterval(values);
  const sd = n >= 2 ? standardDeviation(values) : Number.NaN;
  return {
    n,
    mean: n > 0 ? mean(values) : Number.NaN,
    median: n > 0 ? median(values) : Number.NaN,
    sd,
    se: n >= 2 ? sd / Math.sqrt(n) : Number.NaN,
    sum: sum(values),
    ciLower: ci ? ci.lower : null,
    ciUpper: ci ? ci.upper : null,
  };
}

export function aggregateValue(stats: MarkStats, aggregate: ChartSpec['aggregate']): number {
  switch (aggregate) {
    case 'mean':
      return stats.mean;
    case 'median':
      return stats.median;
    case 'sum':
      return stats.sum;
    case 'count':
      return stats.n;
  }
}

function intervalFor(stats: MarkStats, spec: ChartSpec): [number, number] | null {
  if (spec.aggregate !== 'mean' || stats.n < 2) return null;
  switch (spec.interval) {
    case 'none':
      return null;
    case 'ci95':
      return stats.ciLower === null || stats.ciUpper === null ? null : [stats.ciLower, stats.ciUpper];
    case 'sd':
      return [stats.mean - stats.sd, stats.mean + stats.sd];
    case 'se':
      return [stats.mean - stats.se, stats.mean + stats.se];
  }
}

function labelFor(x: string | number, col: ColumnProfile): string {
  if (typeof x === 'string') return x;
  if (col.type === 'date') return formatDate(x, col.dateGranularity ?? 'day');
  return String(x);
}

interface Group {
  x: string | number;
  firstRow: number;
  observations: Observation[];
}

/** Monthly index used for calendar month arithmetic. */
function monthIndex(ms: number): number {
  const d = new Date(ms);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

function medianOf(xs: number[]): number {
  return median(xs);
}

/** Is this timestamp the last day of its own month? */
function isMonthEnd(ms: number): boolean {
  const d = new Date(ms);
  return d.getUTCDate() === new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

/**
 * Infer whether x positions follow a regular step, so that missing positions
 * can be counted. The step is the median spacing. The series counts as regular
 * when at least 80% of spacings are whole multiples of the step and at least
 * half equal it exactly. Returns null when spacing is irregular or there are
 * too few points to tell.
 */
export function detectRegularity(positions: number[], col: ColumnProfile): Regularity | null {
  if (positions.length < 3) return null;
  if (col.type === 'date') {
    const days = positions.map((p) => new Date(p).getUTCDate());
    const sameDay = days.every((d) => d === days[0]);
    const dayDiffs = positions.slice(1).map((p, i) => Math.round((p - positions[i]!) / 86_400_000));
    const medianDays = medianOf(dayDiffs);
    // Month ends are a regular monthly series even though the day of the month
    // changes: 31 Jan, 29 Feb, 31 Mar is one calendar month apart each time.
    // Requiring an identical day number rejected them, and the day branch below
    // then found no whole-number step and reported the series as irregular --
    // a claim about the data where only a claim about the detector was earned.
    // Month-end series are standard in finance and hydrology.
    const allMonthEnd = positions.every(isMonthEnd);
    if (col.dateGranularity === 'month' || ((sameDay || allMonthEnd) && medianDays >= 28 && medianDays <= 31)) {
      const idx = positions.map(monthIndex);
      const diffs = idx.slice(1).map((m, i) => m - idx[i]!);
      const step = medianOf(diffs);
      if (!(step >= 1) || !Number.isInteger(step)) return null;
      const multiples = diffs.filter((d) => d % step === 0).length / diffs.length;
      const exact = diffs.filter((d) => d === step).length / diffs.length;
      if (multiples < 0.8 || exact < 0.5) return null;
      if (step === 12) return { unit: 'year', step: 1, label: 'year' };
      return { unit: 'month', step, label: step === 1 ? 'month' : `${step} months` };
    }
    if (!(medianDays >= 1) || !Number.isInteger(medianDays)) return null;
    const exact = dayDiffs.filter((d) => d === medianDays).length / dayDiffs.length;
    const multiples = dayDiffs.filter((d) => d % medianDays === 0).length / dayDiffs.length;
    if (multiples < 0.8 || exact < 0.5) return null;
    if (medianDays === 1) return { unit: 'day', step: 1, label: 'day' };
    if (medianDays === 7) return { unit: 'day', step: 7, label: 'week' };
    return { unit: 'day', step: medianDays, label: `${medianDays} days` };
  }
  const diffs = positions.slice(1).map((p, i) => p - positions[i]!);
  const step = medianOf(diffs);
  if (!(step > 0)) return null;
  const multiples = diffs.filter((d) => {
    const k = Math.round(d / step);
    return k >= 1 && Math.abs(d - k * step) <= 1e-9 * Math.max(1, Math.abs(step) * k);
  });
  if (multiples.length / diffs.length < 0.8) return null;
  if (diffs.filter((d) => Math.abs(d - step) <= 1e-9 * Math.max(1, step)).length / diffs.length < 0.5) return null;
  return { unit: 'number', step, label: `step of ${step}` };
}

function stepsBetween(a: number, b: number, reg: Regularity): number {
  if (reg.unit === 'month') return Math.round((monthIndex(b) - monthIndex(a)) / reg.step);
  if (reg.unit === 'year') return Math.round((monthIndex(b) - monthIndex(a)) / 12);
  if (reg.unit === 'day') return Math.round((b - a) / 86_400_000 / reg.step);
  return Math.round((b - a) / reg.step);
}

function positionAt(a: number, k: number, reg: Regularity): number {
  if (reg.unit === 'month' || reg.unit === 'year') {
    const d = new Date(a);
    const months = reg.unit === 'year' ? 12 * k : reg.step * k;
    // Day-of-month has to be clamped to the target month's length. Adding one
    // month to 31 March with `Date.UTC(..., 2 + 1, 31)` gives 1 May, so a
    // month-end series reported its missing April as "1 May" and then named May
    // twice. The series's own day number is kept where the month is long
    // enough, and a month-end series stays on month ends.
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + months;
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const sourceLast = new Date(Date.UTC(y, d.getUTCMonth() + 1, 0)).getUTCDate();
    const day = d.getUTCDate() === sourceLast ? lastDay : Math.min(d.getUTCDate(), lastDay);
    return Date.UTC(y, m, day);
  }
  if (reg.unit === 'day') return a + k * reg.step * 86_400_000;
  return a + k * reg.step;
}

function computeGaps(marks: Mark[], reg: Regularity | null, col: ColumnProfile, missingYPositions: Set<number>): Gap[] {
  if (!reg) return [];
  const gaps: Gap[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const a = marks[i]!.x as number;
    const b = marks[i + 1]!.x as number;
    const steps = stepsBetween(a, b, reg);
    if (steps <= 1) continue;
    const missingCount = steps - 1;
    const labels: string[] = [];
    let explicit = 0;
    for (let k = 1; k <= missingCount; k++) {
      const p = positionAt(a, k, reg);
      if (missingYPositions.has(p)) explicit++;
      if (labels.length < 6) labels.push(labelFor(p, col));
    }
    gaps.push({
      after: i,
      missingCount,
      missingLabels: labels,
      firstLabel: labelFor(positionAt(a, 1, reg), col),
      lastLabel: labelFor(positionAt(a, missingCount, reg), col),
      explicitMissing: explicit,
    });
  }
  return gaps;
}

/**
 * Threshold for flagging a point in a series of n points: the Iglewicz and
 * Hoaglin value 3.5, raised for long series so that the chance of any false
 * flag in Gaussian noise stays near 5% (a Bonferroni style adjustment,
 * z at 1 - 0.025 / n). For n up to about 100 it is 3.5.
 */
export function spikeThreshold(n: number): number {
  return Math.max(MODIFIED_Z_THRESHOLD, normalQuantile(1 - 0.025 / Math.max(1, n)));
}

/**
 * Scores for line points that depart from their neighbours. Each point's
 * residual is its distance from the median of up to two neighbours on each
 * side. The residuals are scaled by the larger of two robust noise estimates:
 * the MAD of the residuals, and the MAD of successive differences divided by
 * the square root of 2. The second keeps smooth, noise free series (model
 * output, for example) from flagging their own curvature.
 */
export function spikeScores(values: number[]): number[] {
  if (values.length < 7) return values.map(() => 0);
  const residuals = values.map((v, i) => {
    const neighbours: number[] = [];
    for (let k = i - 2; k <= i + 2; k++) {
      if (k !== i && k >= 0 && k < values.length) neighbours.push(values[k]!);
    }
    return v - median(neighbours);
  });
  const diffs = values.slice(1).map((v, i) => v - values[i]!);
  const centre = median(residuals);
  const scale = Math.max(1.4826 * medianAbsoluteDeviation(residuals), (1.4826 * medianAbsoluteDeviation(diffs)) / Math.SQRT2);
  if (!(scale > 0)) return values.map(() => 0);
  return residuals.map((r) => (r - centre) / scale);
}

interface DomainResult {
  domain: [number, number];
  auto: [number, number];
  issues: string[];
}

function computeDomain(spec: ChartSpec, extentValues: number[]): DomainResult {
  const issues: string[] = [];
  const isLog = spec.yScale === 'log';
  const usable = isLog ? extentValues.filter((v) => v > 0) : extentValues;
  const ext = extent(usable);
  let lo = ext ? ext[0] : isLog ? 1 : 0;
  let hi = ext ? ext[1] : isLog ? 10 : 1;
  let auto: [number, number];
  if (isLog) {
    // Bars need a floor below the smallest value, or the smallest bar has no length.
    if (spec.kind === 'bar') lo /= 1.0001;
    if (lo === hi) {
      lo /= 10;
      hi *= 10;
    }
    const nice = scaleLog().domain([lo, hi]).nice().domain();
    auto = [nice[0]!, nice[1]!];
  } else {
    if (spec.kind === 'bar') {
      lo = Math.min(0, lo);
      hi = Math.max(0, hi);
    }
    if (lo === hi) {
      const pad = lo === 0 ? 1 : Math.abs(lo) * 0.1;
      lo -= pad;
      hi += pad;
    }
    const nice = scaleLinear().domain([lo, hi]).nice(6).domain();
    auto = [nice[0]!, nice[1]!];
  }

  let min = spec.yMin ?? auto[0];
  let max = spec.yMax ?? auto[1];
  if (isLog && spec.yMin !== null && !(spec.yMin > 0)) {
    issues.push('A logarithmic axis cannot start at zero or below; the automatic floor is used instead.');
    min = auto[0];
  }
  if (isLog && spec.yMax !== null && !(spec.yMax > 0)) {
    issues.push('A logarithmic axis needs a positive maximum; the automatic maximum is used instead.');
    max = auto[1];
  }
  if (!(max > min)) {
    issues.push('The axis maximum must be greater than the minimum; the automatic range is used instead.');
    [min, max] = auto;
  }
  return { domain: [min, max], auto, issues };
}

function visibilityOf(v: number, spec: ChartSpec, domain: [number, number], anchor: number | null): MarkVisibility {
  const [dmin, dmax] = domain;
  if (spec.yScale === 'log' && !(v > 0)) return 'nonpositive-log';
  if (spec.kind === 'bar' && anchor !== null) {
    if (v > dmax) return anchor < dmax ? 'clipped-high' : 'outside-high';
    if (v < dmin) return anchor > dmin ? 'clipped-low' : 'outside-low';
    return 'visible';
  }
  if (v > dmax) return 'outside-high';
  if (v < dmin) return 'outside-low';
  return 'visible';
}

export function ticksFor(spec: ChartSpec, domain: [number, number]): number[] {
  if (spec.yScale === 'log') {
    const s = scaleLog().domain(domain);
    const all = s.ticks();
    const decades = all.filter((t) => Math.abs(Math.log10(t) - Math.round(Math.log10(t))) < 1e-9);
    return decades.length >= 2 ? decades : all;
  }
  return scaleLinear().domain(domain).ticks(6);
}

/**
 * Turn a dataset and a chart specification into the exact set of values,
 * intervals, axis range and geometry that will be drawn. Every check runs on
 * this model, so findings describe the chart as actually rendered.
 */
/**
 * `factor` converts the file's numbers into the display unit (1 when no
 * conversion is requested). It is applied to every value before anything else,
 * so summaries, intervals, flags and the axis are all in the display unit.
 */
export function buildModel(dataset: Dataset, spec: ChartSpec, factor = 1): ChartModel {
  if (!(factor > 0) || !Number.isFinite(factor)) throw new SpecError('A unit conversion factor must be a positive number.');
  const xCol = column(dataset, spec.x);
  const yCol = column(dataset, spec.y);
  if (yCol.type !== 'number') throw new SpecError(`"${spec.y}" does not contain numbers, so it cannot go on the value axis.`);
  const unparseableY = new Set(yCol.unparseableRows);

  const rows: RowAccounting = {
    total: dataset.rowCount,
    used: 0,
    missingX: 0,
    missingY: 0,
    unparseableY: 0,
    excludedOutliers: 0,
  };
  const groups = new Map<string, Group>();
  const missingYPositions = new Set<number>();
  // Rows with a usable x and an unusable y, tallied by group. A group whose
  // every row is unusable never enters `groups` at all, so without this it
  // vanishes from the model with no record that the file mentioned it.
  const unusableByGroup = new Map<string, { label: string; rows: number; firstRow: number }>();
  for (let r = 0; r < dataset.rowCount; r++) {
    const x = xCol.values[r];
    const y = yCol.values[r];
    if (x === null || x === undefined) {
      rows.missingX++;
      continue;
    }
    if (y === null || y === undefined || typeof y !== 'number') {
      if (unparseableY.has(r)) rows.unparseableY++;
      else rows.missingY++;
      if (typeof x === 'number') missingYPositions.add(x);
      const uKey = String(x);
      const u = unusableByGroup.get(uKey) ?? { label: labelFor(x, xCol), rows: 0, firstRow: r };
      u.rows++;
      unusableByGroup.set(uKey, u);
      continue;
    }
    const key = String(x);
    let g = groups.get(key);
    if (!g) {
      g = { x, firstRow: r, observations: [] };
      groups.set(key, g);
    }
    g.observations.push({ row: r, y: factor === 1 ? y : y * factor, score: 0, flagged: false });
  }

  const isLine = spec.kind === 'line';
  const positional = isLine && xCol.type !== 'category';
  let marks: Mark[] = [...groups.values()].map((g) => {
    let spreadEstimate: SpreadEstimate | null = null;
    if (!isLine && g.observations.length >= MIN_OBSERVATIONS_FOR_OUTLIERS) {
      const { scores, method, spread } = modifiedZScores(g.observations.map((o) => o.y));
      spreadEstimate = { method, value: spread };
      g.observations.forEach((o, i) => {
        o.score = scores[i]!;
        o.flagged = Math.abs(o.score) > MODIFIED_Z_THRESHOLD;
      });
    }
    const excluded = spec.outliers === 'exclude' ? g.observations.filter((o) => o.flagged) : [];
    const kept = spec.outliers === 'exclude' ? g.observations.filter((o) => !o.flagged) : g.observations;
    rows.excludedOutliers += excluded.length;
    const stats = computeStats(kept.map((o) => o.y));
    return {
      key: String(g.x),
      label: labelFor(g.x, xCol),
      x: g.x,
      value: aggregateValue(stats, spec.aggregate),
      stats,
      observations: kept,
      excluded,
      interval: intervalFor(stats, spec),
      visibility: 'visible' as MarkVisibility,
      flagged: false,
      spreadEstimate,
    };
  });
  // Groups emptied entirely by exclusion have no value to draw. They are kept
  // on the model as `undrawn` rather than simply dropped: a check that claims
  // something about "every value" has to be able to see what is not there.
  const emptied = marks.filter((m) => m.stats.n === 0);
  marks = marks.filter((m) => m.stats.n > 0);
  const undrawn: UndrawnGroup[] = [
    ...[...unusableByGroup.entries()]
      .filter(([key]) => !groups.has(key))
      .map(([key, u]) => ({ key, label: u.label, rows: u.rows, reason: 'unusable' as const, firstRow: u.firstRow })),
    ...emptied.map((m) => ({
      key: m.key,
      label: m.label,
      rows: m.excluded.length,
      reason: 'excluded' as const,
      firstRow: m.excluded[0]?.row ?? 0,
    })),
  ]
    .sort((a, b) => a.firstRow - b.firstRow)
    .map(({ key, label, rows, reason }) => ({ key, label, rows, reason }));

  // Order.
  const firstRow = new Map([...groups.values()].map((g) => [String(g.x), g.firstRow]));
  if (positional) {
    marks.sort((a, b) => (a.x as number) - (b.x as number));
  } else if (spec.sort === 'ascending') {
    marks.sort((a, b) => a.value - b.value);
  } else if (spec.sort === 'descending') {
    marks.sort((a, b) => b.value - a.value);
  } else if (spec.sort === 'label') {
    marks.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  } else {
    marks.sort((a, b) => firstRow.get(a.key)! - firstRow.get(b.key)!);
  }

  // Unusual line points, judged against their neighbours.
  const removed: Mark[] = [];
  let flaggedCount = 0;
  if (isLine) {
    const scores = spikeScores(marks.map((m) => m.value));
    const threshold = spikeThreshold(marks.length);
    marks.forEach((m, i) => {
      m.flagged = Math.abs(scores[i]!) > threshold;
      if (m.flagged) flaggedCount++;
    });
    if (spec.outliers === 'exclude') {
      for (const m of marks.filter((mk) => mk.flagged)) {
        removed.push(m);
        rows.excludedOutliers += m.stats.n;
      }
      marks = marks.filter((m) => !m.flagged);
    }
  } else {
    flaggedCount = marks.reduce((acc, m) => acc + m.observations.filter((o) => o.flagged).length + m.excluded.length, 0);
  }

  rows.used = marks.reduce((acc, m) => acc + m.stats.n, 0);

  // Everything that sits on the value axis.
  const extentValues: number[] = [];
  for (const m of marks) {
    if (Number.isFinite(m.value)) extentValues.push(m.value);
    if (m.interval) extentValues.push(m.interval[0], m.interval[1]);
    if (spec.showObservations && !isLine) for (const o of m.observations) extentValues.push(o.y);
  }
  const { domain, auto, issues } = computeDomain(spec, extentValues);
  const anchor = spec.kind === 'bar' ? (spec.yScale === 'log' ? domain[0] : Math.min(Math.max(0, domain[0]), domain[1])) : null;
  for (const m of marks) m.visibility = visibilityOf(m.value, spec, domain, anchor);

  const regularity = positional ? detectRegularity(marks.map((m) => m.x as number), xCol) : null;
  const gaps = isLine ? computeGaps(marks, regularity, xCol, missingYPositions) : [];
  let segments: number[][] = [];
  if (isLine) {
    const breaks = spec.gaps === 'break' ? new Set(gaps.map((g) => g.after)) : new Set<number>();
    let current: number[] = [];
    marks.forEach((m, i) => {
      if (m.visibility === 'nonpositive-log') {
        if (current.length) segments.push(current);
        current = [];
        return;
      }
      current.push(i);
      if (breaks.has(i)) {
        segments.push(current);
        current = [];
      }
    });
    if (current.length) segments.push(current);
  } else {
    segments = [];
  }

  const dataExtent = extent(extentValues);

  return {
    spec,
    xType: xCol.type,
    marks,
    yDomain: domain,
    autoDomain: auto,
    dataExtent,
    anchor,
    ticks: ticksFor(spec, domain),
    segments,
    gaps,
    regularity,
    rows,
    removed,
    undrawn,
    flaggedCount,
    specIssues: issues,
  };
}
