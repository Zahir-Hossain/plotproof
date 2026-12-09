/**
 * Regression tests for the second validation pass (10 December 2026).
 *
 * All nine findings of that pass were about DISCLOSURE rather than arithmetic:
 * a sentence asserting more than was computed, a quantity formed when it is
 * undefined, or a check that went silent instead of saying it could not run.
 * `thresholds.ts` promises that the information is always disclosed and only
 * the tier is thresholded, and four of the defects broke that promise.
 *
 * Every expectation here is a written-down literal. None reads its expected
 * value out of the module under test.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze';
import type { Analysis, ChartSpec } from '../../src/core/types';
import { dataset, groupsCsv, meta, spec } from './helpers';

const run = (csv: string, s: Partial<ChartSpec> & Pick<ChartSpec, 'x' | 'y'>): Analysis =>
  analyze(dataset(csv), spec(s), { y: meta(), xLabel: s.x });
const byId = (a: Analysis, id: string) => a.findings.find((f) => f.id === id);

/** Nine "<5" and one 7 in A; ten plain numbers in B. */
const unparseableCsv =
  'g,v\n' + Array(9).fill('A,<5').join('\n') + '\nA,7\n' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `B,${v}`).join('\n') + '\n';
/** The same shape with blanks instead, which always worked. */
const blankCsv =
  'g,v\n' + Array(9).fill('A,').join('\n') + '\nA,7\n' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `B,${v}`).join('\n') + '\n';

describe('unusable rows reach the group-level tests whatever makes them unusable', () => {
  it('names the group, its share and the differential when the rows are unparseable', () => {
    const f = byId(run(unparseableCsv, { x: 'g', y: 'v' }), 'unparseable-y')!;
    expect(f.values.worstGroupShare).toBeCloseTo(0.9, 12);
    expect(f.values.differential).toBeCloseTo(0.9, 12);
    expect(f.values.escalated).toBe(true);
    expect(f.values.shareTestsRun).toBe(true);
    expect(f.observed).toContain('A has no usable value in 90% of its 10 rows');
    expect(f.observed).toContain('rests on 1 row');
    expect(f.how.join(' ')).toContain('difference 90 percentage points');
  });

  it('reports the same shares for unparseable rows as for blanks', () => {
    const u = byId(run(unparseableCsv, { x: 'g', y: 'v' }), 'unparseable-y')!;
    const b = byId(run(blankCsv, { x: 'g', y: 'v' }), 'missing-y')!;
    expect(u.values.worstGroupShare).toEqual(b.values.worstGroupShare);
    expect(u.values.differential).toEqual(b.values.differential);
    expect(u.values.escalated).toEqual(b.values.escalated);
  });

  it('counts retained rows off the model, not by subtracting the missing tally', () => {
    // A: 6 blank, 3 "<5", 1 usable -> the mark rests on exactly 1 row, not 4.
    const csv =
      'g,v\n' + Array(6).fill('A,').join('\n') + '\n' + Array(3).fill('A,<5').join('\n') + '\nA,7\n' +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `B,${v}`).join('\n') + '\n';
    const a = run(csv, { x: 'g', y: 'v' });
    expect(a.model.marks.find((m) => m.key === 'A')!.stats.n).toBe(1);
    const f = byId(a, 'missing-y')!;
    expect(f.observed).toContain('rests on 1 row');
    expect(f.observed).not.toContain('rests on 4 rows');
    expect(f.values.worstGroupShare).toBeCloseTo(0.9, 12);
  });

  it('reports no differential, rather than zero, when too few groups are sizable', () => {
    const f = byId(run('g,v\nA,\nA,\nA,\nA,1\nB,1\nB,2\nB,3\nB,4\n', { x: 'g', y: 'v' }), 'missing-y')!;
    expect(f.values.differential).toBeNull();
    expect(f.values.worstGroupShare).toBeNull();
    expect(f.values.shareTestsRun).toBe(false);
    expect(f.how.join(' ')).toContain('share and difference tests were not run');
  });
});

describe('the uncertainty check claims separation only over pairs it evaluated', () => {
  it('does not claim every pair is separated when no pair is computable', () => {
    const f = byId(run(groupsCsv({ A: [5, 5, 5], B: [7, 7, 7] }), { x: 'g', y: 'v', interval: 'none' }), 'uncertainty')!;
    expect(f.values.notComputablePairs).toBe(1);
    expect(f.values.resolvedPairs).toBe(0);
    expect(f.observed).not.toContain('Every pair of neighbouring groups is separated');
    expect(f.observed).toContain('No pair of neighbouring groups could be compared');
  });

  it('states the n range over every drawn mark, including groups of one', () => {
    const f = byId(
      run(groupsCsv({ A: [10], B: [20, 21, 22], C: [30, 31, 32] }), { x: 'g', y: 'v', interval: 'none' }),
      'uncertainty',
    )!;
    expect(f.values.minN).toBe(1);
    expect(f.values.maxN).toBe(3);
    expect(f.observed).toContain('summarizes 1 to 3 observations');
    expect(f.observed).not.toContain('summarizes 3 observations');
  });

  it('still claims separation when every pair was computable', () => {
    const f = byId(
      run(groupsCsv({ A: [1, 2, 3], B: [40, 41, 42] }), { x: 'g', y: 'v', interval: 'none' }),
      'uncertainty',
    )!;
    expect(f.values.notComputablePairs).toBe(0);
    expect(f.values.resolvedPairs).toBe(1);
    expect(f.observed).toContain('Every pair of neighbouring groups is separated');
  });
});

describe('a relative change needs a usable baseline', () => {
  it('gives the absolute change, not Infinity, when the baseline is zero', () => {
    // Ten 2s and one -20: the group mean is exactly 0.
    const csv = 'g,v\n' + Array(10).fill('A,2').join('\n') + '\nA,-20\n';
    const f = byId(run(csv, { x: 'g', y: 'v' }), 'outliers')!;
    expect(f.observed).not.toMatch(/Infinity/);
    expect(f.observed).toContain('no percentage, because the mean is zero');
    expect(f.values.largestRelativeChange).toBeNull();
  });

  it('suppresses the percentage when the summary changes sign', () => {
    const csv = 'g,v\n' + Array(9).fill('A,100').join('\n') + '\nA,-5000\n';
    const f = byId(run(csv, { x: 'g', y: 'v' }), 'outliers')!;
    expect(f.observed).toContain('no percentage, because the mean changes sign');
    expect(f.values.largestRelativeChange).toBeNull();
  });

  it('still reports a percentage when the baseline is usable', () => {
    const csv = 'g,v\n' + Array(10).fill('A,10').join('\n') + '\nA,200\n';
    const f = byId(run(csv, { x: 'g', y: 'v' }), 'outliers')!;
    expect(f.values.largestRelativeChange).not.toBeNull();
    expect(f.observed).toMatch(/\(-?[+−]?[\d.]+%\)/);
  });
});

describe('zero variance below the reporting threshold is disclosed, not dropped', () => {
  it('raises a note when two identical values are drawn with a zero-width interval', () => {
    const a = run(groupsCsv({ A: [5, 5], B: [7, 7] }), { x: 'g', y: 'v', interval: 'ci95' });
    expect(a.model.marks.map((m) => m.interval)).toEqual([
      [5, 5],
      [7, 7],
    ]);
    const f = byId(a, 'zero-variance')!;
    expect(f.kind).toBe('note');
    expect(f.values.belowThreshold).toBe(true);
    expect(f.values.intervalsDrawn).toBe(true);
    expect(f.observed).toContain('zero width');
  });

  it('records a not-evaluated entry when no interval is drawn', () => {
    const a = run(groupsCsv({ A: [5, 5], B: [7, 7] }), { x: 'g', y: 'v', interval: 'none' });
    expect(byId(a, 'zero-variance')).toBeUndefined();
    const ne = a.notEvaluated.find((n) => n.id === 'zero-variance');
    expect(ne).toBeDefined();
    expect(ne!.reason).toContain('too few to tell replication from duplication');
  });

  it('still raises a Consider at three identical values', () => {
    const f = byId(run(groupsCsv({ A: [5, 5, 5], B: [7, 7, 7] }), { x: 'g', y: 'v', interval: 'ci95' }), 'zero-variance')!;
    expect(f.kind).toBe('consider');
    expect(f.values.belowThreshold).toBeUndefined();
  });
});
