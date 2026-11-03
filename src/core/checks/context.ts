import { formatPrecise, formatRatio, formatValue, withUnit } from '../format';
import type { ChartModel, ChartSpec, Dataset, Finding, FindingKind, NotEvaluated, VariableMeta } from '../types';
import type { UnitResolution } from '../units';

export interface CheckContext {
  dataset: Dataset;
  spec: ChartSpec;
  model: ChartModel;
  /** Label, display unit and measurement scale of the value variable. `y.unit` is the unit values are shown in. */
  y: VariableMeta;
  /** How the file's numbers relate to what is shown. */
  units: UnitResolution & { source: 'documented' | 'declared' | 'none' };
  /** Display label of the x variable. */
  xLabel: string;
}

export interface CheckOutput {
  findings: Finding[];
  notEvaluated: NotEvaluated[];
}

export const REFS = {
  tufte: 'Tufte, E. R. (1983). The Visual Display of Quantitative Information. Graphics Press. (Lie factor.)',
  iglewicz:
    'Iglewicz, B., and Hoaglin, D. C. (1993). How to Detect and Handle Outliers. ASQC Quality Press. (Modified z score.)',
  welch: 'Welch, B. L. (1947). The generalization of "Student\'s" problem when several different population variances are involved. Biometrika, 34(1/2), 28–35.',
  cumming:
    'Cumming, G., and Finch, S. (2005). Inference by eye: Confidence intervals and how to read pictures of data. American Psychologist, 60(2), 170–180.',
  mirages:
    'McNutt, A., Kindlmann, G., and Correll, M. (2020). Surfacing Visualization Mirages. Proceedings of CHI 2020. doi:10.1145/3313831.3376420',
} as const;

/** Value with the variable's unit, for prose. */
export function fv(ctx: CheckContext, v: number): string {
  return withUnit(formatValue(v), ctx.y.unit);
}

/** Precise value without unit, for arithmetic lines. */
export const fp = formatPrecise;
export const fr = formatRatio;

export function finding(
  partial: Pick<Finding, 'id' | 'kind' | 'title'> & Partial<Omit<Finding, 'id' | 'kind' | 'title'>>,
): Finding {
  return {
    observed: '',
    why: '',
    how: [],
    limits: '',
    marks: [],
    alternatives: [],
    values: {},
    references: [],
    ...partial,
  };
}

export function pass(id: string, title: string, how: string[] = []): Finding {
  return finding({ id, kind: 'pass', title, how });
}

export const KIND_ORDER: Record<FindingKind, number> = { discrepancy: 0, consider: 1, note: 2, pass: 3 };

export function aggregateWord(spec: ChartSpec): string {
  return spec.aggregate === 'count' ? 'count' : spec.aggregate;
}
