/**
 * Descriptive statistics.
 *
 * All functions expect finite numbers. Callers are responsible for removing
 * missing values first; this keeps the handling of missing data explicit and
 * visible in the audit report instead of hidden inside a helper.
 */

/** Neumaier compensated summation: accurate sums for long or badly scaled arrays. */
export function sum(values: readonly number[]): number {
  let total = 0;
  let compensation = 0;
  for (const v of values) {
    const t = total + v;
    if (Math.abs(total) >= Math.abs(v)) {
      compensation += total - t + v;
    } else {
      compensation += v - t + total;
    }
    total = t;
  }
  return total + compensation;
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  return sum(values) / values.length;
}

/**
 * Sample variance with denominator n - 1, computed in two passes with a
 * correction term (corrected two pass algorithm, Chan, Golub and LeVeque 1983).
 */
export function variance(values: readonly number[]): number {
  const n = values.length;
  if (n < 2) return Number.NaN;
  const m = mean(values);
  const deviations = values.map((v) => v - m);
  const squares = sum(deviations.map((d) => d * d));
  const correction = sum(deviations);
  return (squares - (correction * correction) / n) / (n - 1);
}

export function standardDeviation(values: readonly number[]): number {
  return Math.sqrt(variance(values));
}

export function sortedCopy(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

/**
 * Quantile by linear interpolation between order statistics.
 * This is Hyndman and Fan definition 7, the default in R and NumPy.
 */
export function quantileSorted(sorted: readonly number[], p: number): number {
  const n = sorted.length;
  if (n === 0 || !(p >= 0 && p <= 1)) return Number.NaN;
  if (n === 1) return sorted[0]!;
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, n - 1);
  const a = sorted[lo]!;
  const b = sorted[hi]!;
  return a + (h - lo) * (b - a);
}

export function quantile(values: readonly number[], p: number): number {
  return quantileSorted(sortedCopy(values), p);
}

export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

/** Median absolute deviation from the median, unscaled. */
export function medianAbsoluteDeviation(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

/** Mean absolute deviation from the median. Used as a fallback when MAD is zero. */
export function meanAbsoluteDeviationFromMedian(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const m = median(values);
  return mean(values.map((v) => Math.abs(v - m)));
}

/** Smallest value, by loop: safe for arrays too long to spread into Math.min. */
export function minOf(values: readonly number[]): number {
  let lo = Infinity;
  for (const v of values) if (v < lo) lo = v;
  return lo;
}

/** Largest value, by loop: safe for arrays too long to spread into Math.max. */
export function maxOf(values: readonly number[]): number {
  let hi = -Infinity;
  for (const v of values) if (v > hi) hi = v;
  return hi;
}

export function extent(values: readonly number[]): [number, number] | null {
  if (values.length === 0) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}
