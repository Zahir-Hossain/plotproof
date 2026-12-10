/** Shared types for the PlotProof analysis core. */

export type ColumnType = 'number' | 'date' | 'category';
export type DateGranularity = 'year' | 'month' | 'day';

export interface ColumnProfile {
  name: string;
  index: number;
  type: ColumnType;
  /**
   * Parsed values, one per data row. Numbers for number columns, UTC epoch
   * milliseconds for date columns, strings for category columns, null when
   * missing or unparseable.
   */
  values: (number | string | null)[];
  /** Cells that were empty or held a recognised missing value token. */
  missing: number;
  /** Non-missing cells that could not be read as the inferred type. */
  unparseable: number;
  unparseableExamples: string[];
  /** Row indices of the unparseable cells, so dropped rows can be explained per group. */
  unparseableRows: number[];
  distinct: number;
  dateGranularity?: DateGranularity;
  /** True when thousands separators or decimal commas were interpreted. */
  numberFormatNote?: string;
}

export type IssueLevel = 'error' | 'warning' | 'info';

export interface DataIssue {
  level: IssueLevel;
  code: string;
  message: string;
}

export interface Dataset {
  name: string;
  rowCount: number;
  columns: ColumnProfile[];
  issues: DataIssue[];
  delimiter: string;
  decimalComma: boolean;
}

export type ChartKind = 'bar' | 'dot' | 'line';
export type Aggregate = 'mean' | 'median' | 'sum' | 'count';
export type IntervalKind = 'none' | 'ci95' | 'sd' | 'se';
export type SortOrder = 'data' | 'ascending' | 'descending' | 'label';
export type Measurement = 'ratio' | 'interval' | 'unknown';

/** Every decision that shapes the chart. Two of these are compared side by side. */
export interface ChartSpec {
  kind: ChartKind;
  x: string;
  y: string;
  aggregate: Aggregate;
  /** Lower end of the value axis. null means automatic. */
  yMin: number | null;
  /** Upper end of the value axis. null means automatic. */
  yMax: number | null;
  yScale: 'linear' | 'log';
  interval: IntervalKind;
  gaps: 'break' | 'connect';
  outliers: 'include' | 'exclude';
  showObservations: boolean;
  sort: SortOrder;
}

/** Context about the plotted variable that the data alone cannot supply. */
export interface VariableMeta {
  label: string;
  /** Unit of the numbers as they are in the file. '' when not stated. Changing it never changes a number. */
  unit: string;
  measurement: Measurement;
  /** Unit to show values in, reached by exact conversion from `unit`. Absent means the file unit. */
  displayUnit?: string;
  /** Where `unit` came from: the dataset's documentation, the user, or nowhere yet. */
  unitSource?: 'documented' | 'declared' | 'none';
}

export interface Observation {
  /** Zero based data row index (header excluded). */
  row: number;
  y: number;
  /** Robust modified z score within the mark's group (bars, dots) or of the residual (lines). */
  score: number;
  flagged: boolean;
}

export interface MarkStats {
  n: number;
  mean: number;
  median: number;
  sd: number;
  se: number;
  sum: number;
  ciLower: number | null;
  ciUpper: number | null;
}

/**
 * How a mark relates to the value axis range.
 *  visible          fully inside the range
 *  clipped-high/low a bar that runs past the end of the axis and is cut off
 *  outside-high/low a point (or a bar with no length left) that is not drawn at all
 *  nonpositive-log  zero or negative on a logarithmic axis, cannot be drawn
 */
export type MarkVisibility =
  | 'visible'
  | 'clipped-high'
  | 'clipped-low'
  | 'outside-low'
  | 'outside-high'
  | 'nonpositive-log';

/**
 * How the within-group spread was estimated when screening for unusual observations.
 *  mad     the median absolute deviation, the usual estimate
 *  meanad  MAD was zero (over half the values identical) so the mean absolute
 *          deviation was substituted; a flag from it is weak evidence
 *  none    every value in the group is identical; there is no spread to measure
 *          and nothing can be detected
 */
export interface SpreadEstimate {
  method: 'mad' | 'meanad' | 'none';
  value: number;
}

export interface Mark {
  key: string;
  label: string;
  /** Category label, or a numeric or date (epoch ms) position. */
  x: string | number;
  value: number;
  stats: MarkStats;
  /** Observations that contribute to the value. */
  observations: Observation[];
  /** Flagged observations removed because the spec excludes outliers. */
  excluded: Observation[];
  interval: [number, number] | null;
  visibility: MarkVisibility;
  /** For lines: the point itself is unusual relative to its neighbours. */
  flagged: boolean;
  /** The spread estimate used to screen this group, or null when it was not screened. */
  spreadEstimate: SpreadEstimate | null;
}

export interface Gap {
  /** Index of the mark before the gap. */
  after: number;
  /** Number of expected positions with no plotted value. */
  missingCount: number;
  /** Labels of the missing positions (truncated for long gaps). */
  missingLabels: string[];
  firstLabel: string;
  lastLabel: string;
  /** Positions that exist in the file but whose value is missing. */
  explicitMissing: number;
}

export interface Regularity {
  unit: 'month' | 'day' | 'year' | 'number';
  step: number;
  label: string;
}

export interface RowAccounting {
  total: number;
  used: number;
  missingX: number;
  missingY: number;
  unparseableY: number;
  excludedOutliers: number;
}

/** A group in the file that reaches the chart with nothing to draw. */
export interface UndrawnGroup {
  key: string;
  label: string;
  /** Rows in the file carrying this group's x value. */
  rows: number;
  /** `unusable`: no row had a readable value. `excluded`: every observation was a flagged outlier. */
  reason: 'unusable' | 'excluded';
}

export interface ChartModel {
  spec: ChartSpec;
  xType: ColumnType;
  marks: Mark[];
  yDomain: [number, number];
  /** The domain the automatic setting would produce, for comparison. */
  autoDomain: [number, number];
  /** Extent of everything drawn on the value axis (values, intervals, observations). */
  dataExtent: [number, number] | null;
  /** For bars: the value the bars grow from. */
  anchor: number | null;
  ticks: number[];
  /** Runs of mark indices drawn as one continuous line. */
  segments: number[][];
  gaps: Gap[];
  regularity: Regularity | null;
  rows: RowAccounting;
  /** Line points removed because they were flagged and the spec excludes outliers. */
  removed: Mark[];
  /**
   * Groups that appear in the file but produce no mark, so nothing is drawn for
   * them. Either every row had an unusable value, or every observation was
   * excluded as a flagged outlier. They used to be filtered away without
   * record, which let a check assert a property of "every value" over a set
   * the defect had emptied.
   */
  undrawn: UndrawnGroup[];
  /** Number of marks flagged as unusual, whether or not they were excluded. */
  flaggedCount: number;
  /** Notes about spec values that could not be honoured (for example a log floor of zero). */
  specIssues: string[];
}

export type FindingKind = 'discrepancy' | 'consider' | 'note' | 'pass';

export interface Alternative {
  label: string;
  patch: Partial<ChartSpec>;
}

export interface Finding {
  id: string;
  kind: FindingKind;
  /** One line, leads with what was observed. */
  title: string;
  observed: string;
  why: string;
  /** Lines of literal arithmetic with the actual numbers. */
  how: string[];
  limits: string;
  /** Mark keys involved, for highlighting. */
  marks: string[];
  alternatives: Alternative[];
  /** Machine readable numbers, used by the report and by tests. */
  values: Record<string, number | string | boolean | null>;
  references: string[];
}

export interface NotEvaluated {
  id: string;
  title: string;
  reason: string;
}

export interface Analysis {
  model: ChartModel;
  findings: Finding[];
  notEvaluated: NotEvaluated[];
}
