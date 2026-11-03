import { meanAbsoluteDeviationFromMedian, median, medianAbsoluteDeviation } from './descriptive';

/** Iglewicz and Hoaglin (1993) recommend flagging |M| > 3.5. */
export const MODIFIED_Z_THRESHOLD = 3.5;

/** Minimum group size for which robust flagging is attempted at all. */
export const MIN_OBSERVATIONS_FOR_OUTLIERS = 5;

export interface ModifiedZResult {
  scores: number[];
  median: number;
  /** Which spread estimate was used. 'none' means all values are identical. */
  method: 'mad' | 'meanad' | 'none';
  /** The spread estimate that divides (x - median). */
  spread: number;
}

/**
 * Modified z scores, M_i = 0.6745 (x_i - median) / MAD (Iglewicz and Hoaglin 1993).
 * When MAD is zero (more than half the values are identical) the mean absolute
 * deviation is used instead, M_i = (x_i - median) / (1.253314 MeanAD), following
 * the same authors. If every value is identical, all scores are zero.
 */
export function modifiedZScores(values: readonly number[]): ModifiedZResult {
  const med = median(values);
  const mad = medianAbsoluteDeviation(values);
  if (mad > 0) {
    return { scores: values.map((v) => (0.6745 * (v - med)) / mad), median: med, method: 'mad', spread: mad };
  }
  const meanAd = meanAbsoluteDeviationFromMedian(values);
  if (meanAd > 0) {
    return {
      scores: values.map((v) => (v - med) / (1.253314 * meanAd)),
      median: med,
      method: 'meanad',
      spread: meanAd,
    };
  }
  return { scores: values.map(() => 0), median: med, method: 'none', spread: 0 };
}

/** Indices of values with |M| above the threshold. Empty when n is too small to judge. */
export function flagOutliers(values: readonly number[], threshold = MODIFIED_Z_THRESHOLD): number[] {
  if (values.length < MIN_OBSERVATIONS_FOR_OUTLIERS) return [];
  const { scores } = modifiedZScores(values);
  const flagged: number[] = [];
  scores.forEach((s, i) => {
    if (Math.abs(s) > threshold) flagged.push(i);
  });
  return flagged;
}
