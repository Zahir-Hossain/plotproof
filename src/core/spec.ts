import type { ChartSpec, Dataset } from './types';

export const DEFAULT_SPEC: Omit<ChartSpec, 'x' | 'y'> = {
  kind: 'bar',
  aggregate: 'mean',
  yMin: null,
  yMax: null,
  yScale: 'linear',
  interval: 'none',
  gaps: 'break',
  outliers: 'include',
  showObservations: false,
  sort: 'data',
};

/** Choose sensible starting columns and chart type for a freshly loaded dataset. */
export function suggestSpec(dataset: Dataset): ChartSpec {
  const numbers = dataset.columns.filter((c) => c.type === 'number');
  const dates = dataset.columns.filter((c) => c.type === 'date');
  const categories = dataset.columns.filter((c) => c.type === 'category' && c.distinct >= 2 && c.distinct <= 40);
  const y = numbers[numbers.length > 1 && dates.length === 0 && categories.length === 0 ? 1 : 0]!;
  if (dates[0]) return { ...DEFAULT_SPEC, kind: 'line', x: dates[0].name, y: y.name };
  if (categories[0]) return { ...DEFAULT_SPEC, kind: 'bar', x: categories[0].name, y: y.name };
  const otherNumber = numbers.find((c) => c.name !== y.name);
  if (otherNumber) return { ...DEFAULT_SPEC, kind: 'line', x: otherNumber.name, y: y.name };
  const anyOther = dataset.columns.find((c) => c.name !== y.name)!;
  return { ...DEFAULT_SPEC, kind: 'bar', x: anyOther.name, y: y.name };
}

/** Apply a partial change. Kept as a function so every edit goes through one place. */
export function applyPatch(spec: ChartSpec, patch: Partial<ChartSpec>): ChartSpec {
  return { ...spec, ...patch };
}

export const SPEC_KEYS: (keyof ChartSpec)[] = [
  'kind',
  'x',
  'y',
  'aggregate',
  'yMin',
  'yMax',
  'yScale',
  'interval',
  'gaps',
  'outliers',
  'showObservations',
  'sort',
];

/** Keys whose values differ between two specs. */
export function diffSpecs(a: ChartSpec, b: ChartSpec): (keyof ChartSpec)[] {
  return SPEC_KEYS.filter((k) => a[k] !== b[k]);
}

const KIND_LABEL = { bar: 'Bars', dot: 'Dots with intervals', line: 'Line' } as const;
const AGG_LABEL = { mean: 'Mean', median: 'Median', sum: 'Sum', count: 'Count' } as const;
const INTERVAL_LABEL = { none: 'None', ci95: '95% CI of the mean', sd: '±1 SD', se: '±1 SE' } as const;
const SORT_LABEL = { data: 'Order in file', ascending: 'Value, low to high', descending: 'Value, high to low', label: 'Name' } as const;

/** Human readable value of one decision, for the ledger and the report. */
export function describeDecision(spec: ChartSpec, key: keyof ChartSpec): string {
  switch (key) {
    case 'kind':
      return KIND_LABEL[spec.kind];
    case 'aggregate':
      return AGG_LABEL[spec.aggregate];
    case 'yMin':
      return spec.yMin === null ? 'Automatic' : String(spec.yMin);
    case 'yMax':
      return spec.yMax === null ? 'Automatic' : String(spec.yMax);
    case 'yScale':
      return spec.yScale === 'log' ? 'Logarithmic' : 'Linear';
    case 'interval':
      return INTERVAL_LABEL[spec.interval];
    case 'gaps':
      return spec.gaps === 'break' ? 'Break the line' : 'Connect across';
    case 'outliers':
      return spec.outliers === 'include' ? 'Included' : 'Excluded';
    case 'showObservations':
      return spec.showObservations ? 'Shown' : 'Hidden';
    case 'sort':
      return SORT_LABEL[spec.sort];
    default:
      return String(spec[key]);
  }
}

export const DECISION_LABEL: Record<keyof ChartSpec, string> = {
  kind: 'Chart',
  x: 'X',
  y: 'Y',
  aggregate: 'Summary',
  yMin: 'Axis from',
  yMax: 'Axis to',
  yScale: 'Scale',
  interval: 'Intervals',
  gaps: 'Missing periods',
  outliers: 'Flagged values',
  showObservations: 'Observations',
  sort: 'Order',
};
