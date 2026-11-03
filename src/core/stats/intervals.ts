import { mean, standardDeviation, variance } from './descriptive';
import { studentTQuantile } from './distributions';

export interface MeanInterval {
  n: number;
  mean: number;
  sd: number;
  se: number;
  df: number;
  tCritical: number;
  lower: number;
  upper: number;
  halfWidth: number;
  level: number;
}

/**
 * Confidence interval for a mean using the Student t distribution with n - 1
 * degrees of freedom. Assumes independent observations and an approximately
 * normal sampling distribution of the mean. Returns null for n < 2.
 */
export function meanInterval(values: readonly number[], level = 0.95): MeanInterval | null {
  const n = values.length;
  if (n < 2) return null;
  const m = mean(values);
  const sd = standardDeviation(values);
  const se = sd / Math.sqrt(n);
  const df = n - 1;
  const tCritical = studentTQuantile(1 - (1 - level) / 2, df);
  const halfWidth = tCritical * se;
  return { n, mean: m, sd, se, df, tCritical, lower: m - halfWidth, upper: m + halfWidth, halfWidth, level };
}

export interface WelchInterval {
  difference: number;
  se: number;
  df: number;
  tCritical: number;
  lower: number;
  upper: number;
  level: number;
  includesZero: boolean;
}

/**
 * Welch interval for the difference of two means (a minus b), with
 * Welch–Satterthwaite degrees of freedom. Does not assume equal variances.
 * Returns null when either group has fewer than two observations or when both
 * groups have zero variance (the interval is undefined).
 */
export function welchInterval(
  a: readonly number[],
  b: readonly number[],
  level = 0.95,
): WelchInterval | null {
  const na = a.length;
  const nb = b.length;
  if (na < 2 || nb < 2) return null;
  const va = variance(a) / na;
  const vb = variance(b) / nb;
  const se2 = va + vb;
  if (!(se2 > 0)) return null;
  const se = Math.sqrt(se2);
  const df = (se2 * se2) / ((va * va) / (na - 1) + (vb * vb) / (nb - 1));
  const tCritical = studentTQuantile(1 - (1 - level) / 2, df);
  const difference = mean(a) - mean(b);
  const lower = difference - tCritical * se;
  const upper = difference + tCritical * se;
  return { difference, se, df, tCritical, lower, upper, level, includesZero: lower <= 0 && upper >= 0 };
}
