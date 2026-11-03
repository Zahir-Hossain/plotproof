import { DEFAULT_SPEC, SPEC_KEYS } from './spec';
import { canonicalUnit, resolveUnits } from './units';
import type { ChartSpec, Dataset, Measurement, VariableMeta } from './types';

export interface RestoredState {
  spec: ChartSpec;
  alternative: ChartSpec;
  alternativeLabel: string;
  y: VariableMeta;
  xLabel: string;
  /** Things the user should know, such as a different data file. Empty when the restore is exact. */
  warnings: string[];
}

export type RestoreResult = { ok: true; state: RestoredState } | { ok: false; error: string };

const KINDS = ['bar', 'dot', 'line'];
const AGGREGATES = ['mean', 'median', 'sum', 'count'];
const INTERVALS = ['none', 'ci95', 'sd', 'se'];
const SORTS = ['data', 'ascending', 'descending', 'label'];
const MEASUREMENTS: Measurement[] = ['ratio', 'interval', 'unknown'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readSpec(raw: unknown, dataset: Dataset, which: string): ChartSpec | string {
  if (!isRecord(raw)) return `The ${which} chart has no decisions.`;
  const spec: ChartSpec = { ...DEFAULT_SPEC, x: '', y: '' };
  const columns = new Set(dataset.columns.map((c) => c.name));
  const numeric = new Set(dataset.columns.filter((c) => c.type === 'number').map((c) => c.name));
  for (const key of SPEC_KEYS) {
    const v = raw[key];
    if (v === undefined) return `The ${which} chart is missing the decision "${key}".`;
    switch (key) {
      case 'x':
      case 'y':
        if (typeof v !== 'string') return `The ${which} chart's ${key} column is not a name.`;
        if (!columns.has(v)) return `The report uses a column named "${v}", which this file does not have.`;
        if (key === 'y' && !numeric.has(v)) return `The report puts "${v}" on the value axis, but in this file it does not hold numbers.`;
        spec[key] = v;
        break;
      case 'yMin':
      case 'yMax':
        if (v !== null && (typeof v !== 'number' || !Number.isFinite(v))) return `The ${which} chart's ${key} is not a number.`;
        spec[key] = v as number | null;
        break;
      case 'kind':
        if (!KINDS.includes(v as string)) return `Unknown chart type "${String(v)}".`;
        spec.kind = v as ChartSpec['kind'];
        break;
      case 'aggregate':
        if (!AGGREGATES.includes(v as string)) return `Unknown summary "${String(v)}".`;
        spec.aggregate = v as ChartSpec['aggregate'];
        break;
      case 'interval':
        if (!INTERVALS.includes(v as string)) return `Unknown interval "${String(v)}".`;
        spec.interval = v as ChartSpec['interval'];
        break;
      case 'sort':
        if (!SORTS.includes(v as string)) return `Unknown order "${String(v)}".`;
        spec.sort = v as ChartSpec['sort'];
        break;
      case 'yScale':
        if (v !== 'linear' && v !== 'log') return `Unknown scale "${String(v)}".`;
        spec.yScale = v;
        break;
      case 'gaps':
        if (v !== 'break' && v !== 'connect') return `Unknown setting for missing periods "${String(v)}".`;
        spec.gaps = v;
        break;
      case 'outliers':
        if (v !== 'include' && v !== 'exclude') return `Unknown setting for flagged values "${String(v)}".`;
        spec.outliers = v;
        break;
      case 'showObservations':
        if (typeof v !== 'boolean') return 'The setting for observations is not true or false.';
        spec.showObservations = v;
        break;
    }
  }
  return spec;
}

/**
 * Rebuild the decisions recorded in an audit report (the JSON export) for the
 * data file currently loaded. Everything is validated; nothing in the report
 * is executed or trusted as markup. A report made from a different file is
 * still applied, with a warning, because the decisions may be what the user
 * wants to reuse.
 */
export function restoreFromReport(
  json: unknown,
  dataset: Dataset,
  sha256: string,
  current: Record<string, VariableMeta> = {},
): RestoreResult {
  if (!isRecord(json) || json.schema !== 'plotproof-audit/1') {
    return { ok: false, error: 'This is not a PlotProof audit report (JSON). Export one with Export, Audit report (JSON).' };
  }
  const specified = isRecord(json.specified) ? json.specified : null;
  const alternative = isRecord(json.alternative) ? json.alternative : null;
  if (!specified || !alternative) return { ok: false, error: 'The report has no chart decisions.' };
  const spec = readSpec(specified.spec, dataset, 'specified');
  if (typeof spec === 'string') return { ok: false, error: spec };
  const alt = readSpec(alternative.spec, dataset, 'alternative');
  if (typeof alt === 'string') return { ok: false, error: alt };

  const variable = isRecord(json.variable) ? json.variable : {};
  const measurement = MEASUREMENTS.includes(variable.measurement as Measurement) ? (variable.measurement as Measurement) : 'unknown';
  const warnings: string[] = [];

  // Units: a report can carry a different unit label than the one this file
  // has. Applying it blindly would relabel numbers without converting them.
  const reportUnit = typeof variable.unit === 'string' ? variable.unit.trim().slice(0, 40) : '';
  const reportDisplay = typeof variable.displayUnit === 'string' ? variable.displayUnit.trim().slice(0, 40) : '';
  const now = current[spec.y];
  let fileUnit = reportUnit;
  let unitSource: VariableMeta['unitSource'] = reportUnit ? 'declared' : 'none';
  if (now && now.unit && canonicalUnit(now.unit) !== canonicalUnit(reportUnit)) {
    if (now.unitSource === 'documented') {
      fileUnit = now.unit;
      unitSource = 'documented';
      warnings.push(
        reportUnit
          ? `The report says the numbers in the file are in ${reportUnit}, but this dataset is documented in ${now.unit}. ${now.unit} was kept; no number was relabelled.`
          : `The report states no unit; this dataset is documented in ${now.unit}, which was kept.`,
      );
    } else {
      warnings.push(
        `The unit of the numbers in the file was changed from ${now.unit} to ${reportUnit || 'not stated'} to match the report. This is a label only: no value was converted.`,
      );
    }
  } else if (now && now.unit) {
    unitSource = now.unitSource ?? unitSource;
  }
  const resolved = resolveUnits(fileUnit, reportDisplay || undefined);
  if (typeof resolved === 'string') {
    return { ok: false, error: `The report shows values in ${reportDisplay}, which cannot be reached from ${fileUnit || 'an unstated unit'}. Its axis limits would be in the wrong unit, so it was not applied.` };
  }
  const y: VariableMeta = {
    label: typeof variable.label === 'string' && variable.label.trim() ? variable.label.slice(0, 120) : spec.y,
    unit: fileUnit,
    measurement,
    unitSource,
    ...(resolved.factor !== 1 ? { displayUnit: resolved.displayUnit } : {}),
  };
  const xLabel = typeof variable.xLabel === 'string' && variable.xLabel.trim() ? variable.xLabel.slice(0, 120) : spec.x;
  const alternativeLabel = typeof alternative.label === 'string' && alternative.label.trim() ? alternative.label.slice(0, 160) : 'Alternative from report';

  const dataInfo = isRecord(json.dataset) ? json.dataset : {};
  if (typeof dataInfo.sha256 === 'string' && dataInfo.sha256 !== sha256) {
    warnings.push(
      `The report was made from a different file (SHA-256 ${dataInfo.sha256.slice(0, 12)}…, this file ${sha256.slice(0, 12)}…). The decisions were applied, but the findings can differ from the report.`,
    );
  }
  const tool = isRecord(json.tool) ? json.tool : {};
  if (typeof tool.version === 'string') warnings.push(`Report made with PlotProof ${tool.version}.`);
  return { ok: true, state: { spec, alternative: alt, alternativeLabel, y, xLabel, warnings } };
}
