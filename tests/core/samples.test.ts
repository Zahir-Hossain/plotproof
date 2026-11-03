import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import reference from '../fixtures/reference.json';
import { analyze } from '../../src/core/analyze';
import { buildReport, reportToMarkdown } from '../../src/core/report';
import { restoreFromReport } from '../../src/core/restore';
import { SAMPLES } from '../../src/app/samples';
import { parseCsv } from '../../src/core/csv';
import type { Analysis } from '../../src/core/types';
// @ts-expect-error: plain JavaScript module without type declarations
import { clinicVisits, reactionTimes } from '../../scripts/generate-samples.mjs';
import { ROOT } from './helpers';

function analyzeSample(id: string): Analysis {
  const s = SAMPLES.find((x) => x.id === id)!;
  const { dataset } = parseCsv(s.csv, s.file);
  const meta = s.columns[s.spec.y]!;
  return analyze(dataset!, s.spec, { y: meta, xLabel: s.columns[s.spec.x]?.label ?? s.spec.x });
}

const byId = (a: Analysis, id: string) => a.findings.find((f) => f.id === id);

describe('Palmer penguins (real data) against SciPy', () => {
  const a = analyzeSample('penguins');

  it('group statistics match the reference', () => {
    for (const m of a.model.marks) {
      const ref = reference.penguins.groups[m.key as keyof typeof reference.penguins.groups];
      expect(m.stats.n).toBe(ref.n);
      expect(m.stats.mean).toBeCloseTo(ref.mean, 9);
      expect(m.stats.sd).toBeCloseTo(ref.sd!, 8);
      expect(m.stats.median).toBe(ref.median);
      expect(m.stats.ciLower!).toBeCloseTo(ref.ci95!.lower, 8);
      expect(m.stats.ciUpper!).toBeCloseTo(ref.ci95!.upper, 8);
    }
    expect(a.model.rows.missingY).toBe(reference.penguins.missingBodyMass);
  });

  it('reports the truncated bars with the correct lie factor', () => {
    const f = byId(a, 'bar-proportion')!;
    const adelie = reference.penguins.groups.Adelie.mean;
    const gentoo = reference.penguins.groups.Gentoo.mean;
    expect(f.kind).toBe('discrepancy');
    expect(f.values.lieFactor as number).toBeCloseTo(adelie / (adelie - 3500), 9);
    expect(f.values.drawnRatio as number).toBeCloseTo((gentoo - 3500) / (adelie - 3500), 9);
    expect(f.values.shortestLabel).toBe('Adelie');
    expect(f.values.longestLabel).toBe('Gentoo');
  });

  it('finds that Chinstrap and Adelie are not distinguishable, matching the SciPy Welch interval', () => {
    const f = byId(a, 'uncertainty')!;
    expect(f.kind).toBe('consider');
    expect(f.values.unresolvedPairs).toBe(1);
    const ref = reference.penguins.welch.find((w) => w.name === 'Chinstrap minus Adelie')!;
    const line = f.how.find((h) => h.startsWith('Chinstrap − Adelie'))!;
    const [lower, upper] = /\[(.+), (.+)\]/.exec(line)!.slice(1).map((t) => Number(t.replace('−', '-').replace(/,/g, '')));
    expect(lower).toBeCloseTo(ref.lower, 2);
    expect(upper).toBeCloseTo(ref.upper, 1);
  });

  it('notes the two rows without body mass', () => {
    expect(byId(a, 'missing-y')!.values.missingY).toBe(2);
  });
});

describe('synthetic samples', () => {
  it('are reproduced byte for byte by the seeded generator', () => {
    expect(clinicVisits()).toBe(readFileSync(join(ROOT, 'data/samples/clinic-visits.csv'), 'utf8'));
    expect(reactionTimes()).toBe(readFileSync(join(ROOT, 'data/samples/reaction-times.csv'), 'utf8'));
  });

  it('clinic visits: four missing months crossed by the line, and the backlog spike', () => {
    const a = analyzeSample('clinic');
    const gaps = byId(a, 'gaps')!;
    expect(gaps.kind).toBe('consider');
    expect(gaps.values).toMatchObject({ missing: 4, gaps: 2, explicit: 1 });
    const spike = byId(a, 'outliers')!;
    expect(spike.values).toMatchObject({ flagged: 1, setsAxis: true });
    expect(spike.observed).toContain('Mar 2023');
  });

  it('reaction times: truncation, influence, mean versus median and uncertainty', () => {
    const a = analyzeSample('reaction');
    expect(byId(a, 'bar-proportion')!.kind).toBe('discrepancy');
    expect(byId(a, 'outliers')!.values.orderChanges).toBe(true);
    expect(byId(a, 'mean-median')!.kind).toBe('consider');
    expect(byId(a, 'uncertainty')!.kind).toBe('consider');
  });
});

describe('audit report', () => {
  it('is deterministic and complete', () => {
    const s = SAMPLES[0]!;
    const a = analyzeSample('penguins');
    const altSpec = { ...s.spec, yMin: null };
    const { dataset } = parseCsv(s.csv, s.file);
    const alt = analyze(dataset!, altSpec, { y: s.columns[s.spec.y]!, xLabel: 'Species' });
    const input = {
      toolVersion: 'test',
      generatedAt: '2026-01-01T00:00:00.000Z',
      dataset: { name: s.file, source: s.source, sha256: 'abc', rows: dataset!.rowCount, columns: [], issues: [] },
      y: s.columns[s.spec.y]!,
      xLabel: 'Species',
      specified: { spec: s.spec, analysis: a },
      alternative: { spec: altSpec, analysis: alt, label: 'Start the axis at zero' },
    };
    const r1 = buildReport(input);
    const r2 = buildReport(input);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(r1.differences).toEqual([{ decision: 'Axis from', specified: '3500', alternative: 'Automatic' }]);
    expect(r1.alternative.findingCounts.discrepancy).toBe(0);
    const md = reportToMarkdown(r1);
    expect(md).toContain('## Not evaluated');
    expect(md).toContain('Lie factor');
    expect(md).not.toContain('—');
  });
});

describe('restore from a report', () => {
  const s = SAMPLES[0]!;
  const { dataset } = parseCsv(s.csv, s.file);
  const y = { label: 'Body mass', unit: 'g', measurement: 'ratio' as const };
  const altSpec = { ...s.spec, kind: 'dot' as const, interval: 'ci95' as const };
  const report = buildReport({
    toolVersion: 'test',
    generatedAt: '2026-01-01T00:00:00.000Z',
    dataset: { name: s.file, source: s.source, sha256: 'aaa', rows: dataset!.rowCount, columns: [], issues: [] },
    y,
    xLabel: 'Species',
    specified: { spec: s.spec, analysis: analyze(dataset!, s.spec, { y, xLabel: 'Species' }) },
    alternative: { spec: altSpec, analysis: analyze(dataset!, altSpec, { y, xLabel: 'Species' }), label: 'Dots with intervals' },
  });

  it('round trips every decision through JSON', () => {
    const r = restoreFromReport(JSON.parse(JSON.stringify(report)), dataset!, 'aaa');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.spec).toEqual(s.spec);
    expect(r.state.alternative).toEqual(altSpec);
    expect(r.state.alternativeLabel).toBe('Dots with intervals');
    expect(r.state.y).toEqual({ ...y, unitSource: 'declared' });
    expect(r.state.warnings.some((w) => w.includes('different file'))).toBe(false);
  });

  it('warns when the file differs, and refuses what it cannot apply', () => {
    const r = restoreFromReport(JSON.parse(JSON.stringify(report)), dataset!, 'bbb');
    expect(r.ok && r.state.warnings[0]).toContain('different file');
    expect(restoreFromReport({ schema: 'other' }, dataset!, 'aaa').ok).toBe(false);
    const wrongColumn = JSON.parse(JSON.stringify(report));
    wrongColumn.specified.spec.y = 'height_cm';
    const bad = restoreFromReport(wrongColumn, dataset!, 'aaa');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('height_cm');
    const badValue = JSON.parse(JSON.stringify(report));
    badValue.alternative.spec.yMin = 'zero';
    expect(restoreFromReport(badValue, dataset!, 'aaa').ok).toBe(false);
  });
});
