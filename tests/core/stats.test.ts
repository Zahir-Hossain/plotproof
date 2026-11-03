import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import reference from '../fixtures/reference.json';
import {
  logGamma,
  normalQuantile,
  regularizedIncompleteBeta,
  studentTCdf,
  studentTQuantile,
} from '../../src/core/stats/distributions';
import {
  mean,
  median,
  medianAbsoluteDeviation,
  quantile,
  standardDeviation,
  sum,
  variance,
} from '../../src/core/stats/descriptive';
import { meanInterval, welchInterval } from '../../src/core/stats/intervals';
import { flagOutliers, modifiedZScores } from '../../src/core/stats/robust';

/** Relative closeness with an absolute floor for values near zero. */
function close(actual: number, expected: number, rel = 1e-9, abs = 1e-12) {
  const tolerance = Math.max(abs, rel * Math.abs(expected));
  expect(Math.abs(actual - expected), `actual ${actual}, expected ${expected}`).toBeLessThanOrEqual(tolerance);
}

function parseNumber(v: number | string): number {
  if (v === 'Infinity') return Infinity;
  if (v === '-Infinity') return -Infinity;
  return Number(v);
}

describe('special functions match SciPy', () => {
  it('log gamma', () => {
    for (const c of reference.logGamma) close(logGamma(c.x), c.value, 1e-12, 1e-13);
  });

  it('regularized incomplete beta', () => {
    for (const c of reference.incompleteBeta) close(regularizedIncompleteBeta(c.x, c.a, c.b), c.value, 1e-10, 1e-14);
  });

  it('Student t CDF', () => {
    for (const c of reference.studentTCdf) close(studentTCdf(c.t, c.df), c.value, 1e-10, 1e-14);
  });

  it('Student t quantile', () => {
    for (const c of reference.studentTQuantile) close(studentTQuantile(c.p, c.df), parseNumber(c.value), 1e-9, 1e-12);
  });

  it('normal quantile (used for thresholds)', () => {
    for (const c of reference.normalQuantile) close(normalQuantile(c.p), c.value, 1e-8, 1e-12);
  });

  it('t quantile and CDF are inverse functions', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.001, max: 0.999, noNaN: true }),
        fc.double({ min: 0.5, max: 500, noNaN: true }),
        (p, df) => {
          const t = studentTQuantile(p, df);
          close(studentTCdf(t, df), p, 1e-9, 1e-12);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('descriptive statistics match NumPy', () => {
  for (const c of reference.descriptive) {
    it(c.name, () => {
      close(mean(c.values), c.mean, 1e-13, 1e-13);
      close(median(c.values), c.median, 1e-15, 1e-15);
      close(medianAbsoluteDeviation(c.values), c.mad, 1e-12, 1e-12);
      if (c.variance !== null) close(variance(c.values), c.variance, 1e-10, 1e-12);
      if (c.sd !== null) close(standardDeviation(c.values), c.sd, 1e-10, 1e-12);
      for (const [p, q] of Object.entries(c.quantiles)) close(quantile(c.values, Number(p)), q, 1e-14, 1e-14);
      if (c.ci95) {
        const ci = meanInterval(c.values)!;
        close(ci.lower, c.ci95.lower, 1e-10, 1e-9);
        close(ci.upper, c.ci95.upper, 1e-10, 1e-9);
        close(ci.se, c.ci95.se, 1e-10, 1e-12);
      }
      if (c.modifiedZ) {
        const z = modifiedZScores(c.values);
        expect(z.method).toBe('mad');
        z.scores.forEach((s, i) => close(s, c.modifiedZ![i]!, 1e-10, 1e-12));
      }
    });
  }

  it('compensated sum survives cancellation', () => {
    expect(sum([1e16, 1, -1e16])).toBe(1);
    expect(sum([0.1, 0.2, 0.3, -0.6])).toBeCloseTo(0, 15);
  });

  it('variance is invariant to a constant offset', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -1e3, max: 1e3, noNaN: true }), { minLength: 2, maxLength: 60 }),
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        (xs, k) => {
          const v0 = variance(xs);
          const v1 = variance(xs.map((x) => x + k));
          expect(Math.abs(v1 - v0)).toBeLessThanOrEqual(1e-6 * Math.max(1, v0) + 1e-9 * Math.abs(k));
        },
      ),
    );
  });
});

describe('intervals match SciPy', () => {
  for (const c of reference.welch) {
    it(`Welch: ${c.name}`, () => {
      const w = welchInterval(c.a, c.b)!;
      close(w.difference, c.difference, 1e-12, 1e-12);
      close(w.df, c.df, 1e-10, 1e-10);
      close(w.lower, c.lower, 1e-9, 1e-9);
      close(w.upper, c.upper, 1e-9, 1e-9);
    });
  }

  it('returns null where the interval is undefined', () => {
    expect(meanInterval([5])).toBeNull();
    expect(welchInterval([1], [1, 2])).toBeNull();
    expect(welchInterval([2, 2, 2], [3, 3])).toBeNull();
  });
});

describe('robust outlier flagging', () => {
  it('flags the clear outlier and nothing else', () => {
    expect(flagOutliers([10, 11, 9, 10, 12, 11, 10, 9, 48])).toEqual([8]);
  });

  it('does not attempt flagging below five observations', () => {
    expect(flagOutliers([1, 1, 1, 100])).toEqual([]);
  });

  it('falls back to the mean absolute deviation when MAD is zero', () => {
    const z = modifiedZScores([5, 5, 5, 5, 5, 6, 40]);
    expect(z.method).toBe('meanad');
    expect(Math.abs(z.scores[6]!)).toBeGreaterThan(3.5);
  });

  it('flags nothing when every value is identical', () => {
    expect(flagOutliers([3, 3, 3, 3, 3, 3])).toEqual([]);
  });

  it('is invariant to positive linear rescaling of units', () => {
    fc.assert(
      fc.property(
        // Values on a 0.01 grid: realistic measurements, and free of subnormal
        // numbers whose rescaling underflows to zero.
        fc.array(fc.integer({ min: -10000, max: 10000 }).map((i) => i / 100), { minLength: 5, maxLength: 40 }),
        fc.double({ min: 0.01, max: 1000, noNaN: true }),
        fc.double({ min: -1000, max: 1000, noNaN: true }),
        (xs, scale, shift) => {
          const a = flagOutliers(xs);
          const b = flagOutliers(xs.map((x) => x * scale + shift));
          // Rounding can move a score that sits exactly at the threshold; allow
          // disagreement only for such borderline cases.
          const z = modifiedZScores(xs).scores;
          const borderline = z.some((s) => Math.abs(Math.abs(s) - 3.5) < 1e-6);
          if (!borderline) expect(b).toEqual(a);
        },
      ),
    );
  });
});
