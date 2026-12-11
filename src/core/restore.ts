import { DEFAULT_SPEC, SPEC_KEYS } from './spec';
import { canonicalUnit, describeFactor, resolveUnits } from './units';
import type { ChartSpec, ColumnProfile, Dataset, Measurement, VariableMeta } from './types';

export interface RestoredState {
  spec: ChartSpec;
  alternative: ChartSpec;
  alternativeLabel: string;
  y: VariableMeta;
  /**
   * The alternative chart's own value variable, when the report states one and
   * the alternative plots a different column. Null when both charts plot the
   * same column, or when the report says nothing about it.
   */
  altY: VariableMeta | null;
  xLabel: string;
  /** The version of PlotProof that wrote the report, if it states one. Not a warning. */
  reportVersion: string | null;
  /** Things the restore changed or could not confirm. Empty when the restore is exact. */
  warnings: string[];
}

export type RestoreResult = { ok: true; state: RestoredState } | { ok: false; error: string };

const KINDS = ['bar', 'dot', 'line'];
const AGGREGATES = ['mean', 'median', 'sum', 'count'];
const INTERVALS = ['none', 'ci95', 'sd', 'se'];
const SORTS = ['data', 'ascending', 'descending', 'label'];
const MEASUREMENTS: Measurement[] = ['ratio', 'interval', 'unknown'];
const UNIT_SOURCES = ['documented', 'declared', 'none'];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A short, printable form of whatever a report put where a word was expected. */
function quoteValue(v: unknown): string {
  const text = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return (text ?? 'null').slice(0, 40);
}

function readSpec(raw: unknown, dataset: Dataset, which: string): ChartSpec | string {
  if (!isRecord(raw)) return `The ${which} chart has no decisions.`;
  const spec: ChartSpec = { ...DEFAULT_SPEC, x: '', y: '' };
  // The chart resolves a column by the FIRST match on the name, so this must
  // validate that same column: a file can hold two columns of one name with
  // different types, and checking a set of names would pass the wrong one.
  const byName = new Map<string, ColumnProfile>();
  for (const c of dataset.columns) if (!byName.has(c.name)) byName.set(c.name, c);
  for (const key of SPEC_KEYS) {
    const v = raw[key];
    if (v === undefined) return `The ${which} chart is missing the decision "${key}".`;
    switch (key) {
      case 'x':
      case 'y': {
        if (typeof v !== 'string') return `The ${which} chart's ${key} column is not a name.`;
        const column = byName.get(v);
        if (!column) return `The report uses a column named "${v}", which this file does not have.`;
        if (key === 'y' && column.type !== 'number')
          return `The report puts "${v}" on the value axis, but in this file it does not hold numbers.`;
        spec[key] = v;
        break;
      }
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

function text(v: unknown, limit: number): string {
  return typeof v === 'string' ? v.trim().slice(0, limit) : '';
}

/**
 * Rebuild the decisions recorded in an audit report (the JSON export) for the
 * data file currently loaded. Everything is validated; nothing in the report
 * is executed or trusted as markup. A report made from a different file is
 * still applied, with a warning, because the decisions may be what the user
 * wants to reuse.
 *
 * Anything the restore changes, or cannot confirm, is reported in
 * `warnings` — including a measurement scale or a unit it had to drop, because
 * either changes which checks can run and therefore what the audit concludes.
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

  const warnings: string[] = [];
  const dataInfo = isRecord(json.dataset) ? json.dataset : {};
  // Only a byte-identical file lets the report's claims about its data — above
  // all where a unit came from — be carried over as still true.
  const sameFile = typeof dataInfo.sha256 === 'string' && dataInfo.sha256 === sha256;

  const variable = isRecord(json.variable) ? json.variable : {};
  const rawMeasurement = variable.measurement;
  const measurement = MEASUREMENTS.includes(rawMeasurement as Measurement) ? (rawMeasurement as Measurement) : 'unknown';
  if (measurement === 'unknown' && rawMeasurement !== 'unknown') {
    // Not cosmetic: with no measurement scale, the checks that depend on
    // whether zero means none move to "not evaluated" and a finding the report
    // carried can disappear.
    warnings.push(
      rawMeasurement === undefined
        ? 'The report does not state whether zero means none for these values, so the measurement scale was taken as not stated. Checks that depend on it were not applied, so a finding in the report can be missing here.'
        : `The report gives the measurement scale as "${quoteValue(rawMeasurement)}", which PlotProof does not recognise, so it was taken as not stated. Checks that depend on it were not applied, so a finding in the report can be missing here.`,
    );
  }

  // Units: a report can carry a different unit label than the one this file
  // has. Applying it blindly would relabel numbers without converting them.
  const reportUnit = text(variable.unit, 40);
  const reportDisplay = text(variable.displayUnit, 40);
  const reportSource = typeof variable.unitSource === 'string' && UNIT_SOURCES.includes(variable.unitSource)
    ? (variable.unitSource as VariableMeta['unitSource'])
    : undefined;
  const now = current[spec.y];
  let fileUnit = reportUnit;
  let unitSource: VariableMeta['unitSource'] = reportUnit ? 'declared' : 'none';
  if (now && now.unit && canonicalUnit(now.unit) !== canonicalUnit(reportUnit)) {
    if (now.unitSource === 'documented') {
      fileUnit = now.unit;
      unitSource = 'documented';
      warnings.push(
        reportUnit
          ? `The report says the numbers in the file are in ${reportUnit}, but this dataset is documented in ${now.unit}. ${now.unit} was kept; the relabelling in the report was not applied.`
          : `The report states no unit; this dataset is documented in ${now.unit}, which was kept.`,
      );
    } else {
      warnings.push(
        `The unit of the numbers in the file was changed from ${now.unit} to ${reportUnit || 'not stated'} to match the report. Relabelling converts nothing: the numbers in the file are unchanged.`,
      );
    }
  } else if (now && now.unit) {
    unitSource = now.unitSource ?? unitSource;
  } else if (fileUnit === reportUnit && reportUnit && reportSource === 'documented') {
    // The report's unit came from a dataset's documentation. That claim travels
    // with the file it was made from and with no other.
    if (sameFile) unitSource = 'documented';
    else
      warnings.push(
        `The report takes its unit (${reportUnit}) from the dataset's documentation. This is not the file the report was made from, so the unit is recorded as stated in PlotProof instead.`,
      );
  }
  const resolved = resolveUnits(fileUnit, reportDisplay || undefined);
  if (typeof resolved === 'string') {
    return {
      ok: false,
      error:
        fileUnit === reportUnit
          ? `The report shows values in ${reportDisplay}, which cannot be reached from ${fileUnit || 'an unstated unit'}. Its axis limits would be in the wrong unit, so it was not applied.`
          : `The report shows values in ${reportDisplay} and states the numbers in its file are in ${reportUnit || 'no unit'}, but this dataset is documented in ${fileUnit}, from which ${reportDisplay} cannot be reached. Its axis limits would be in the wrong unit, so it was not applied.`,
    };
  }
  // A display unit is a conversion, not a label: say so, whatever happened to
  // the file unit above.
  if (resolved.factor !== 1) {
    warnings.push(
      `The report shows values in ${resolved.displayUnit}, so every value drawn and both axis limits are the file's ${resolved.fileUnit} ${describeFactor(resolved.factor)}.`,
    );
  }
  const y: VariableMeta = {
    label: text(variable.label, 120) || spec.y,
    unit: fileUnit,
    measurement,
    unitSource,
    ...(resolved.factor !== 1 ? { displayUnit: resolved.displayUnit } : {}),
  };
  const xLabel = text(variable.xLabel, 120) || spec.x;
  const alternativeLabel = text(alternative.label, 160) || 'Alternative from report';

  // The alternative chart may be drawn from another column, in which case its
  // label, unit and measurement scale are its own and not the specified
  // chart's.
  let altY: VariableMeta | null = null;
  if (alt.y !== spec.y) {
    const altVar = isRecord(alternative.variable) ? alternative.variable : null;
    if (!altVar) {
      warnings.push(
        `The alternative chart plots "${alt.y}", a different column, and the report does not record that column's label, unit or measurement scale. It was restored without them, so the alternative's findings can differ from the report.`,
      );
    } else {
      const altUnit = text(altVar.unit, 40);
      const altDisplay = text(altVar.displayUnit, 40);
      const altResolved = resolveUnits(altUnit, altDisplay || undefined);
      if (typeof altResolved === 'string') {
        warnings.push(
          `The report shows the alternative chart's values in ${altDisplay}, which cannot be reached from ${altUnit || 'an unstated unit'}, so the alternative was restored without its unit.`,
        );
      } else {
        const altMeasurement = MEASUREMENTS.includes(altVar.measurement as Measurement) ? (altVar.measurement as Measurement) : 'unknown';
        // Same rule as the specified chart's unit above: a claim that the unit
        // came from the dataset's documentation holds only for the file the
        // report was made from.
        const altDocumented = sameFile && altVar.unitSource === 'documented';
        altY = {
          label: text(altVar.label, 120) || alt.y,
          unit: altUnit,
          measurement: altMeasurement,
          unitSource: altUnit ? (altDocumented ? 'documented' : 'declared') : 'none',
          ...(altResolved.factor !== 1 ? { displayUnit: altResolved.displayUnit } : {}),
        };
      }
    }
  }

  if (typeof dataInfo.sha256 === 'string' && dataInfo.sha256 !== sha256) {
    warnings.push(
      `The report was made from a different file (SHA-256 ${dataInfo.sha256.slice(0, 12)}…, this file ${sha256.slice(0, 12)}…). The decisions were applied, but the findings can differ from the report.`,
    );
  }
  const tool = isRecord(json.tool) ? json.tool : {};
  const reportVersion = text(tool.version, 40) || null;
  return { ok: true, state: { spec, alternative: alt, alternativeLabel, y, altY, xLabel, reportVersion, warnings } };
}
