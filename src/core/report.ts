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
  alternative: { spec: ChartSpec; analysis: Analysis; label: string };
}

interface ChartSection {
  spec: ChartSpec;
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
}

export interface AuditReport {
  schema: 'plotproof-audit/1';
  tool: { name: 'PlotProof'; version: string };
  generatedAt: string;
  dataset: ReportInput['dataset'];
  variable: VariableMeta & { xLabel: string };
  /** How the numbers on the charts relate to the numbers in the file. */
  units: { file: string; display: string; factor: number; source: string };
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

function section(spec: ChartSpec, analysis: Analysis): ChartSection {
  const counts: Record<FindingKind, number> = { discrepancy: 0, consider: 0, note: 0, pass: 0 };
  for (const f of analysis.findings) counts[f.kind]++;
  return {
    spec,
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
  const resolved = resolveUnits(input.y.unit, input.y.displayUnit);
  if (typeof resolved === 'string') throw new Error(resolved);
  return {
    schema: 'plotproof-audit/1',
    tool: { name: 'PlotProof', version: input.toolVersion },
    generatedAt: input.generatedAt,
    dataset: input.dataset,
    variable: { ...input.y, xLabel: input.xLabel },
    units: {
      file: resolved.fileUnit,
      display: resolved.displayUnit,
      factor: resolved.factor,
      source: input.y.unitSource ?? (input.y.unit ? 'declared' : 'none'),
    },
    specified: section(specified.spec, specified.analysis),
    alternative: { ...section(alternative.spec, alternative.analysis), label: alternative.label },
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
  const meas = { ratio: 'zero means none', interval: 'zero is arbitrary', unknown: 'not stated' }[r.variable.measurement];
  out.push(`- Measurement scale of ${r.variable.label}: ${meas}`);
  for (const i of r.dataset.issues) out.push(`- ${i.level === 'info' ? 'Note' : 'Warning'}: ${i.message}`);
  out.push('');
  out.push('## Decisions');
  out.push('');
  out.push(`| Decision | As specified | Alternative: ${mdEscape(r.alternative.label)} |`);
  out.push('|---|---|---|');
  r.specified.decisions.forEach((d, i) => {
    const alt = r.alternative.decisions[i]!;
    const changed = alt.value !== d.value;
    out.push(`| ${d.label} | ${mdEscape(d.value)} | ${changed ? '**' : ''}${mdEscape(alt.value)}${changed ? '**' : ''} |`);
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
