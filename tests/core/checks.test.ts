import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { scaleLinear } from 'd3-scale';
import { analyze } from '../../src/core/analyze';
import { buildModel, spikeThreshold } from '../../src/core/model';
import type { Analysis, ChartSpec } from '../../src/core/types';
import { dataset, groupsCsv, meta, spec } from './helpers';

const run = (csv: string, s: Partial<ChartSpec> & Pick<ChartSpec, 'x' | 'y'>, m = meta()): Analysis =>
  analyze(dataset(csv), spec(s), { y: m, xLabel: s.x });

const byId = (a: Analysis, id: string) => a.findings.find((f) => f.id === id);

describe('bar proportion (lie factor)', () => {
  it('matches the hand computed example', () => {
    // Means 50 and 52, axis from 48: drawn lengths 2 and 4.
    const a = run(groupsCsv({ A: [50], B: [52] }), { x: 'g', y: 'v', yMin: 48 });
    const f = byId(a, 'bar-proportion')!;
    expect(f.kind).toBe('discrepancy');
    expect(f.values.drawnRatio).toBeCloseTo(2, 12);
    expect(f.values.dataRatio).toBeCloseTo(1.04, 12);
    expect(f.values.lieFactor).toBeCloseTo(25, 10);
    expect(f.marks).toEqual(['A', 'B']);
  });

  it('agrees with pixel geometry from an independent scale', () => {
    const a = run(groupsCsv({ A: [3700], B: [5076], C: [4100] }), { x: 'g', y: 'v', yMin: 3500 });
    const y = scaleLinear().domain(a.model.yDomain).range([300, 0]);
    const height = (v: number) => y(a.model.anchor!) - y(v);
    const f = byId(a, 'bar-proportion')!;
    expect(f.values.drawnRatio as number).toBeCloseTo(height(5076) / height(3700), 9);
  });

  it('passes when bars start at zero', () => {
    const a = run(groupsCsv({ A: [5], B: [9] }), { x: 'g', y: 'v' });
    expect(byId(a, 'bar-proportion')!.kind).toBe('pass');
  });

  it('equals v_min / (v_min − b) and is invariant to a change of units (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 100, max: 10_000 }), { minLength: 2, maxLength: 6 }),
        fc.double({ min: 0.05, max: 0.95, noNaN: true }),
        fc.double({ min: 0.001, max: 1000, noNaN: true }),
        (values, frac, k) => {
          fc.pre(new Set(values).size === values.length);
          const groups = Object.fromEntries(values.map((v, i) => [`G${i}`, [v]]));
          const vmin = Math.min(...values);
          const b = Math.floor(vmin * frac);
          fc.pre(b > 0);
          const f1 = byId(run(groupsCsv(groups), { x: 'g', y: 'v', yMin: b, yMax: 20_000 }), 'bar-proportion')!;
          expect(f1.values.lieFactor as number).toBeCloseTo(vmin / (vmin - b), 8);
          const scaled = Object.fromEntries(values.map((v, i) => [`G${i}`, [v * k]]));
          const f2 = byId(run(groupsCsv(scaled), { x: 'g', y: 'v', yMin: b * k, yMax: 20_000 * k }), 'bar-proportion')!;
          expect(Math.abs((f2.values.lieFactor as number) - (f1.values.lieFactor as number))).toBeLessThan(1e-6 * (f1.values.lieFactor as number));
        },
      ),
      { numRuns: 150 },
    );
  });

  it('handles all negative values symmetrically', () => {
    const pos = byId(run(groupsCsv({ A: [50], B: [52] }), { x: 'g', y: 'v', yMin: 48 }), 'bar-proportion')!;
    const neg = byId(run(groupsCsv({ A: [-50], B: [-52] }), { x: 'g', y: 'v', yMax: -48 }), 'bar-proportion')!;
    expect(neg.values.lieFactor as number).toBeCloseTo(pos.values.lieFactor as number, 10);
  });

  it('flags mixed sign bars that are not anchored at zero', () => {
    const a = run(groupsCsv({ A: [-5], B: [8] }), { x: 'g', y: 'v', yMin: -2 });
    expect(a.model.anchor).toBe(0);
    const b = run(groupsCsv({ A: [-5], B: [8] }), { x: 'g', y: 'v', yMin: 1, yMax: 10 });
    expect(byId(b, 'bar-proportion')!.title).toContain('both signs');
  });

  it('does not apply to dots or lines', () => {
    const a = run(groupsCsv({ A: [50, 51], B: [52, 53] }), { x: 'g', y: 'v', yMin: 48, kind: 'dot' });
    expect(byId(a, 'bar-proportion')).toBeUndefined();
    expect(byId(a, 'vertical-zoom')!.kind).toBe('note');
  });
});

describe('hidden and clipped values', () => {
  it('reports bars cut off by the axis maximum', () => {
    const a = run(groupsCsv({ A: [5], B: [50] }), { x: 'g', y: 'v', yMax: 20 });
    expect(a.model.marks.find((m) => m.key === 'B')!.visibility).toBe('clipped-high');
    expect(byId(a, 'clipped-bars')!.kind).toBe('discrepancy');
  });

  it('reports bars that vanish below the axis floor', () => {
    const a = run(groupsCsv({ A: [5], B: [50], C: [60] }), { x: 'g', y: 'v', yMin: 10 });
    expect(a.model.marks.find((m) => m.key === 'A')!.visibility).toBe('outside-low');
    expect(byId(a, 'hidden-range')!.values.count).toBe(1);
  });

  it('reports values a log axis cannot draw', () => {
    const a = run(groupsCsv({ A: [0], B: [10], C: [100] }), { x: 'g', y: 'v', yScale: 'log', kind: 'dot' });
    expect(byId(a, 'hidden-log')!.values.count).toBe(1);
  });

  it('ignores an impossible log floor and says so', () => {
    const m = buildModel(dataset(groupsCsv({ A: [1], B: [10] })), spec({ x: 'g', y: 'v', yScale: 'log', yMin: 0, kind: 'dot' }));
    expect(m.yDomain[0]).toBeGreaterThan(0);
    expect(m.specIssues.length).toBe(1);
  });

  it('passes when everything is drawn', () => {
    expect(byId(run(groupsCsv({ A: [1], B: [2] }), { x: 'g', y: 'v' }), 'hidden-values')!.kind).toBe('pass');
  });
});

describe('log and dynamic range', () => {
  it('suggests a log axis for four orders of magnitude', () => {
    const a = run(groupsCsv({ A: [1], B: [10], C: [100], D: [10000] }), { x: 'g', y: 'v' });
    const f = byId(a, 'dynamic-range')!;
    expect(f.values.orders).toBeCloseTo(4, 12);
    expect(f.alternatives[0]!.patch).toEqual({ yScale: 'log', kind: 'dot' });
  });

  it('warns that bars on a log axis depend on the floor', () => {
    const a = run(groupsCsv({ A: [10], B: [1000] }), { x: 'g', y: 'v', yScale: 'log' });
    const f = byId(a, 'log-bars')!;
    expect(f.kind).toBe('consider');
    expect(f.values.drawnRatio as number).not.toBeCloseTo(f.values.drawnRatioLowerFloor as number, 3);
  });

  // A check that cannot run must say so. Otherwise the absence of a finding is
  // indistinguishable from "checked and nothing to report".
  it('discloses the span it cannot form when a mark is zero or negative', () => {
    const a = run('g,v\na,0\nb,1000\nc,1000000\nd,5\n', { x: 'g', y: 'v', kind: 'dot' });
    expect(byId(a, 'dynamic-range')).toBeUndefined();
    const ne = a.notEvaluated.find((n) => n.id === 'dynamic-range');
    expect(ne).toBeDefined();
    expect(ne!.reason).toContain('orders of magnitude');
    // The same data with every mark positive is reported as a finding instead.
    const positive = run('g,v\na,1\nb,1000\nc,1000000\nd,5\n', { x: 'g', y: 'v', kind: 'dot' });
    expect(byId(positive, 'dynamic-range')!.kind).toBe('note');
    expect(positive.notEvaluated.some((n) => n.id === 'dynamic-range')).toBe(false);
  });

  it('discloses that it cannot compare bar lengths on a log axis with one bar', () => {
    const a = run(groupsCsv({ A: [1000] }), { x: 'g', y: 'v', yScale: 'log' });
    expect(byId(a, 'log-bars')).toBeUndefined();
    expect(a.notEvaluated.some((n) => n.id === 'log-bars')).toBe(true);
  });
});

// Consider is the accusatory tier. Telling someone their declared unit
// contradicts their data, on the strength of one character at the end of a
// column name, is the unsupported accusation the studio brief forbids.
describe('how hard a column-name unit hint pushes', () => {
  const run2 = (col: string, fileUnit: string) => {
    const csv = `g,${col}\nA,1\nA,2\nB,3\nB,4\n`;
    return analyze(dataset(csv), spec({ x: 'g', y: col }), { y: meta(col, fileUnit), xLabel: 'g' });
  };

  it('says nothing at all about sd_m, n_s, count_g or total_t', () => {
    for (const col of ['sd_m', 'n_s', 'count_g', 'total_t']) {
      const a = run2(col, 'kg');
      expect(a.findings.find((f) => f.id === 'unit-name-mismatch'), col).toBeUndefined();
    }
  });

  it('still raises a Consider for the case the check was built for', () => {
    const f = run2('rt_ms', 'kg').findings.find((x) => x.id === 'unit-name-mismatch')!;
    expect(f.kind).toBe('consider');
    expect(f.values.strength).toBe('strong');
  });

  it('demotes a one-character suffix to a Note that explains itself', () => {
    const f = run2('male_m', 'kg').findings.find((x) => x.id === 'unit-name-mismatch')!;
    expect(f.kind).toBe('note');
    expect(f.values.strength).toBe('weak');
    expect(f.how.join(' | ')).toContain('Weak match');
    expect(f.limits).toContain('abbreviations at least as often as units');
  });
});

describe('measurement scale', () => {
  it('asks to declare the scale when unknown, and flags bars on an interval scale', () => {
    const csv = groupsCsv({ A: [20], B: [25] });
    const unknown = run(csv, { x: 'g', y: 'v' }, meta('Temperature', '°C', 'unknown'));
    expect(unknown.notEvaluated.some((n) => n.id === 'measurement-scale')).toBe(true);
    const interval = run(csv, { x: 'g', y: 'v' }, meta('Temperature', '°C', 'interval'));
    expect(byId(interval, 'measurement-scale')!.kind).toBe('consider');
  });

  // A ratio of two interval-scale values depends on where the scale's zero was
  // put: 20.45 / 20.15 is a different number in °F and different again in K.
  // The share of the axis height is a ratio of differences and stays valid.
  const temps = 'g,v\nMon,20.1\nMon,20.2\nTue,20.4\nTue,20.5\nWed,20.3\nWed,20.3\n';
  const dot = { x: 'g', y: 'v', kind: 'dot' } as const;

  it('forms no ratio of the values and offers no zero when zero is a convention', () => {
    const f = byId(run(temps, dot, meta('temperature', '°C', 'interval')), 'vertical-zoom')!;
    expect(f.values.relative).toBeNull();
    expect(f.alternatives).toEqual([]);
    const text = f.observed + ' | ' + f.how.join(' | ');
    expect(text).not.toContain('above the smallest');
    expect(text).not.toContain('includes zero, the same values');
    expect(text).toContain('zero is a convention for temperature');
    expect(f.how[0]).toContain('Share of height');
  });

  it('still reports the ratio on a ratio scale', () => {
    const f = byId(run(temps, dot, meta('mass', 'kg', 'ratio')), 'vertical-zoom')!;
    expect(f.values.relative).toBeCloseTo(20.45 / 20.15 - 1, 12);
    expect(f.alternatives[0]!.patch).toEqual({ yMin: 0 });
    expect(f.how.join(' | ')).toContain('Relative spread');
  });

  it('discloses the assumption when the scale is not declared', () => {
    const f = byId(run(temps, dot, meta('thing', '', 'unknown')), 'vertical-zoom')!;
    expect(f.values.relative).not.toBeNull();
    expect(f.how.join(' | ')).toContain('measurement scale for thing is not set');
  });

  it('does not report a span of orders of magnitude when zero is a convention', () => {
    const wide = groupsCsv({ a: [1], b: [1000], c: [1000000], d: [5] });
    const a = run(wide, dot, meta('year', '', 'interval'));
    expect(byId(a, 'dynamic-range')).toBeUndefined();
    expect(a.notEvaluated.find((n) => n.id === 'dynamic-range')!.reason).toContain('zero is a convention for year');
    expect(byId(run(wide, dot, meta('mass', 'kg', 'ratio')), 'dynamic-range')!.kind).toBe('note');
  });
});

describe('missing values and gaps', () => {
  // The sentence used to append its own word "value" after the variable's
  // label, so a column actually named "value" read "have no value value".
  // Both pandas melt and R pivot_longer produce exactly that column name.
  it('does not repeat the word value when the column is named value', () => {
    const csv = 'g,value\nA,1\nA,\nB,2\nB,3\n';
    const f = run(csv, { x: 'g', y: 'value' }, meta('value')).findings.find((x) => x.id === 'missing-y')!;
    expect(f.title).toBe('1 row has no value and is left out');
    expect(f.title).not.toContain('value value');
  });

  const monthly = (months: string[], empty: string[] = []) =>
    ['m,v', ...months.map((m, i) => `${m},${empty.includes(m) ? '' : 100 + i}`)].join('\n') + '\n';
  const months = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => {
      const k = from + i;
      return `${2020 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`;
    });

  it('counts absent and empty months in a monthly series', () => {
    const ms = [...months(0, 3), ...months(6, 11)]; // May and Jun 2020 absent
    const csv = monthly(ms, ['2020-09']);
    const a = run(csv, { x: 'm', y: 'v', kind: 'line', gaps: 'connect' });
    const f = byId(a, 'gaps')!;
    expect(a.model.regularity).toMatchObject({ unit: 'month', step: 1 });
    expect(f.kind).toBe('consider');
    expect(f.values).toMatchObject({ missing: 3, gaps: 2, explicit: 1 });
    expect(f.observed).toContain('May 2020 to Jun 2020 (2)');
    const broken = run(csv, { x: 'm', y: 'v', kind: 'line', gaps: 'break' });
    expect(byId(broken, 'gaps')!.kind).toBe('note');
    expect(broken.model.segments.length).toBe(3);
  });

  it('passes a complete series and leaves irregular spacing unevaluated', () => {
    expect(byId(run(monthly(months(0, 11)), { x: 'm', y: 'v', kind: 'line' }), 'gaps')!.kind).toBe('pass');
    const irregular = 'x,v\n1,1\n2,2\n4.5,3\n9,4\n9.7,5\n';
    expect(run(irregular, { x: 'x', y: 'v', kind: 'line' }).notEvaluated.some((n) => n.id === 'gaps')).toBe(true);
  });

  it('finds one missing day or week in a short series', () => {
    const daily = 'd,v\n2020-01-01,1\n2020-01-02,2\n2020-01-04,5\n2020-01-05,4\n';
    const a = run(daily, { x: 'd', y: 'v', kind: 'line', gaps: 'connect' });
    expect(a.model.regularity).toMatchObject({ unit: 'day', step: 1 });
    expect(byId(a, 'gaps')!.values).toMatchObject({ missing: 1, gaps: 1 });
    const weekly = 'd,v\n2020-01-06,1\n2020-01-13,3\n2020-01-27,2\n2020-02-03,5\n2020-02-10,4\n';
    const w = run(weekly, { x: 'd', y: 'v', kind: 'line', gaps: 'connect' });
    expect(w.model.regularity).toMatchObject({ label: 'week' });
    expect(byId(w, 'gaps')!.observed).toContain('20 Jan 2020');
  });

  it('reports missing values per group', () => {
    const csv = 'g,v\nA,1\nA,NA\nA,3\nB,4\nB,5\n';
    const f = byId(run(csv, { x: 'g', y: 'v' }), 'missing-y')!;
    expect(f.values.missingY).toBe(1);
    expect(f.observed).toContain('A 1 of 3');
  });

  // validation.md 3.4: a bar resting on 4% of its rows beside a bar resting on
  // all of its own was a Note, the lowest actionable tier, sorting below every
  // Consider and carrying the same weight as "1 of 1000 rows is missing".
  const lopsided = (aRows: number, bPresent: number, bMissing: number) =>
    'g,v\n' +
    Array.from({ length: aRows }, () => 'A,10').join('\n') +
    '\n' +
    Array.from({ length: bMissing }, () => 'B,').join('\n') +
    '\n' +
    Array.from({ length: bPresent }, () => 'B,40').join('\n') +
    '\n';

  it('escalates when one group loses most of its rows', () => {
    // The worked example from validation.md 3.4: B is 48 of 50 missing.
    const f = byId(run(lopsided(50, 2, 48), { x: 'g', y: 'v' }), 'missing-y')!;
    expect(f.kind).toBe('consider');
    expect(f.values.escalated).toBe(true);
    expect(f.values.worstGroupShare).toBeCloseTo(0.96, 10);
    expect(f.observed).toContain('96%');
    expect(f.observed).toContain('rests on 2');
    // The threshold is disclosed with the finding, not hidden in the source.
    expect(f.how.join(' ')).toContain('Raised above a note when');
  });

  it('escalates on differential missingness even when no single group is heavy', () => {
    // A loses 40% of 20, B loses 5% of 20: neither exceeds the 50% rule, the
    // 35-point spread between them does. This is the case validation.md calls
    // the one that matters, because it biases the comparison rather than the
    // precision.
    const csv =
      'g,v\n' +
      Array.from({ length: 8 }, () => 'A,').join('\n') + '\n' +
      Array.from({ length: 12 }, () => 'A,10').join('\n') + '\n' +
      'B,\n' +
      Array.from({ length: 19 }, () => 'B,40').join('\n') + '\n';
    const f = byId(run(csv, { x: 'g', y: 'v' }), 'missing-y')!;
    expect(f.kind).toBe('consider');
    expect(f.values.worstGroupShare as number).toBeLessThan(0.5);
    expect(f.values.differential as number).toBeCloseTo(0.35, 10);
    expect(f.why).toContain('systematically different subsets');
  });

  it('stays a note for scattered missingness and ignores shares from tiny groups', () => {
    // 1 of 20 in each group: even, light, nothing to escalate.
    const even =
      'g,v\n' +
      'A,\n' + Array.from({ length: 19 }, () => 'A,10').join('\n') + '\n' +
      'B,\n' + Array.from({ length: 19 }, () => 'B,40').join('\n') + '\n';
    expect(byId(run(even, { x: 'g', y: 'v' }), 'missing-y')!.kind).toBe('note');
    // A group of 3 rows missing 2 is 67% missing and is a count wearing a
    // percentage sign; it must not escalate on its own.
    const tiny = 'g,v\nA,\nA,\nA,10\n' + Array.from({ length: 20 }, () => 'B,40').join('\n') + '\n';
    const f = byId(run(tiny, { x: 'g', y: 'v' }), 'missing-y')!;
    expect(f.kind).toBe('note');
    expect(f.observed).toContain('A 2 of 3');  // still reported, just not escalated
  });
});

describe('group sizes behind totals and counts', () => {
  // validation.md 3.5: for a sum the bar height is magnitude times count and a
  // reader sees only the product. Fifty rows of 10 draw taller than two rows of
  // 200, so A outranks B while every value in A is twenty times smaller.
  const unequal = groupsCsv({ A: Array.from({ length: 50 }, () => 10), B: [200, 200] });

  it('names the group sizes behind summed bars and escalates when they are lopsided', () => {
    const a = run(unequal, { x: 'g', y: 'v', aggregate: 'sum' });
    const f = byId(a, 'group-sizes')!;
    expect(f.kind).toBe('consider');
    expect(f.values).toMatchObject({ largestN: 50, smallestN: 2 });
    expect(f.values.ratio).toBeCloseTo(25, 10);
    // The hazard, stated: A draws taller than B on 20x smaller observations.
    expect(a.model.marks.find((m) => m.key === 'A')!.value).toBeGreaterThan(
      a.model.marks.find((m) => m.key === 'B')!.value,
    );
    expect(f.how.join(' ')).toContain('n = 50');
    expect(f.how.join(' ')).toContain('n = 2');
  });

  it('still states every n when the groups are balanced, but only as a note', () => {
    const f = byId(run(groupsCsv({ A: [10, 10, 10, 10], B: [20, 20, 20] }), { x: 'g', y: 'v', aggregate: 'sum' }), 'group-sizes')!;
    expect(f.kind).toBe('note');
    expect(f.how.join(' ')).toContain('n = 4');
    expect(f.how.join(' ')).toContain('n = 3');
  });

  it('says that a count bar does not use the value column', () => {
    const f = byId(run(unequal, { x: 'g', y: 'v', aggregate: 'count' }), 'group-sizes')!;
    expect(f.kind).toBe('consider');
    expect(f.why).toContain('are not used at all');
  });

  it('says nothing about group sizes for means and medians', () => {
    expect(byId(run(unequal, { x: 'g', y: 'v', aggregate: 'mean' }), 'group-sizes')).toBeUndefined();
    expect(byId(run(unequal, { x: 'g', y: 'v', aggregate: 'median' }), 'group-sizes')).toBeUndefined();
  });
});

describe('groups with no variation at all', () => {
  // validation.md 3.6, the half left open after dec0a8a. Six identical values
  // per group with 95% intervals requested produced intervals of [10,10] and
  // [12,12] -- error bars of zero width, which read as perfect precision --
  // and a clean bill of health from every other check.
  const flat = groupsCsv({ A: [10, 10, 10, 10, 10, 10], B: [12, 12, 12, 12, 12, 12] });

  it('remarks on groups whose every value is identical', () => {
    const a = run(flat, { x: 'g', y: 'v', aggregate: 'mean', interval: 'ci95' });
    const f = byId(a, 'zero-variance')!;
    expect(f.kind).toBe('consider');
    expect(f.values).toMatchObject({ groups: 2, intervalsDrawn: true });
    expect(f.marks).toEqual(['A', 'B']);
    // The thing a reader actually sees, and why it is wrong.
    expect(a.model.marks[0]!.interval).toEqual([10, 10]);
    expect(f.observed).toContain('zero width');
    expect(f.why).toContain('filled down');
    // It is a data shape, not an interval artefact: it must fire without them.
    expect(byId(run(flat, { x: 'g', y: 'v', aggregate: 'mean', interval: 'none' }), 'zero-variance')!.kind).toBe(
      'consider',
    );
  });

  it('does not remark on two identical values', () => {
    expect(byId(run(groupsCsv({ A: [10, 10], B: [12, 13] }), { x: 'g', y: 'v' }), 'zero-variance')).toBeUndefined();
  });

  it('does not fire when any group has real spread', () => {
    expect(
      byId(run(groupsCsv({ A: [10, 11, 12], B: [12, 13, 14] }), { x: 'g', y: 'v' }), 'zero-variance'),
    ).toBeUndefined();
  });
});

describe('outliers and influence', () => {
  const groups = {
    A: [100, 102, 98, 101, 99, 100, 400], // one extreme value pulls the mean above B
    B: [140, 142, 138, 141, 139, 140, 141],
    C: [60, 61, 59, 62, 58, 60, 61],
  };

  it('flags the extreme value and detects the change of order', () => {
    const a = run(groupsCsv(groups), { x: 'g', y: 'v' });
    const f = byId(a, 'outliers')!;
    expect(f.kind).toBe('consider');
    expect(f.values).toMatchObject({ flagged: 1, orderChanges: true });
    expect(f.observed).toContain('A moves from 1st to 2nd place');
  });

  it('excluding flagged values is reported and reversible', () => {
    const a = run(groupsCsv(groups), { x: 'g', y: 'v', outliers: 'exclude' });
    expect(a.model.rows.excludedOutliers).toBe(1);
    expect(a.model.marks.find((m) => m.key === 'A')!.value).toBeCloseTo(100, 12);
    expect(byId(a, 'outliers')!.alternatives[0]!.patch).toEqual({ outliers: 'include' });
  });

  it('notes outliers that do not change the order', () => {
    const g = { ...groups, A: [100, 102, 98, 101, 99, 100, 160] };
    expect(byId(run(groupsCsv(g), { x: 'g', y: 'v' }), 'outliers')!.kind).toBe('note');
  });

  it('finds a spike in a line and its effect on the axis', () => {
    const lines = ['t,v', ...Array.from({ length: 20 }, (_, i) => `${i},${i === 12 ? 400 : 100 + (i % 3)}`)];
    const a = run(lines.join('\n'), { x: 't', y: 'v', kind: 'line' });
    const f = byId(a, 'outliers')!;
    expect(f.values).toMatchObject({ flagged: 1, setsAxis: true });
    expect(f.kind).toBe('consider');
  });
});

// The modified z score falls back to the mean absolute deviation whenever MAD is
// zero, and can measure nothing at all when a group has no spread. Both cases
// used to be reported as though the ordinary MAD formula had been applied.
describe('the spread estimate the screen actually used', () => {
  const tied = { A: [5, 5, 5, 5, 5, 5, 5, 5, 5, 6], B: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5] };
  const flat = { A: [10, 10, 10, 10, 10, 10], B: [12, 12, 12, 12, 12, 12] };
  const mixed = { A: [10, 10, 10, 10, 10, 10], B: [3, 7, 11, 15, 19, 23] };

  it('records on each mark which estimate was used', () => {
    const a = run(groupsCsv(mixed), { x: 'g', y: 'v' });
    expect(a.model.marks.find((m) => m.key === 'A')!.spreadEstimate).toEqual({ method: 'none', value: 0 });
    expect(a.model.marks.find((m) => m.key === 'B')!.spreadEstimate).toMatchObject({ method: 'mad' });
  });

  it('says MeanAD was substituted instead of claiming the MAD formula', () => {
    const f = byId(run(groupsCsv(tied), { x: 'g', y: 'v' }), 'outliers')!;
    const how = f.how.join(' | ');
    expect(how).toContain('1.253314 × MeanAD');
    expect(how).not.toContain('0.6745');
    expect(how).toContain('weak evidence');
    expect(how).toContain('A (MeanAD = 0.1)');
  });

  it('does not pass a group in which nothing could have been detected', () => {
    const a = run(groupsCsv(flat), { x: 'g', y: 'v', interval: 'ci95' });
    expect(byId(a, 'outliers')).toBeUndefined();
    const ne = a.notEvaluated.find((n) => n.id === 'outliers')!;
    expect(ne).toBeDefined();
    expect(ne.reason).toContain('no spread to measure');
  });

  it('counts only the groups it could screen when the rest pass', () => {
    const f = byId(run(groupsCsv(mixed), { x: 'g', y: 'v' }), 'outliers')!;
    expect(f.kind).toBe('pass');
    expect(f.title).toContain('one group where a spread could be measured');
    expect(f.how.join(' | ')).toContain('Not screened (every observation identical');
  });

  it('is unchanged when every group has an ordinary spread', () => {
    const f = byId(run(groupsCsv({ A: [10, 12, 14, 16, 18, 90], B: [11, 12, 13, 14, 15, 16] }), { x: 'g', y: 'v' }), 'outliers')!;
    const how = f.how.join(' | ');
    expect(how).toContain('0.6745 × (x − median) / MAD');
    expect(how).not.toContain('MeanAD');
    expect(how).not.toContain('Not screened (every observation identical');
  });
});

describe('false alarms in series', () => {
  // A seeded generator keeps these tests deterministic.
  function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('keeps the textbook threshold for short series and raises it for long ones', () => {
    expect(spikeThreshold(72)).toBe(3.5);
    expect(spikeThreshold(150_000)).toBeCloseTo(5.1036, 3);
  });

  it('does not flag the curvature of a smooth, noise free curve', () => {
    const lines = ['t,v', ...Array.from({ length: 5000 }, (_, i) => `${i},${100 + 10 * Math.sin(i / 50)}`)];
    expect(byId(run(lines.join('\n'), { x: 't', y: 'v', kind: 'line' }), 'outliers')!.kind).toBe('pass');
  });

  it('rarely flags pure Gaussian noise, even in a long series', () => {
    const r = rng(42);
    const lines = ['t,v'];
    for (let i = 0; i < 20_000; i++) {
      const u = 1 - r();
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
      lines.push(`${i},${50 + z}`);
    }
    const f = byId(run(lines.join('\n'), { x: 't', y: 'v', kind: 'line' }), 'outliers')!;
    expect(f.kind === 'pass' ? 0 : (f.values.flagged as number)).toBeLessThanOrEqual(1);
  });
});

describe('mean versus median', () => {
  it('detects groups whose order flips', () => {
    const a = run(groupsCsv({ A: [1, 1, 1, 1, 30], B: [3, 3, 3, 3, 3] }), { x: 'g', y: 'v' });
    expect(byId(a, 'mean-median')!.kind).toBe('consider');
  });
  it('passes when order agrees', () => {
    const a = run(groupsCsv({ A: [1, 2, 3], B: [5, 6, 7] }), { x: 'g', y: 'v' });
    expect(byId(a, 'mean-median')!.kind).toBe('pass');
  });
});

describe('uncertainty', () => {
  it('distinguishes resolved and unresolved neighbouring pairs', () => {
    const close = run(groupsCsv({ A: [10, 12, 11, 13], B: [11, 13, 12, 10] }), { x: 'g', y: 'v' });
    expect(byId(close, 'uncertainty')!.kind).toBe('consider');
    const far = run(groupsCsv({ A: [10, 11, 10, 11], B: [50, 51, 50, 51] }), { x: 'g', y: 'v' });
    expect(byId(far, 'uncertainty')!.kind).toBe('note');
  });
  it('flags single observations', () => {
    const a = run(groupsCsv({ A: [10], B: [11, 12] }), { x: 'g', y: 'v' });
    expect(byId(a, 'single-observation')!.kind).toBe('consider');
  });
  it('says when an interval setting has no effect', () => {
    const a = run(groupsCsv({ A: [1, 2, 3], B: [4, 5, 6] }), { x: 'g', y: 'v', aggregate: 'median', interval: 'ci95' });
    expect(byId(a, 'interval-ignored')!.kind).toBe('note');
  });

  it('explains what SD error bars show', () => {
    const a = run(groupsCsv({ A: [10, 12, 11], B: [20, 21, 22] }), { x: 'g', y: 'v', interval: 'sd' });
    expect(byId(a, 'uncertainty')!.title).toContain('spread');
  });
});

describe('scale', () => {
  // Regression: spreading 150,000 values into Math.min overflowed the call stack.
  it('analyzes a 150,000 point line within a time budget', () => {
    const rows = ['t,v'];
    for (let i = 0; i < 150_000; i++) rows.push(`${i},${100 + 10 * Math.sin(i / 50) + (i === 70_000 ? 500 : 0)}`);
    const t0 = performance.now();
    const a = run(rows.join('\n'), { x: 't', y: 'v', kind: 'line' });
    const ms = performance.now() - t0;
    expect(a.model.marks.length).toBe(150_000);
    expect(byId(a, 'outliers')!.values.flagged).toBe(1);
    expect(ms).toBeLessThan(5000);
  });
});

describe('metamorphic properties of the analyzer', () => {
  const summary = (a: Analysis) => a.findings.map((f) => `${f.id}:${f.kind}`).sort();

  it('row order does not change the findings', () => {
    const rows = ['g,v', ...Object.entries({ A: [1, 2, 3, 30, 2, 2], B: [5, 6, 5, 6, 7], C: [2, 2, 3] }).flatMap(([g, vs]) => vs.map((v) => `${g},${v}`))];
    fc.assert(
      fc.property(fc.shuffledSubarray(rows.slice(1), { minLength: rows.length - 1, maxLength: rows.length - 1 }), (shuffled) => {
        const s = { x: 'g', y: 'v', yMin: 1, sort: 'label' as const };
        const a = run([rows[0], ...rows.slice(1)].join('\n'), s);
        const b = run([rows[0], ...shuffled].join('\n'), s);
        expect(summary(b)).toEqual(summary(a));
      }),
      { numRuns: 50 },
    );
  });
});
