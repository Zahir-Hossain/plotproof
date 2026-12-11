/**
 * Regression tests for the third validation pass (11 December 2026).
 *
 * The pass asked one question of every finding: does the sentence it prints
 * assert exactly what was computed? The numerical core was taken as sound --
 * an independent re-derivation of all 365 statistical fixtures had already
 * found no mismatch -- so every defect below is about a CLAIM:
 *
 *   - a universal statement ranging over a set the defect had emptied,
 *   - a threshold deciding whether the reader is told rather than how loudly,
 *   - a check returning silence or a default where "could not be evaluated" is
 *     the honest answer,
 *   - a quantity suppressed as undefined when it is defined,
 *   - a tier that cannot be reproduced from the arithmetic the finding shows.
 *
 * Every expectation here is a written-down literal. None reads its expected
 * value out of the module under test.
 */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze';
import type { Analysis, ChartSpec } from '../../src/core/types';
import { dataset, meta, spec } from './helpers';

const run = (csv: string, s: Partial<ChartSpec> & Pick<ChartSpec, 'x' | 'y'>): Analysis =>
  analyze(dataset(csv), spec(s), { y: meta(), xLabel: s.x });
const byId = (a: Analysis, id: string) => a.findings.find((f) => f.id === id);
const notEval = (a: Analysis, id: string) => a.notEvaluated.find((n) => n.id === id);
const allText = (a: Analysis) =>
  a.findings.map((f) => `${f.title} ${f.observed ?? ''} ${(f.how ?? []).join(' ')}`).join(' || ');

describe('zero variance: the threshold sets the tier, not whether the group is mentioned', () => {
  // A has 3 identical rows, B has 2. Both draw an error bar of zero width.
  const csv = 'g,v\nA,5\nA,5\nA,5\nB,9\nB,9\nC,1\nC,2\nC,3\nC,4\n';
  const s = { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', interval: 'ci95' } as const;

  it('reports the 2-row group alongside the 3-row group', () => {
    const f = byId(run(csv, s), 'zero-variance')!;
    expect(f.values.groups).toBe(2);
    expect(f.values.groupsAtOrAboveThreshold).toBe(1);
    expect(f.values.groupsBelowThreshold).toBe(1);
    expect(f.title).toBe('2 groups have no variation at all in value');
    expect(f.observed).toContain('B (2 rows, all 9)');
    expect(f.marks).toContain('B');
  });

  it('no longer tells the reader that two identical values are not remarked on', () => {
    const f = byId(run(csv, s), 'zero-variance')!;
    expect(f.how.join(' ')).not.toContain('two identical values are not remarked on');
    expect(f.how.join(' ')).toContain('The tier is set by the group of 3 rows or more; smaller groups are reported, not escalated');
    expect(f.how.join(' ')).not.toContain('the 1 group of 3 rows');
  });

  it('states the pair count once, not twice in one sentence', () => {
    // Khulna has 3 identical rows, so the pair touching it has no spread.
    const csv = 'g,v\nRajshahi,3.1\nRajshahi,3.4\nRajshahi,2.9\nKhulna,2.2\nKhulna,2.2\nKhulna,2.2\nBarisal,2.8\nBarisal,2.8\n';
    const f = byId(run(csv, { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', interval: 'none' }), 'uncertainty')!;
    expect(f.observed).toContain('1 neighbouring pair could not be compared: it has a group with no variation to estimate from.');
    expect(f.observed).not.toContain('compared: 1 pair has');
  });

  it('writes "the one pair", not "the 1 pair", for a single comparison', () => {
    // The shape that showed this on screen: one comparable pair, resolved, and
    // one pair between two groups that both have zero variance.
    const csv = 'g,v\nRajshahi,3.1\nRajshahi,3.4\nRajshahi,2.9\nRajshahi,3.2\nKhulna,2.2\nKhulna,2.2\nKhulna,2.2\nBarisal,2.8\nBarisal,2.8\n';
    const f = byId(run(csv, { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', interval: 'none' }), 'uncertainty')!;
    expect(f.observed).toContain('The one pair that could be compared is separated by more than its uncertainty.');
    expect(f.observed).not.toContain('The 1 pair that could be compared');
  });

  it('names both reasons separately when both apply', () => {
    const csv = 'g,v\nA,100\nB,50\nB,50\nB,50\nC,40\nC,40\nC,40\n';
    const f = byId(run(csv, { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', interval: 'none' }), 'uncertainty')!;
    expect(f.values.pairsWithTooFewObservations).toBe(1);
    expect(f.values.pairsWithNoSpread).toBe(1);
    expect(f.observed).toContain('1 pair has a group with fewer than two observations and 1 pair has a group with no variation to estimate from');
  });

  it('keeps the Consider tier, which the larger group earns', () => {
    expect(byId(run(csv, s), 'zero-variance')!.kind).toBe('consider');
  });
});

describe('hidden values: no universal claim over a set the defect emptied', () => {
  // Every row of A is blank, so A reaches the chart with nothing to draw.
  const csv = 'g,v\nA,\nA,\nA,\nA,\nA,\nB,1\nB,2\nB,3\nB,4\nB,5\n';
  const s = { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean' } as const;

  it('records the undrawn group on the model instead of dropping it', () => {
    const a = run(csv, s);
    expect(a.model.marks.map((m) => m.key)).toEqual(['B']);
    expect(a.model.undrawn).toEqual([{ key: 'A', label: 'A', rows: 5, reason: 'unusable' }]);
  });

  it('does not pass "Every value falls inside the axis range and is drawn."', () => {
    const a = run(csv, s);
    expect(byId(a, 'hidden-values')).toBeUndefined();
    expect(allText(a)).not.toContain('Every value falls inside the axis range');
  });

  it('says instead that it could not be assessed, and names the group', () => {
    const n = notEval(run(csv, s), 'hidden-values')!;
    expect(n.reason).toContain('A (5 rows) is not drawn at all');
    expect(n.reason).toContain('no row of its own carries a readable value');
  });

  it('still passes when every group is drawn', () => {
    const a = run('g,v\nA,1\nA,2\nB,3\nB,4\n', s);
    expect(a.model.undrawn).toEqual([]);
    expect(byId(a, 'hidden-values')!.title).toBe('Every value falls inside the axis range and is drawn.');
  });

  it('missing-y says the group is not drawn rather than resting on 0 rows', () => {
    const f = byId(run(csv, s), 'missing-y')!;
    expect(f.observed).toContain('and it is not drawn at all');
    expect(f.observed).not.toContain('rests on 0 rows');
  });
});

describe('uncertainty: pairs are formed over every drawn mark', () => {
  // B (n=5) and C (n=5) are estimable; A (n=1, value 50) ranks between them.
  const csv = 'g,v\nB,100\nB,101\nB,99\nB,100\nB,100\nA,50\nC,1\nC,2\nC,1\nC,2\nC,1\n';
  const s = { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', interval: 'none' } as const;

  it('counts the pairs that touch a group of n < 2 instead of deleting them', () => {
    const f = byId(run(csv, s), 'uncertainty')!;
    expect(f.values.pairs).toBe(2);
    expect(f.values.notComputablePairs).toBe(2);
    expect(f.values.pairsWithTooFewObservations).toBe(2);
    expect(f.values.resolvedPairs).toBe(0);
  });

  it('does not claim every pair is separated when no pair was compared', () => {
    const f = byId(run(csv, s), 'uncertainty')!;
    expect(f.observed).not.toContain('Every pair of neighbouring groups is separated');
    expect(f.observed).toContain('No pair of neighbouring groups could be compared');
    expect(f.observed).toContain('No pair of neighbouring groups could be compared: each has a group with fewer than two observations.');
  });

  it('scopes the interval sentence to the means it could estimate', () => {
    expect(byId(run(csv, s), 'uncertainty')!.observed).toContain(
      'The 95% confidence intervals of the 2 means that can be estimated (of 3 drawn) are',
    );
  });

  it('still makes the unqualified claim when every pair really was compared', () => {
    const f = byId(run('g,v\nA,1\nA,2\nA,3\nB,20\nB,21\nB,22\n', s), 'uncertainty')!;
    expect(f.values.notComputablePairs).toBe(0);
    expect(f.observed).toContain('Every pair of neighbouring groups is separated by more than its uncertainty.');
    expect(f.observed).toContain('The 95% confidence intervals of the means are');
  });
});

describe('uncertainty: silence is not an answer', () => {
  it('says it could not be evaluated when only one group is estimable', () => {
    const a = run('g,v\nA,1\nA,2\nA,3\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', interval: 'ci95' });
    expect(byId(a, 'uncertainty')).toBeUndefined();
    const n = notEval(a, 'uncertainty')!;
    expect(n.reason).toContain('Only one group has two or more observations');
    expect(n.reason).toContain('An interval is drawn');
  });

  it('says so when no group is estimable at all', () => {
    const a = run('g,v\nA,1\nB,2\nC,3\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', interval: 'ci95' });
    expect(notEval(a, 'uncertainty')!.reason).toContain('No group has two or more observations');
  });

  it('mean against median says so too, where the groups exist but cannot be used', () => {
    const a = run('g,v\nA,1\nA,3\nB,7\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean' });
    expect(byId(a, 'mean-median')).toBeUndefined();
    expect(notEval(a, 'mean-median')!.reason).toContain('1 group of the 2 drawn has two or more observations');
  });

  it('a line chart on a categorical axis says why no point was screened', () => {
    const a = run('g,v\nq,1\nw,2\ne,3\nr,4\nt,5\ny,6\nu,7\nx,800\n', { x: 'g', y: 'v', kind: 'line' });
    expect(notEval(a, 'outliers')!.reason).toContain('have no neighbouring order');
  });

  it('log bars say the ratio cannot move rather than showing a ratio of 1', () => {
    const a = run('g,v\nA,100\nB,100\nC,100\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', yScale: 'log' });
    expect(byId(a, 'log-bars')).toBeUndefined();
    expect(notEval(a, 'log-bars')!.reason).toContain('the drawn ratio is 1 wherever the floor is put');
    expect(allText(a)).not.toContain('is drawn 1 times as long');
  });
});

describe('group sizes: a title may not assert a difference that does not exist', () => {
  it('passes when every group is the same size, for a sum', () => {
    const a = run('g,v\nA,10\nB,20\nC,30\nD,40\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'sum' });
    const f = byId(a, 'group-sizes')!;
    expect(f.kind).toBe('pass');
    expect(f.title).toBe('Every total is the sum of the same number of rows (1), so the counts behind the bars cannot distort the comparison.');
    expect(allText(a)).not.toContain('Each total is the sum of a different number of rows');
    expect(allText(a)).not.toContain('A totals 1 rows and A totals 1');
  });

  it('for a count, says every bar is the same height without naming one group twice', () => {
    const f = byId(run('g,v\nA,10\nB,20\nC,30\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'count' }), 'group-sizes')!;
    expect(f.observed).toBe('Every group has 1 row, so every bar is drawn the same height. The values in value are not used at all.');
  });

  it('still reports a real imbalance', () => {
    const f = byId(run('g,v\nA,1\nA,1\nA,1\nA,1\nB,2\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'sum' }), 'group-sizes')!;
    expect(f.kind).toBe('consider');
    expect(f.observed).toContain('A totals 4 rows and B totals 1');
  });
});

describe('outliers: a move to exactly zero is not a change of sign', () => {
  const csv = 'g,v\nA,-5\nA,-5\nA,0\nA,5\nA,5\nA,1000\nB,1\nB,2\nB,3\nB,4\nB,5\n';
  const s = { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean', outliers: 'include' } as const;

  it('reports the relative change, which is defined and is -100%', () => {
    const f = byId(run(csv, s), 'outliers')!;
    expect(f.values.largestRelativeChange).toBe(-1);
    expect(f.observed).toContain('from 166.7 to 0 (\u2212100.0%)');
  });

  it('no longer says the mean changes sign', () => {
    expect(byId(run(csv, s), 'outliers')!.observed).not.toContain('changes sign');
  });

  it('still suppresses the percentage when the sign really does flip', () => {
    // A's mean is -1 with the flagged value in and +110.1 with it out.
    const flip = 'g,v\nA,-2\nA,-2\nA,-1\nA,0\nA,0\nA,1000\nB,1\nB,2\nB,3\nB,4\nB,5\n';
    const f = byId(run(flip, s), 'outliers')!;
    expect(f.values.largestRelativeChange).toBeNull();
    expect(f.observed).toContain('no percentage, because the mean changes sign');
  });
});

describe('missing data: the tier must be reproducible from the numbers shown', () => {
  const evenly = (blank: number, usable: number) => {
    const rows = ['g,v'];
    for (const g of ['A', 'B']) {
      for (let i = 0; i < blank; i++) rows.push(`${g},`);
      for (let i = 0; i < usable; i++) rows.push(`${g},${i + 1}`);
    }
    return rows.join('\n') + '\n';
  };
  const s = { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean' } as const;

  it('prints 50.4%, not 50%, for a finding that escalated on 50.4%', () => {
    const f = byId(run(evenly(252, 248), s), 'missing-y')!;
    expect(f.values.worstGroupShare).toBeCloseTo(0.504, 12);
    expect(f.values.escalated).toBe(true);
    expect(f.how.join(' ')).toContain('Largest share of unusable rows in one group: 50.4%');
    expect(f.observed).toContain('in 50.4% of its 500 rows');
    expect(f.observed).not.toContain('in 50% of its 500 rows');
    // The per-group list has to agree with the sentence above it.
    expect(f.observed).toContain('A 252 of 500 (50.4%) and B 252 of 500 (50.4%)');
  });

  it('prints a whole percent when a whole percent settles the comparison', () => {
    const f = byId(run(evenly(9, 1), s), 'missing-y')!;
    expect(f.how.join(' ')).toContain('Largest share of unusable rows in one group: 90%');
  });

  it('prints the differential precisely enough to justify escalating on it', () => {
    // A 152/500 = 30.4% missing, B none: the differential is 30.4 points.
    const rows = ['g,v'];
    for (let i = 0; i < 152; i++) rows.push('A,');
    for (let i = 0; i < 348; i++) rows.push(`A,${i + 1}`);
    for (let i = 0; i < 500; i++) rows.push(`B,${i + 1}`);
    const f = byId(run(rows.join('\n') + '\n', s), 'missing-y')!;
    expect(f.values.escalated).toBe(true);
    expect(f.how.join(' ')).toContain('difference 30.4 percentage points');
    expect(f.how.join(' ')).toContain('differ by more than 30 percentage points');
  });

  it('uses the singular for a difference of one percentage point', () => {
    const rows = ['g,v', 'A,'];
    for (let i = 0; i < 99; i++) rows.push(`A,${i + 1}`);
    for (let i = 0; i < 100; i++) rows.push(`B,${i + 1}`);
    const f = byId(run(rows.join('\n') + '\n', s), 'missing-y')!;
    expect(f.how.join(' ')).toContain('difference 1 percentage point ');
    expect(f.how.join(' ')).not.toContain('difference 1 percentage points');
  });

  it('keeps one precision across the per-group breakdown', () => {
    const rows = ['g,v'];
    for (let i = 0; i < 35; i++) rows.push('A,');
    for (let i = 0; i < 65; i++) rows.push(`A,${i + 1}`);
    for (let i = 0; i < 5; i++) rows.push('B,');
    for (let i = 0; i < 95; i++) rows.push(`B,${i + 1}`);
    const f = byId(run(rows.join('\n') + '\n', s), 'missing-y')!;
    expect(f.observed).toContain('A 35 of 100 (35.0%) and B 5 of 100 (5.0%)');
  });

  it('does not join two different accountings with "so"', () => {
    // A: 6 blank, then 1,1,1,1,500. The 500 is flagged and excluded, so the
    // mark rests on 4 rows while 11 - 6 = 5.
    const csv = 'g,v\n' + 'A,\n'.repeat(6) + 'A,1\nA,1\nA,1\nA,1\nA,500\n' +
      Array.from({ length: 11 }, (_, i) => `B,${i + 1}`).join('\n') + '\n';
    const f = byId(run(csv, { ...s, outliers: 'exclude' }), 'missing-y')!;
    expect(f.observed).toContain('and its summary rests on 4 rows, 1 further row having been left out by the outlier setting');
    expect(f.observed).not.toContain('rows, so its summary rests on 4 rows');
  });

  it('counts one row in the singular', () => {
    const f = byId(run('g,v\nA,1\n', { x: 'g', y: 'v', kind: 'bar', aggregate: 'mean' }), 'missing')!;
    expect(f.how).toEqual(['1 row checked']);
  });
});

describe('a date series on month ends is a monthly series', () => {
  const csv = 'd,v\n2020-01-31,1\n2020-02-29,2\n2020-03-31,3\n2020-06-30,4\n2020-07-31,5\n';
  const s = { x: 'd', y: 'v', kind: 'line' } as const;

  it('infers a monthly step instead of calling the data irregular', () => {
    const a = run(csv, s);
    expect(a.model.regularity).toEqual({ unit: 'month', step: 1, label: 'month' });
    expect(notEval(a, 'gaps')).toBeUndefined();
  });

  it('names the missing months without rolling April into May', () => {
    const f = byId(run(csv, s), 'gaps')!;
    expect(f.values.missing).toBe(2);
    expect(f.observed).toContain('30 Apr 2020 to 31 May 2020');
    expect(f.observed).not.toContain('1 May 2020 to 31 May 2020');
  });

  it('when the step really cannot be inferred, says that is what happened', () => {
    const a = run('d,v\n2020-01-01,1\n2020-01-05,2\n2020-01-30,3\n2020-03-02,4\n', s);
    const n = notEval(a, 'gaps')!;
    expect(n.reason).toContain('could not infer a regular step');
    expect(n.reason).toContain('a limit of the step detector rather than a finding about the data');
    expect(n.reason).not.toContain('is irregular, so PlotProof cannot tell');
  });
});

describe('vertical zoom: "the plotted values" must mean the values plotted', () => {
  it('says "inside the axis range" when a mark lies off scale', () => {
    const f = byId(run('g,v\nA,100\nB,101\nC,102\nD,500\n', { x: 'g', y: 'v', kind: 'dot', yMin: 95, yMax: 105 }), 'vertical-zoom')!;
    expect(f.observed).toContain('The values inside the axis range run from 100 to 102');
    expect(f.observed).not.toContain('The plotted values run from 100 to 102');
  });

  it('still says "the plotted values" when every mark is drawn', () => {
    const f = byId(run('g,v\nA,100\nB,101\nC,102\n', { x: 'g', y: 'v', kind: 'dot', yMin: 95, yMax: 105 }), 'vertical-zoom')!;
    expect(f.observed).toContain('The plotted values run from 100 to 102');
  });
});

describe('one "and" per list', () => {
  it('does not write "D (4) and 2 more"', () => {
    const csv = 'g,v\n' + ['A,1', 'B,2', 'C,3', 'D,4', 'E,5', 'F,6', 'G,7', 'H,8'].join('\n') + '\n';
    const f = byId(run(csv, { x: 'g', y: 'v', kind: 'dot', yMin: 0, yMax: 2.5 }), 'hidden-range')!;
    expect(f.observed).toContain('F (6), and 2 more');
    expect(f.observed).not.toContain('F (6) and 2 more');
  });
});

/**
 * The ninth session (12 December 2026). Two findings the earlier passes had
 * recorded and left: a sentence that names the wrong reason, and an arithmetic
 * line that substitutes a number it does not show.
 */
describe('the bar-proportion finding says which arithmetic it could not do', () => {
  it('names the axis, not a bar count, when the baseline is the far side of zero', () => {
    const a = run('g,v\na,100\nb,110\nc,120\n', { x: 'g', y: 'v', yMin: -100, yMax: -5 });
    const f = byId(a, 'bar-proportion')!;
    // Three bars are present, so a sentence about "fewer than two" is false.
    expect(a.model.marks.length).toBe(3);
    expect(f.limits).toBe(
      'The axis runs from −100 to −5, so the baseline at −5 is on the far side of zero from the values and every bar is drawn longer than its own value. There is no ratio of truncated lengths to report.',
    );
    expect(f.limits).not.toContain('fewer than two');
  });

  it('still says so when there really is only one bar with any length', () => {
    const a = run('g,v\na,100\nb,110\n', { x: 'g', y: 'v', yMin: 105, yMax: 130 });
    const f = byId(a, 'bar-proportion')!;
    expect(f.limits).toBe('Only one bar reaches past 105, so there is no second length to compare it with.');
  });
});

describe('a bar cut off by the axis is named in the arithmetic that used it', () => {
  const clipped = run('g,v\na,100\nb,110\nc,1000\n', { x: 'g', y: 'v', yMin: 90, yMax: 120 });
  const intact = run('g,v\na,100\nb,110\nc,120\n', { x: 'g', y: 'v', yMin: 90, yMax: 130 });

  it('states that the drawn top is the end of the axis and not the value', () => {
    const f = byId(clipped, 'bar-proportion')!;
    expect(f.how).toEqual([
      'Bars are drawn from b = 90',
      'c runs past the end of the axis, so it is drawn only to 120 and not to its value of 1,000',
      'Drawn ratio = (120 − 90) / (100 − 90) = 3',
      'Data ratio = 1,000 / 100 = 10',
      'Lie factor = (3 − 1) / (10 − 1) = 0.222',
    ]);
    // Every number in that arithmetic is now in `values`, so the ratio can be
    // recomputed from the finding alone.
    expect(f.values).toMatchObject({ drawnTopLongest: 120, drawnTopShortest: 100, clippedInRatio: 1, longest: 1000 });
  });

  it('says the ratio measures the baseline and the cutting off together', () => {
    expect(byId(clipped, 'bar-proportion')!.limits).toContain(
      'And the longest bar in that ratio is cut off by the end of the axis, so the ratio reflects that clipping as well as the baseline.',
    );
    // The clipping itself is still reported as its own discrepancy.
    expect(byId(clipped, 'clipped-bars')!.kind).toBe('discrepancy');
  });

  it('adds none of that to a chart where nothing is cut off', () => {
    const f = byId(intact, 'bar-proportion')!;
    expect(f.how).toEqual([
      'Bars are drawn from b = 90',
      'Drawn ratio = (120 − 90) / (100 − 90) = 3',
      'Data ratio = 120 / 100 = 1.2',
      'Lie factor = (3 − 1) / (1.2 − 1) = 10',
    ]);
    expect(f.limits).not.toContain('cut off');
    expect(f.values).toMatchObject({ clippedInRatio: 0 });
    expect(byId(intact, 'clipped-bars')).toBeUndefined();
  });
});
