import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze';
import { parseCsv } from '../../src/core/csv';
import { buildReport, reportToMarkdown } from '../../src/core/report';
import { restoreFromReport } from '../../src/core/restore';
import type { AuditReport, ReportInput } from '../../src/core/report';
import type { ChartSpec, ColumnProfile, Dataset, VariableMeta } from '../../src/core/types';
import { loadSample, spec } from './helpers';

/**
 * The audit report is the artefact PlotProof asks to be trusted: it is shared,
 * read by people and by other tools, and read back by PlotProof itself. These
 * tests are about agreement between the three — the JSON, the prose, and the
 * chart a restore rebuilds.
 */

const penguins = loadSample('penguins.csv');
const grams: VariableMeta = { label: 'Body mass', unit: 'g', measurement: 'ratio', unitSource: 'documented' };
const flipper: VariableMeta = { label: 'Flipper length', unit: 'mm', measurement: 'ratio' };

function report(
  s: ChartSpec,
  alt: ChartSpec,
  y: VariableMeta,
  opts: { altY?: VariableMeta; xLabel?: string; sha256?: string; label?: string } = {},
): AuditReport {
  const xLabel = opts.xLabel ?? 'Species';
  const input: ReportInput = {
    toolVersion: 'test',
    generatedAt: '2026-01-01T00:00:00.000Z',
    dataset: { name: 'penguins.csv', source: 'test', sha256: opts.sha256 ?? 'aaa', rows: penguins.rowCount, columns: [], issues: [] },
    y,
    xLabel,
    specified: { spec: s, analysis: analyze(penguins, s, { y, xLabel }) },
    alternative: {
      spec: alt,
      analysis: analyze(penguins, alt, { y: opts.altY ?? y, xLabel }),
      label: opts.label ?? 'Alternative',
      ...(opts.altY ? { y: opts.altY } : {}),
    },
  };
  return buildReport(input);
}

/** A report as it comes back off disk: JSON, with no types and no guarantees. */
const onDisk = (r: AuditReport): Record<string, unknown> => JSON.parse(JSON.stringify(r));

describe('a report does not claim a decision the chart did not use', () => {
  const y: VariableMeta = { label: 'Bill length', unit: 'mm', measurement: 'ratio' };
  const bad = spec({ x: 'species', y: 'bill_length_mm', yMin: 4299 });

  it('records the limits the chart discarded, in the JSON and in the prose', () => {
    const r = report(bad, spec({ x: 'species', y: 'bill_length_mm' }), y);
    // The chart drew the automatic range, not 4299.
    expect(r.specified.axis.domain).toEqual([0, 50]);
    expect(r.specified.spec.yMin).toBe(4299);
    expect(r.specified.specIssues).toEqual(['The axis maximum must be greater than the minimum; the automatic range is used instead.']);
    const md = reportToMarkdown(r);
    expect(md).toContain('Not applied to the chart as specified: The axis maximum must be greater than the minimum; the automatic range is used instead.');
  });

  it('does the same for a log axis whose floor cannot be used', () => {
    const logSpec = spec({ x: 'species', y: 'bill_length_mm', yScale: 'log', yMin: 0 });
    const r = report(logSpec, logSpec, y);
    expect(r.specified.specIssues).toEqual(['A logarithmic axis cannot start at zero or below; the automatic floor is used instead.']);
    expect(reportToMarkdown(r)).toContain('Not applied to the chart as specified: A logarithmic axis cannot start at zero');
  });

  it('says nothing when every decision was honoured', () => {
    const ok = spec({ x: 'species', y: 'bill_length_mm' });
    const r = report(ok, ok, y);
    expect(r.specified.specIssues).toEqual([]);
    expect(reportToMarkdown(r)).not.toContain('Not applied to the chart');
  });

  it("reports the alternative chart's discarded limits under its own name", () => {
    const ok = spec({ x: 'species', y: 'bill_length_mm' });
    const r = report(ok, bad, y, { label: 'Zoomed' });
    expect(r.alternative.specIssues.length).toBe(1);
    expect(reportToMarkdown(r)).toContain('Not applied to the chart "Zoomed": The axis maximum must be greater');
  });
});

describe('the two charts can be in different units, and the report says which', () => {
  const s = spec({ x: 'species', y: 'body_mass_g' });
  const alt = spec({ x: 'species', y: 'flipper_length_mm' });
  const kilos: VariableMeta = { ...grams, displayUnit: 'kg' };

  it('gives each chart its own variable and units', () => {
    const r = report(s, alt, kilos, { altY: flipper });
    expect(r.specified.units).toEqual({ file: 'g', display: 'kg', factor: 0.001, source: 'documented' });
    expect(r.alternative.units).toEqual({ file: 'mm', display: 'mm', factor: 1, source: 'declared' });
    expect(r.specified.variable.label).toBe('Body mass');
    expect(r.alternative.variable.label).toBe('Flipper length');
    // The alternative's own numbers are in its own unit, 189.95 mm, not kg.
    expect(r.alternative.marks[0]!.value).toBeCloseTo(189.9536, 3);
  });

  it('says so in the prose, where the finding counts are quoted', () => {
    const md = reportToMarkdown(report(s, alt, kilos, { altY: flipper }));
    expect(md).toContain('It plots Flipper length (mm) by Species, not Body mass (kg) by Species.');
    expect(md).toContain("The two charts' numbers are therefore not comparable as printed.");
  });

  it('keeps quiet when both charts plot the same column', () => {
    const md = reportToMarkdown(report(s, spec({ x: 'species', y: 'body_mass_g', yMin: null }), kilos));
    expect(md).not.toContain('It plots');
  });

  it('restores the alternative column with its own label, unit and scale', () => {
    const r = restoreFromReport(onDisk(report(s, alt, kilos, { altY: flipper })), penguins, 'aaa', {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.altY).toEqual({ label: 'Flipper length', unit: 'mm', measurement: 'ratio', unitSource: 'declared' });
    expect(r.state.y.label).toBe('Body mass');
  });

  it("treats the alternative's unit provenance by the same rule as the specified chart's", () => {
    const documentedFlipper: VariableMeta = { ...flipper, unitSource: 'documented' };
    const r = report(s, alt, kilos, { altY: documentedFlipper });
    expect(r.alternative.units.source).toBe('documented');
    const same = restoreFromReport(onDisk(r), penguins, 'aaa', {});
    expect(same.ok && same.state.altY?.unitSource).toBe('documented');
    const other = restoreFromReport(onDisk(r), penguins, 'bbb', {});
    expect(other.ok && other.state.altY?.unitSource).toBe('declared');
  });

  it('warns when a report records no variable for a different alternative column', () => {
    const j = onDisk(report(s, alt, kilos, { altY: flipper }));
    delete (j.alternative as Record<string, unknown>).variable;
    const r = restoreFromReport(j, penguins, 'aaa', {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.altY).toBeNull();
    expect(r.state.warnings.join(' ')).toContain(
      'The alternative chart plots "flipper_length_mm", a different column, and the report does not record that column\'s label, unit or measurement scale.',
    );
  });
});

describe('a restore reports what it changed', () => {
  const s = spec({ x: 'species', y: 'body_mass_g' });

  it('has nothing to report when the restore is exact', () => {
    const declared: VariableMeta = { label: 'Body mass', unit: 'g', measurement: 'ratio', unitSource: 'declared' };
    const r = restoreFromReport(onDisk(report(s, s, declared)), penguins, 'aaa', { body_mass_g: declared });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // The version of the writer is information, not a warning: a caller must
    // be able to use an empty warnings list as an exactness test.
    expect(r.state.warnings).toEqual([]);
    expect(r.state.reportVersion).toBe('test');
  });

  it('reports a display unit as the conversion it is', () => {
    const inOunces: VariableMeta = { label: 'Mass', unit: 'lb', measurement: 'ratio', unitSource: 'declared', displayUnit: 'oz' };
    const onFile: VariableMeta = { label: 'Mass', unit: 'g', measurement: 'ratio', unitSource: 'declared' };
    const r = restoreFromReport(onDisk(report(s, s, inOunces)), penguins, 'aaa', { body_mass_g: onFile });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const all = r.state.warnings.join(' ');
    expect(all).toContain("The report shows values in oz, so every value drawn and both axis limits are the file's lb × 16.");
    // The relabelling sentence must not deny the conversion the same call applied.
    expect(all).not.toContain('no value was converted');
  });

  it('reports a measurement scale it could not read, because a finding depends on it', () => {
    const years: VariableMeta = { label: 'Year', unit: '', measurement: 'interval' };
    const ys = spec({ x: 'species', y: 'year' });
    const r = report(ys, ys, years);
    expect(r.findings.some((f) => f.id === 'measurement-scale')).toBe(true);

    const cases = [
      {
        how: 'absent',
        mutate: (j: Record<string, unknown>) => delete (j.variable as Record<string, unknown>).measurement,
        says: 'The report does not state whether zero means none for these values, so the measurement scale was taken as not stated.',
      },
      {
        how: 'unrecognised',
        mutate: (j: Record<string, unknown>) => ((j.variable as Record<string, unknown>).measurement = 'Interval'),
        says: 'The report gives the measurement scale as "Interval", which PlotProof does not recognise, so it was taken as not stated.',
      },
    ] as const;
    for (const { how, mutate, says } of cases) {
      const j = onDisk(r);
      mutate(j);
      const back = restoreFromReport(j, penguins, 'aaa', {});
      expect(back.ok, how).toBe(true);
      if (!back.ok) return;
      expect(back.state.y.measurement, how).toBe('unknown');
      expect(back.state.warnings.join(' '), how).toContain(says);
      expect(back.state.warnings.join(' '), how).toContain('Checks that depend on it were not applied');
      // And the loss is real: the finding the report carried is gone.
      const after = analyze(penguins, back.state.spec, { y: back.state.y, xLabel: back.state.xLabel });
      expect(after.findings.some((f) => f.id === 'measurement-scale'), how).toBe(false);
    }
  });

  it('keeps a documented unit documented for the same file, and not for another', () => {
    const r = report(s, s, grams);
    expect(r.units.source).toBe('documented');
    const same = restoreFromReport(onDisk(r), penguins, 'aaa', {});
    expect(same.ok && same.state.y.unitSource).toBe('documented');
    expect(same.ok && same.state.warnings).toEqual([]);
    // Re-exporting what was restored must not change the report's own wording.
    if (same.ok) {
      const again = report(same.state.spec, same.state.alternative, same.state.y);
      expect(again.units).toEqual(r.units);
      expect(reportToMarkdown(again)).toContain("Unit of the numbers in the file: g (from the dataset's documentation)");
    }
    const other = restoreFromReport(onDisk(r), penguins, 'bbb', {});
    expect(other.ok).toBe(true);
    if (!other.ok) return;
    expect(other.state.y.unitSource).toBe('declared');
    expect(other.state.warnings.join(' ')).toContain("The report takes its unit (g) from the dataset's documentation. This is not the file the report was made from");
  });

  it('names both units when a display unit cannot be reached from the one it kept', () => {
    const minutes: VariableMeta = { label: 'Time', unit: 's', measurement: 'ratio', unitSource: 'declared', displayUnit: 'min' };
    const documented: VariableMeta = { label: 'Mass', unit: 'g', measurement: 'ratio', unitSource: 'documented' };
    const r = restoreFromReport(onDisk(report(s, s, minutes)), penguins, 'aaa', { body_mass_g: documented });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe(
      'The report shows values in min and states the numbers in its file are in s, but this dataset is documented in g, from which min cannot be reached. Its axis limits would be in the wrong unit, so it was not applied.',
    );
  });
});

describe('a column name resolves to the column the chart will use', () => {
  it('gives repeated headers distinct names', () => {
    const { dataset, issues } = parseCsv('g,v (2),v,v\na,x,p,2\nb,y,q,4\n', 't.csv');
    expect(dataset!.columns.map((c) => c.name)).toEqual(['g', 'v (2)', 'v', 'v (3)']);
    expect(issues.map((i) => i.message)).toEqual(['Column 4 repeats the name "v"; it is called "v (3)".']);
  });

  /**
   * A Dataset is a plain value, and `buildModel` resolves a column by the FIRST
   * match on the name. parseCsv no longer produces two columns of one name, so
   * this is the only way to reach the resolution rule itself — and without it
   * the check below passes whether restore.ts resolves the column or merely
   * looks the name up in a set of numeric names.
   */
  it('refuses a repeated name whose first column is not numeric', () => {
    const col = (name: string, index: number, type: ColumnProfile['type'], values: (number | string | null)[]): ColumnProfile => ({
      name,
      index,
      type,
      values,
      missing: 0,
      unparseable: 0,
      unparseableExamples: [],
      unparseableRows: [],
      distinct: new Set(values).size,
    });
    const twins: Dataset = {
      name: 'twins.csv',
      rowCount: 2,
      columns: [col('g', 0, 'category', ['a', 'b']), col('v', 1, 'category', ['x', 'y']), col('v', 2, 'number', [2, 4])],
      issues: [],
      delimiter: ',',
      decimalComma: false,
    };
    const j = {
      schema: 'plotproof-audit/1',
      tool: { name: 'PlotProof', version: 'test' },
      variable: { label: 'v', unit: '', measurement: 'ratio', xLabel: 'g' },
      dataset: { sha256: 'aaa' },
      specified: { spec: spec({ x: 'g', y: 'v' }) },
      alternative: { spec: spec({ x: 'g', y: 'v' }), label: 'Alt' },
    };
    const r = restoreFromReport(j, twins, 'aaa', {});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe('The report puts "v" on the value axis, but in this file it does not hold numbers.');
  });

  it('refuses a value column that is not numeric where the chart would resolve it', () => {
    const { dataset } = parseCsv('g,v (2),v,v\na,x,p,2\nb,y,q,4\n', 't.csv');
    const j = {
      schema: 'plotproof-audit/1',
      tool: { name: 'PlotProof', version: 'test' },
      variable: { label: 'v', unit: '', measurement: 'ratio', xLabel: 'g' },
      dataset: { sha256: 'aaa' },
      specified: { spec: spec({ x: 'g', y: 'v (2)' }) },
      alternative: { spec: spec({ x: 'g', y: 'v (2)' }), label: 'Alt' },
    };
    const r = restoreFromReport(j, dataset!, 'aaa', {});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe('The report puts "v (2)" on the value axis, but in this file it does not hold numbers.');
  });
});

describe('reportToMarkdown accepts a report it did not just build', () => {
  const s = spec({ x: 'species', y: 'body_mass_g' });

  it('does not throw on a truncated decisions list', () => {
    const j = onDisk(report(s, s, grams)) as unknown as AuditReport;
    j.alternative.decisions = j.alternative.decisions.slice(0, 3);
    expect(() => reportToMarkdown(j)).not.toThrow();
    expect(reportToMarkdown(j)).toContain('| Intervals | None | not stated |');
  });

  it('prints an unrecognised measurement scale as not stated, not as undefined', () => {
    const j = onDisk(report(s, s, grams)) as unknown as AuditReport;
    (j.variable as unknown as Record<string, unknown>).measurement = 'ordinal';
    expect(reportToMarkdown(j)).toContain('- Measurement scale of Body mass: not stated');
    expect(reportToMarkdown(j)).not.toContain('undefined');
  });
});
