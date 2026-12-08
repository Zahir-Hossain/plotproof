import { SpecError, buildModel } from './model';
import { resolveUnits } from './units';
import { checkUnits } from './checks/units';
import { KIND_ORDER, type CheckContext, type CheckOutput } from './checks/context';
import {
  checkBarProportion,
  checkDynamicRange,
  checkHiddenValues,
  checkLogBars,
  checkMeasurement,
  checkVerticalZoom,
} from './checks/geometry';
import { checkGaps, checkMissing } from './checks/missing';
import { checkGroupSizes, checkMeanMedian, checkOutliers, checkUncertainty, checkZeroVariance } from './checks/summary';
import type { Analysis, ChartSpec, Dataset, NotEvaluated, VariableMeta } from './types';

/** Checks run in this order; findings are then sorted by kind. */
export const CHECKS: ((ctx: CheckContext) => CheckOutput)[] = [
  checkBarProportion,
  checkHiddenValues,
  checkLogBars,
  checkMeasurement,
  checkVerticalZoom,
  checkDynamicRange,
  checkMissing,
  checkGaps,
  checkOutliers,
  checkMeanMedian,
  checkUncertainty,
  checkGroupSizes,
  checkZeroVariance,
  checkUnits,
];

/** Things this version never evaluates, listed so the audit's scope is explicit. */
export const ALWAYS_NOT_EVALUATED: NotEvaluated[] = [
  {
    id: 'provenance',
    title: 'Where the data came from and whether they are accurate',
    reason: 'PlotProof checks the chart against the file you loaded, not the file against the world.',
  },
  {
    id: 'selection',
    title: 'Rows, groups or periods left out before the file was made',
    reason: 'Only what is in the file can be checked. A chart can be shaped by what was never exported.',
  },
  {
    id: 'framing',
    title: 'Title, labels, annotations and colour of the original chart',
    reason: 'This version checks data and geometry only.',
  },
  {
    id: 'causation',
    title: 'Causal claims',
    reason: 'No check on a chart can tell whether one thing caused another.',
  },
];

export interface AnalyzeOptions {
  y: VariableMeta;
  xLabel: string;
}

/** Build the chart model for a spec and run every check on it. */
export function analyze(dataset: Dataset, spec: ChartSpec, options: AnalyzeOptions): Analysis {
  const units = resolveUnits(options.y.unit, options.y.displayUnit);
  if (typeof units === 'string') throw new SpecError(units);
  const model = buildModel(dataset, spec, units.factor);
  // Findings speak in the unit the values are shown in.
  const y = { ...options.y, unit: units.displayUnit };
  const source = options.y.unitSource ?? (options.y.unit ? 'declared' : 'none');
  const ctx: CheckContext = { dataset, spec, model, y, xLabel: options.xLabel, units: { ...units, source } };
  const outputs = CHECKS.map((check) => check(ctx));
  const findings = outputs
    .flatMap((o) => o.findings)
    .map((f, i) => ({ f, i }))
    .sort((a, b) => KIND_ORDER[a.f.kind] - KIND_ORDER[b.f.kind] || a.i - b.i)
    .map(({ f }) => f);
  const notEvaluated = [...outputs.flatMap((o) => o.notEvaluated), ...ALWAYS_NOT_EVALUATED];
  return { model, findings, notEvaluated };
}
