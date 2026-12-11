import { DECISION_LABEL, SPEC_KEYS, describeDecision, diffSpecs } from './spec';
import type { Analysis, ChartSpec, DataIssue, Finding, FindingKind, NotEvaluated, VariableMeta } from './types';
import { describeFactor, resolveUnits } from './units';

export interface ReportInput {
  toolVersion: string;
  generatedAt: string;
  dataset: {
    name: string;
    source: string;
    license?: string;
    citation?: string;
    sha256: string;
    rows: number;
    columns: { name: string; type: string; missing: number; unparseable: number }[];
    issues: DataIssue[];
  };
  y: VariableMeta;
  xLabel: string;
  specified: { spec: ChartSpec; analysis: Analysis };
  /**
   * The alternative chart. It may be drawn from a different column, so it
   * carries its own variable and x label; both fall back to the specified
   * chart's when the alternative plots the same columns.
   */
  alternative: { spec: ChartSpec; analysis: Analysis; label: string; y?: VariableMeta; xLabel?: string };
}

/** How the numbers on one chart relate to the numbers in the file. */
export interface UnitsBlock {
  file: string;
  display: string;
  factor: number;
  source: string;
}

interface ChartSection {
  spec: ChartSpec;
  /** The variable on the value axis of THIS chart, with its x label. */
  variable: VariableMeta & { xLabel: string };
  /** The unit of THIS chart's values. `marks`, `axis` and the axis limits are in `display`. */
  units: UnitsBlock;
  decisions: { key: string; label: string; value: string }[];
  rows: Analysis['model']['rows'];
  axis: { domain: [number, number]; automatic: [number, number]; barsDrawnFrom: number | null; scale: string };
  marks: {
    label: string;
    value: number;
    n: number;
    mean: number;
    median: number;
    sd: number | null;
    ci95: [number, number] | null;
    visibility: string;
    /** Which spread estimate screened this group for unusual observations. */
    spread: { method: string; value: number } | null;
  }[];
  findingCounts: Record<FindingKind, number>;
  /**
   * Decisions in `spec` that the chart could not honour and therefore did not
   * use, each with the reason. An axis limit listed here was discarded and the
   * automatic range was drawn instead, so `axis.domain` is what the findings
   * were computed on, not `spec.yMin`/`spec.yMax`.
   */
  specIssues: string[];
}

export interface AuditReport {
  schema: 'plotproof-audit/1';
  tool: { name: 'PlotProof'; version: string };
  generatedAt: string;
  dataset: ReportInput['dataset'];
  /** The variable of the chart AS SPECIFIED. The alternative's own is in `alternative.variable`. */
  variable: VariableMeta & { xLabel: string };
  /** Units of the chart AS SPECIFIED. The alternative's own are in `alternative.units`. */
  units: UnitsBlock;
  specified: ChartSection;
  alternative: ChartSection & { label: string };
  differences: { decision: string; specified: string; alternative: string }[];
  findings: Finding[];
  notEvaluated: NotEvaluated[];
  references: string[];
  reproduce: string;
}

function finiteOrNull(v: number): number | null {
  return Number.isFinite(v) ? v : null;
}

function unitsOf(y: VariableMeta): UnitsBlock {
  const resolved = resolveUnits(y.unit, y.displayUnit);
  if (typeof resolved === 'string') throw new Error(resolved);
  return {
    file: resolved.fileUnit,
    display: resolved.displayUnit,
    factor: resolved.factor,
    source: y.unitSource ?? (y.unit ? 'declared' : 'none'),
  };
}

function section(spec: ChartSpec, analysis: Analysis, y: VariableMeta, xLabel: string): ChartSection {
  const counts: Record<FindingKind, number> = { discrepancy: 0, consider: 0, note: 0, pass: 0 };
  for (const f of analysis.findings) counts[f.kind]++;
  return {
    spec,
    variable: { ...y, xLabel },
    units: unitsOf(y),
    decisions: SPEC_KEYS.map((k) => ({ key: k, label: DECISION_LABEL[k], value: describeDecision(spec, k) })),
    rows: analysis.model.rows,
    axis: {
      domain: analysis.model.yDomain,
      automatic: analysis.model.autoDomain,
      barsDrawnFrom: analysis.model.anchor,
      scale: spec.yScale,
    },
    marks: analysis.model.marks.map((m) => ({
      label: m.label,
      value: m.value,
      n: m.stats.n,
      mean: m.stats.mean,
      median: m.stats.median,
      sd: finiteOrNull(m.stats.sd),
      ci95: m.stats.ciLower === null || m.stats.ciUpper === null ? null : [m.stats.ciLower, m.stats.ciUpper],
      visibility: m.visibility,
      spread: m.spreadEstimate,
    })),
    findingCounts: counts,
    specIssues: analysis.model.specIssues,
  };
}

/** Assemble a structured, reproducible audit report. Pure: same input, same output. */
export function buildReport(input: ReportInput): AuditReport {
  const { specified, alternative } = input;
  const differences = diffSpecs(specified.spec, alternative.spec).map((k) => ({
    decision: DECISION_LABEL[k],
    specified: describeDecision(specified.spec, k),
    alternative: describeDecision(alternative.spec, k),
  }));
  const references = [...new Set(specified.analysis.findings.flatMap((f) => f.references))];
  const altY = alternative.y ?? input.y;
  const altXLabel = alternative.xLabel ?? input.xLabel;
  return {
    schema: 'plotproof-audit/1',
    tool: { name: 'PlotProof', version: input.toolVersion },
    generatedAt: input.generatedAt,
    dataset: input.dataset,
    variable: { ...input.y, xLabel: input.xLabel },
    units: unitsOf(input.y),
    specified: section(specified.spec, specified.analysis, input.y, input.xLabel),
    alternative: { ...section(alternative.spec, alternative.analysis, altY, altXLabel), label: alternative.label },
    differences,
    findings: specified.analysis.findings,
    notEvaluated: specified.analysis.notEvaluated,
    references,
    reproduce: `Load the file with SHA-256 ${input.dataset.sha256} in PlotProof ${input.toolVersion} and apply the decisions listed for each chart. The findings are computed deterministically from those inputs.`,
  };
}

const KIND_HEADING: Record<FindingKind, string> = {
  discrepancy: 'Discrepancies',
  consider: 'Worth considering',
  note: 'Notes',
  pass: 'Checked and consistent',
};

function mdEscape(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function fmt(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '';
  return Math.abs(v) >= 100 ? v.toFixed(1) : Number(v.toPrecision(5)).toString();
}

/** Markdown rendering of the audit report, for people. */
export function reportToMarkdown(r: AuditReport): string {
  const out: string[] = [];
  out.push(`# PlotProof audit: ${r.dataset.name}`);
  out.push('');
  out.push(`Generated ${r.generatedAt} by PlotProof ${r.tool.version}.`);
  out.push('');
  out.push('PlotProof reports measurable properties of a chart and its data. It does not judge intent, and a finding is not a verdict that a chart is wrong.');
  out.push('');
  out.push('## Data');
  out.push('');
  out.push(`- File: ${r.dataset.name}`);
  out.push(`- Source: ${r.dataset.source}`);
  if (r.dataset.license) out.push(`- License: ${r.dataset.license}`);
  if (r.dataset.citation) out.push(`- Citation: ${r.dataset.citation}`);
  out.push(`- SHA-256: \`${r.dataset.sha256}\``);
  out.push(`- Rows: ${r.dataset.rows}`);
  out.push(`- Plotted: ${r.variable.label}${r.units.display ? ` (${r.units.display})` : ''} by ${r.variable.xLabel}`);
  const sourceText = { documented: "from the dataset's documentation", declared: 'stated in PlotProof', none: 'not stated' }[r.units.source] ?? r.units.source;
  out.push(
    r.units.file
      ? `- Unit of the numbers in the file: ${r.units.file} (${sourceText})${r.units.factor !== 1 ? `; shown in ${r.units.display}, every value ${describeFactor(r.units.factor)}` : '; shown unconverted'}`
      : '- Unit of the numbers in the file: not stated',
  );
  const meas = { ratio: 'zero means none', interval: 'zero is arbitrary', unknown: 'not stated' }[r.variable.measurement] ?? 'not stated';
  out.push(`- Measurement scale of ${r.variable.label}: ${meas}`);
  for (const i of r.dataset.issues) out.push(`- ${i.level === 'info' ? 'Note' : 'Warning'}: ${i.message}`);
  out.push('');
  out.push('## Decisions');
  out.push('');
  out.push(`| Decision | As specified | Alternative: ${mdEscape(r.alternative.label)} |`);
  out.push('|---|---|---|');
  r.specified.decisions.forEach((d, i) => {
    // A report read from disk may be truncated or from another writer, so the
    // alternative's row is not assumed to exist.
    const alt = r.alternative.decisions[i];
    const changed = !!alt && alt.value !== d.value;
    const altCell = alt ? mdEscape(alt.value) : 'not stated';
    out.push(`| ${d.label} | ${mdEscape(d.value)} | ${changed ? '**' : ''}${altCell}${changed ? '**' : ''} |`);
  });
  out.push('');
  const rows = r.specified.rows;
  out.push(
    `Rows used in the chart as specified: ${rows.used} of ${rows.total}. Left out: ${rows.missingY} with no value, ${rows.unparseableY} not numeric, ${rows.missingX} with no ${r.variable.xLabel}, ${rows.excludedOutliers} excluded as flagged.`,
  );
  out.push('');
  out.push(
    `Axis as specified: ${fmt(r.specified.axis.domain[0])} to ${fmt(r.specified.axis.domain[1])}${r.units.display ? ` ${r.units.display}` : ''} (${r.specified.axis.scale})${r.specified.axis.barsDrawnFrom !== null ? `, bars drawn from ${fmt(r.specified.axis.barsDrawnFrom)}` : ''}.`,
  );
  out.push('');
  // A decision the chart could not honour is in the table above but was not
  // drawn. Saying so here keeps the table and the axis line from contradicting
  // each other.
  const notApplied = (sec: { specIssues?: string[] }, which: string): void => {
    for (const m of sec.specIssues ?? []) out.push(`Not applied to the chart ${which}: ${m}`, '');
  };
  notApplied(r.specified, 'as specified');
  notApplied(r.alternative, `"${r.alternative.label}"`);
  out.push('## Values as specified');
  out.push('');
  out.push('| Mark | Value | n | Mean | Median | SD | 95% CI of mean | Drawn |');
  out.push('|---|---|---|---|---|---|---|---|');
  for (const m of r.specified.marks) {
    out.push(
      `| ${mdEscape(m.label)} | ${fmt(m.value)} | ${m.n} | ${fmt(m.mean)} | ${fmt(m.median)} | ${fmt(m.sd)} | ${m.ci95 ? `${fmt(m.ci95[0])} to ${fmt(m.ci95[1])}` : ''} | ${m.visibility} |`,
    );
  }
  out.push('');
  out.push('## Findings');
  out.push('');
  for (const kind of ['discrepancy', 'consider', 'note', 'pass'] as FindingKind[]) {
    const fs = r.findings.filter((f) => f.kind === kind);
    if (!fs.length) continue;
    out.push(`### ${KIND_HEADING[kind]}`);
    out.push('');
    for (const f of fs) {
      if (kind === 'pass') {
        out.push(`- ${f.title}`);
        continue;
      }
      out.push(`#### ${f.title}`);
      out.push('');
      if (f.observed) out.push(`**Observed.** ${f.observed}`, '');
      if (f.why) out.push(`**Why it may matter.** ${f.why}`, '');
      if (f.how.length) {
        out.push('**How it was computed.**', '');
        out.push('```');
        out.push(...f.how);
        out.push('```');
        out.push('');
      }
      if (f.limits) out.push(`**What this does not show.** ${f.limits}`, '');
      if (f.alternatives.length) out.push(`**Alternatives offered.** ${f.alternatives.map((a) => a.label).join('; ')}.`, '');
    }
    if (kind === 'pass') out.push('');
  }
  out.push('## Not evaluated');
  out.push('');
  for (const n of r.notEvaluated) out.push(`- **${n.title}.** ${n.reason}`);
  out.push('');
  const alt = r.alternative.findingCounts;
  out.push('## The alternative chart');
  out.push('');
  out.push(
    `"${r.alternative.label}": ${alt.discrepancy} ${alt.discrepancy === 1 ? 'discrepancy' : 'discrepancies'}, ${alt.consider} ${alt.consider === 1 ? 'point' : 'points'} to consider, ${alt.note} ${alt.note === 1 ? 'note' : 'notes'}.`,
  );
  out.push('');
  // The alternative can be drawn from another column, in which case its counts
  // are about a different variable and its numbers are in a different unit.
  const av = r.alternative.variable;
  if (av && (av.label !== r.variable.label || r.alternative.units.display !== r.units.display)) {
    const au = r.alternative.units;
    out.push(
      `It plots ${av.label}${au.display ? ` (${au.display})` : ''} by ${av.xLabel}, not ${r.variable.label}${r.units.display ? ` (${r.units.display})` : ''} by ${r.variable.xLabel}. Its axis range and any value quoted for it are in ${au.display || 'the unit of the file'}${au.file && au.factor !== 1 ? `, which is the file's ${au.file} ${describeFactor(au.factor)}` : ''}. The two charts' numbers are therefore not comparable as printed.`,
      '',
    );
  }
  if (r.references.length) {
    out.push('## References');
    out.push('');
    for (const ref of r.references) out.push(`- ${ref}`);
    out.push('');
  }
  out.push('## Reproduce');
  out.push('');
  out.push(r.reproduce);
  out.push('');
  return out.join('\n');
}
