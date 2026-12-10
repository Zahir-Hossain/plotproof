import { aggregateValue, spikeThreshold } from '../model';
import { maxOf, mean, median, minOf, standardDeviation, sum } from '../stats/descriptive';
import { meanInterval, welchInterval } from '../stats/intervals';
import { MIN_OBSERVATIONS_FOR_OUTLIERS } from '../stats/robust';
import { formatPercent, listJoin, plural } from '../format';
import type { Alternative, Finding, Mark, MarkStats, NotEvaluated } from '../types';
import { type CheckContext, type CheckOutput, REFS, finding, fp, fr, fv, pass } from './context';
import { COUNT_IMBALANCE, ZERO_VARIANCE_MIN_N } from './thresholds';

const EMPTY: CheckOutput = { findings: [], notEvaluated: [] };

function statsOf(values: number[]): MarkStats {
  const n = values.length;
  const sd = n >= 2 ? standardDeviation(values) : Number.NaN;
  const ci = meanInterval(values);
  return {
    n,
    mean: n ? mean(values) : Number.NaN,
    median: n ? median(values) : Number.NaN,
    sd,
    se: n >= 2 ? sd / Math.sqrt(n) : Number.NaN,
    sum: sum(values),
    ciLower: ci ? ci.lower : null,
    ciUpper: ci ? ci.upper : null,
  };
}

/** Keys ordered from largest to smallest value; ties keep their current order. */
function rankKeys(entries: { key: string; value: number }[]): string[] {
  return [...entries].sort((a, b) => b.value - a.value).map((e) => e.key);
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}

/** Unusual observations within groups (bars, dots) and their influence on the chart's order. */
export function checkOutliers(ctx: CheckContext): CheckOutput {
  const { spec, model } = ctx;
  if (spec.kind === 'line') return checkLineOutliers(ctx);
  const marks = model.marks;
  if (marks.length === 0) return EMPTY;
  const screened = marks.filter((m) => m.observations.length + m.excluded.length >= MIN_OBSERVATIONS_FOR_OUTLIERS);
  const small = marks.filter((m) => m.observations.length + m.excluded.length < MIN_OBSERVATIONS_FOR_OUTLIERS);
  const notEvaluated: NotEvaluated[] = [];
  // Report the spread estimate that was actually used, not the one the method
  // nominally prescribes. MAD collapses to zero whenever over half a group's
  // values are identical, and a group with no spread at all cannot be screened.
  const withMethod = (m: Mark) => m.spreadEstimate?.method ?? null;
  const usedMad = screened.some((m) => withMethod(m) === 'mad');
  const substituted = screened.filter((m) => withMethod(m) === 'meanad');
  const flat = screened.filter((m) => withMethod(m) === 'none');
  const measurable = screened.filter((m) => withMethod(m) !== 'none');

  const how: string[] = [];
  if (usedMad || substituted.length === 0) {
    how.push('Modified z score within each group: M = 0.6745 × (x − median) / MAD');
  }
  if (substituted.length) {
    how.push('Where MAD is zero, the mean absolute deviation is substituted: M = (x − median) / (1.253314 × MeanAD)');
  }
  how.push('Flagged when |M| > 3.5 (Iglewicz and Hoaglin 1993)');
  if (substituted.length) {
    how.push(
      `Spread substituted because over half the values are identical, so the 1.253314 constant's normality assumption does not hold and a flag here is weak evidence: ${listJoin(substituted.slice(0, 5).map((m) => `${m.label} (MeanAD = ${fp(m.spreadEstimate!.value)})`))}${substituted.length > 5 ? ` and ${substituted.length - 5} more` : ''}`,
    );
  }
  if (flat.length) {
    how.push(
      `Not screened (every observation identical, so there is no spread to measure and nothing can be detected): ${listJoin(flat.slice(0, 5).map((m) => m.label))}${flat.length > 5 ? ` and ${flat.length - 5} more` : ''}`,
    );
  }
  if (small.length) {
    how.push(`Not screened (fewer than ${MIN_OBSERVATIONS_FOR_OUTLIERS} observations): ${listJoin(small.slice(0, 5).map((m) => m.label))}${small.length > 5 ? ` and ${small.length - 5} more` : ''}`);
  }
  if (screened.length === 0) {
    notEvaluated.push({
      id: 'outliers',
      title: 'Unusual observations within groups',
      reason: `Every group has fewer than ${MIN_OBSERVATIONS_FOR_OUTLIERS} observations, too few to judge what is unusual.`,
    });
    return { findings: [], notEvaluated };
  }
  if (measurable.length === 0) {
    // A pass here would be literally true and completely uninformative: with no
    // spread in any group the screen cannot detect anything at all.
    notEvaluated.push({
      id: 'outliers',
      title: 'Unusual observations within groups',
      reason: `Every screened group has the same value repeated (${listJoin(flat.slice(0, 5).map((m) => m.label))}${flat.length > 5 ? ` and ${flat.length - 5} more` : ''}), so there is no spread to measure and no observation could be flagged.`,
    });
    return { findings: [], notEvaluated };
  }

  const all = marks.map((m) => {
    const obs = [...m.observations, ...m.excluded].sort((a, b) => a.row - b.row);
    return { mark: m, obs, flagged: obs.filter((o) => o.flagged) };
  });
  const flaggedTotal = all.reduce((acc, g) => acc + g.flagged.length, 0);
  if (flaggedTotal === 0) {
    const passText = flat.length
      ? `No observation is far from its group median (|M| ≤ 3.5) in the ${measurable.length === 1 ? 'one group' : `${measurable.length} groups`} where a spread could be measured.`
      : 'No observation is far from its group median (|M| ≤ 3.5 in every screened group).';
    return { findings: [pass('outliers', passText, how)], notEvaluated };
  }

  const excluding = spec.outliers === 'exclude';
  // Counterfactual: the other choice about flagged observations.
  const counter = all.map((g) => {
    const values = excluding ? g.obs.map((o) => o.y) : g.obs.filter((o) => !o.flagged).map((o) => o.y);
    const st = statsOf(values);
    return { key: g.mark.key, label: g.mark.label, now: g.mark.value, other: st.n ? aggregateValue(st, spec.aggregate) : Number.NaN };
  });
  const rankNow = rankKeys(counter.map((c) => ({ key: c.key, value: c.now })));
  const rankOther = rankKeys(counter.filter((c) => Number.isFinite(c.other)).map((c) => ({ key: c.key, value: c.other })));
  const orderChanges = rankNow.length === rankOther.length && rankNow.some((k, i) => rankOther[i] !== k);
  const affected = counter.filter((c, i) => all[i]!.flagged.length > 0);
  const biggest = [...affected].sort(
    (a, b) => Math.abs(b.other - b.now) / Math.abs(b.now || 1) - Math.abs(a.other - a.now) / Math.abs(a.now || 1),
  )[0]!;
  // A relative change needs a baseline that can be divided by. At a group mean
  // of exactly zero the ratio is Infinity, which printed as "+Infinity%" in the
  // prose and became null in the JSON export of the same finding -- two
  // different answers to one question. A sign change makes the percentage
  // uninterpretable rather than undefined: the magnitude can fall while the
  // signed ratio reads positive, so the number is suppressed and the absolute
  // change is given instead. The absolute change is always available.
  const absChange = biggest.other - biggest.now;
  // `Math.sign(0)` is 0, so a summary moving TO exactly zero failed the
  // equal-signs test and printed "no percentage, because the mean changes
  // sign". The mean does not change sign when it lands on zero, and the
  // relative change is perfectly well defined there: it is -100%. A sign
  // change needs both values to be non-zero and to disagree.
  const opposedSigns =
    biggest.other !== 0 && biggest.now !== 0 && Math.sign(biggest.other) !== Math.sign(biggest.now);
  const baselineUsable = biggest.now !== 0 && Number.isFinite(biggest.other) && !opposedSigns;
  const change = baselineUsable ? absChange / Math.abs(biggest.now) : null;
  const changeText =
    change !== null
      ? `${change > 0 ? '+' : ''}${formatPercent(change, 1)}`
      : biggest.now === 0
        ? `a change of ${fv(ctx, absChange)}; no percentage, because the ${spec.aggregate} is zero`
        : !Number.isFinite(biggest.other)
          ? `no value left to compare, because every observation in the group is flagged`
          : `a change of ${fv(ctx, absChange)}; no percentage, because the ${spec.aggregate} changes sign`;
  const extreme = all
    .flatMap((g) => g.flagged.map((o) => ({ o, label: g.mark.label })))
    .sort((a, b) => Math.abs(b.o.score) - Math.abs(a.o.score))[0]!;

  let orderText = 'The order of the groups would not change.';
  if (orderChanges) {
    const moved = rankNow.find((k, i) => rankOther[i] !== k)!;
    const label = counter.find((c) => c.key === moved)!.label;
    orderText = `That changes the order of the groups: ${label} moves from ${ordinal(rankNow.indexOf(moved) + 1)} to ${ordinal(rankOther.indexOf(moved) + 1)} place.`;
  }
  const agg = spec.aggregate;
  const observed = excluding
    ? `Including them would change the ${agg} of ${biggest.label} from ${fv(ctx, biggest.now)} to ${fv(ctx, biggest.other)} (${changeText}). ${orderText}`
    : `The most extreme is ${fv(ctx, extreme.o.y)} in ${extreme.label} (M = ${fr(extreme.o.score)}). Leaving the flagged values out would change the ${agg} of ${biggest.label} from ${fv(ctx, biggest.now)} to ${fv(ctx, biggest.other)} (${changeText}). ${orderText}`;

  const alternatives: Alternative[] = excluding
    ? [{ label: 'Include the flagged observations', patch: { outliers: 'include' } }]
    : [
        { label: 'Show the observations', patch: { showObservations: true } },
        { label: 'Compare without flagged observations', patch: { outliers: 'exclude' } },
      ];
  if (!excluding && spec.aggregate === 'mean') alternatives.push({ label: 'Use medians', patch: { aggregate: 'median' } });

  const flaggedLines = all
    .filter((g) => g.flagged.length)
    .slice(0, 6)
    .map((g) => `${g.mark.label}: ${g.flagged.map((o) => `${fp(o.y)} (M = ${fr(o.score)}, row ${o.row + 2})`).join(', ')}`);

  const f: Finding = finding({
    id: 'outliers',
    kind: orderChanges ? 'consider' : 'note',
    title: excluding
      ? `${plural(flaggedTotal, 'flagged observation')} ${flaggedTotal === 1 ? 'is' : 'are'} excluded from the summaries`
      : `${plural(flaggedTotal, 'observation')} ${flaggedTotal === 1 ? 'is' : 'are'} far from ${flaggedTotal === 1 ? 'its' : 'their'} group median`,
    observed,
    why: 'A summary such as the mean can be pulled by a few extreme observations. When that changes which group looks largest, the chart\'s main comparison rests on those few values.',
    how: [...how, ...flaggedLines, 'Row numbers count the header as row 1'],
    limits: 'A flag says a value is unusual for its group, not that it is wrong. Check the source before excluding anything, and say so in the caption if you do.',
    marks: affected.map((a) => a.key),
    alternatives,
    values: { flagged: flaggedTotal, orderChanges, largestRelativeChange: change, excluding },
    references: [REFS.iglewicz, REFS.mirages],
  });
  return { findings: [f], notEvaluated };
}

function checkLineOutliers(ctx: CheckContext): CheckOutput {
  const { model, spec } = ctx;
  const all = [...model.marks, ...model.removed].sort((a, b) => (a.x as number) - (b.x as number));
  if (model.xType === 'category') {
    // The spike screen compares each point with its neighbours, which needs an
    // order on x. Returning EMPTY meant a line chart with an obvious spike got
    // no finding and no Not-evaluated entry: the value went unmentioned
    // anywhere in the output.
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'outliers',
          title: 'Unusual points in the series',
          reason: `${ctx.xLabel} holds labels, not dates or numbers, so the points have no neighbouring order and none can be compared with the points either side of it.`,
        },
      ],
    };
  }
  if (all.length < 7) {
    return {
      findings: [],
      notEvaluated: [{ id: 'outliers', title: 'Unusual points in the series', reason: 'Fewer than 7 points: too few to compare each point with its neighbours.' }],
    };
  }
  const how = [
    'Residual r = value − median of up to two neighbours on each side',
    'Scale = larger of 1.4826 × MAD(r) and 1.4826 × MAD(successive differences) / √2',
    `Flagged when |r − median(r)| / scale > ${fr(spikeThreshold(all.length))} (3.5, raised for long series to keep false flags rare)`,
  ];
  const flagged = all.filter((m) => m.flagged);
  if (flagged.length === 0) {
    return { findings: [pass('outliers', 'No point departs sharply from its neighbours.', how)], notEvaluated: [] };
  }
  const excluding = spec.outliers === 'exclude';
  const rest = all.filter((m) => !m.flagged).map((m) => m.value);
  const restLo = minOf(rest);
  const restHi = maxOf(rest);
  const [dmin, dmax] = model.yDomain;
  const occupancyNow = (restHi - restLo) / (dmax - dmin);
  const flaggedSetsAxis =
    !excluding &&
    ((spec.yMax === null && flagged.some((m) => m.value > restHi)) || (spec.yMin === null && flagged.some((m) => m.value < restLo)));
  const names = listJoin(flagged.slice(0, 4).map((m) => `${m.label} (${fv(ctx, m.value)})`));
  let observed = `${names}${flagged.length > 4 ? ` and ${flagged.length - 4} more` : ''}.`;
  if (flaggedSetsAxis) {
    observed += ` ${flagged.length === 1 ? 'This point extends' : 'These points extend'} the automatic axis; the other points fill ${formatPercent(occupancyNow)} of its height.`;
  }
  return {
    findings: [
      finding({
        id: 'outliers',
        kind: flaggedSetsAxis && occupancyNow < 0.5 ? 'consider' : 'note',
        title: excluding
          ? `${plural(flagged.length, 'flagged point')} ${flagged.length === 1 ? 'is' : 'are'} left out of the line`
          : `${plural(flagged.length, 'point')} ${flagged.length === 1 ? 'departs' : 'depart'} sharply from ${flagged.length === 1 ? 'its' : 'their'} neighbours`,
        observed,
        why: 'A single extreme point can set the scale of the whole chart and flatten everything else. It can also be a real event that the chart should show.',
        how: [...how, ...flagged.slice(0, 6).map((m) => `${m.label}: ${fp(m.value)}`)],
        limits: 'A flag does not say whether the point is an error, a change in how data were recorded, or a real event. That needs the source.',
        marks: flagged.map((m) => m.key),
        alternatives: excluding
          ? [{ label: 'Include the flagged points', patch: { outliers: 'include' } }]
          : [{ label: 'Compare without the flagged points', patch: { outliers: 'exclude' } }],
        values: { flagged: flagged.length, setsAxis: flaggedSetsAxis, occupancyOfOthers: occupancyNow },
        references: [REFS.iglewicz],
      }),
    ],
    notEvaluated: [],
  };
}

/** Does the choice between mean and median change the order of the groups? */
export function checkMeanMedian(ctx: CheckContext): CheckOutput {
  const { spec, model } = ctx;
  if (spec.kind === 'line' || (spec.aggregate !== 'mean' && spec.aggregate !== 'median')) return EMPTY;
  const marks = model.marks.filter((m) => m.stats.n >= 2);
  if (marks.length < 2) {
    // Fewer than two groups with two or more observations. Where the chart
    // draws fewer than two marks there is no order to change and nothing to
    // report; where it draws two or more and they are not usable, the question
    // was asked and could not be answered, which is a different thing from
    // silence.
    if (model.marks.length < 2) return EMPTY;
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'mean-median',
          title: 'Whether the mean and the median order the groups differently',
          reason: `${plural(marks.length, 'group')} of the ${model.marks.length} drawn ${marks.length === 1 ? 'has' : 'have'} two or more observations, which is too few to compare an ordering by mean with an ordering by median.`,
        },
      ],
    };
  }
  const how = marks.slice(0, 8).map((m) => `${m.label}: mean ${fp(m.stats.mean)}, median ${fp(m.stats.median)} (n = ${m.stats.n})`);
  const flips: [Mark, Mark][] = [];
  for (let i = 0; i < marks.length; i++) {
    for (let j = i + 1; j < marks.length; j++) {
      const a = marks[i]!;
      const b = marks[j]!;
      const dMean = a.stats.mean - b.stats.mean;
      const dMed = a.stats.median - b.stats.median;
      if (dMean * dMed < 0) flips.push(dMean > 0 ? [a, b] : [b, a]);
    }
  }
  if (flips.length === 0) {
    return { findings: [pass('mean-median', 'Means and medians put the groups in the same order (ties aside).', how)], notEvaluated: [] };
  }
  const other = spec.aggregate === 'mean' ? 'median' : 'mean';
  const text = flips
    .slice(0, 2)
    .map(
      ([hi, lo]) =>
        `${hi.label} is above ${lo.label} by mean (${fv(ctx, hi.stats.mean)} vs ${fv(ctx, lo.stats.mean)}) but below it by median (${fv(ctx, hi.stats.median)} vs ${fv(ctx, lo.stats.median)}).`,
    )
    .join(' ');
  return {
    findings: [
      finding({
        id: 'mean-median',
        kind: 'consider',
        title: 'Means and medians rank the groups differently',
        observed: text + (flips.length > 2 ? ` ${plural(flips.length - 2, 'more pair')} ${flips.length - 2 === 1 ? 'swaps' : 'swap'} as well.` : ''),
        why: 'The mean responds to every value, including extremes; the median to the middle of the data. When they disagree about the order, the groups are skewed or contain unusual values, and the ranking in the chart depends on which summary was picked.',
        how,
        limits: 'Neither summary is correct by default. Use the one that answers your question, and consider showing the observations.',
        marks: [...new Set(flips.flatMap(([a, b]) => [a.key, b.key]))],
        alternatives: [
          { label: other === 'median' ? 'Use medians' : 'Use means', patch: { aggregate: other } },
          { label: 'Show the observations', patch: { showObservations: true } },
        ],
        values: { pairsSwapped: flips.length },
      }),
    ],
    notEvaluated: [],
  };
}

/** Sample size, intervals and whether neighbouring groups are distinguishable. */
export function checkUncertainty(ctx: CheckContext): CheckOutput {
  const { spec, model } = ctx;
  if (spec.kind === 'line' || model.marks.length === 0) return EMPTY;
  if (spec.aggregate !== 'mean') {
    // An interval setting has no effect unless the chart shows means; say so rather than ignore it.
    const ignored: Finding[] =
      spec.interval !== 'none'
        ? [
            finding({
              id: 'interval-ignored',
              kind: 'note',
              title: `No intervals are drawn: they are computed for means only, and this chart shows ${spec.aggregate}s`,
              how: [`Intervals setting: ${spec.interval}; summary: ${spec.aggregate}`],
              alternatives: [{ label: 'Show means with 95% intervals', patch: { aggregate: 'mean', interval: 'ci95' } }],
            }),
          ]
        : [];
    const reason =
      spec.aggregate === 'median'
        ? 'Intervals for medians are not computed in this version.'
        : 'Uncertainty for sums and counts depends on how the data were collected, which the file does not say.';
    return {
      findings: ignored,
      notEvaluated: [{ id: 'uncertainty', title: `Uncertainty of the ${spec.aggregate}s`, reason }],
    };
  }
  const marks = model.marks;
  const single = marks.filter((m) => m.stats.n < 2);
  const estimable = marks.filter((m) => m.stats.n >= 2);
  const findings: Finding[] = [];

  if (single.length) {
    findings.push(
      finding({
        id: 'single-observation',
        kind: 'consider',
        title: `${plural(single.length, 'mark')} ${single.length === 1 ? 'shows' : 'show'} a single observation`,
        observed: `${listJoin(single.slice(0, 5).map((m) => m.label))} ${single.length === 1 ? 'has' : 'have'} only one value, so the "mean" is that value and its uncertainty cannot be estimated.`,
        why: 'A single observation looks exactly like a well estimated mean in a bar or dot chart.',
        how: ['n = 1 for these groups'],
        limits: 'One observation can be correct; it just cannot show how much it would vary.',
        marks: single.map((m) => m.key),
        values: { count: single.length },
      }),
    );
  }
  if (estimable.length < 2) {
    // Silence here meant a chart could draw a 95% error bar and PlotProof say
    // nothing at all about uncertainty -- not even that it could not be
    // assessed. The sibling branch for medians already returned Not-evaluated;
    // this one returned an empty list.
    const drawnNote = spec.interval !== 'none' ? ` An interval is drawn on ${estimable.length === 1 ? 'the one group that has two or more observations' : 'the chart'} regardless.` : '';
    const reason =
      estimable.length === 0
        ? `No group has two or more observations, so no interval can be estimated from these data.${drawnNote}`
        : `Only one group has two or more observations, so there is no pair of neighbouring groups to compare.${drawnNote}`;
    return { findings, notEvaluated: [{ id: 'uncertainty', title: 'Whether neighbouring groups are distinguishable', reason }] };
  }

  // Pairs are formed over EVERY drawn mark in rank order, not over the
  // estimable ones. Ranking the estimable marks only deleted the pairs that
  // touch a group of n < 2 before they were ever counted, so `notComputable`
  // stayed at zero and "every pair of neighbouring groups is separated by more
  // than its uncertainty" was printed for a chart whose middle bar had been
  // skipped. The `notComputable` machinery below exists for exactly this and
  // was being bypassed upstream.
  const ranked = [...marks].sort((a, b) => b.value - a.value);
  const pairs = ranked.slice(0, -1).map((hi, i) => {
    const lo = ranked[i + 1]!;
    const tooFew = hi.stats.n < 2 || lo.stats.n < 2;
    const w = tooFew
      ? null
      : welchInterval(
          hi.observations.map((o) => o.y),
          lo.observations.map((o) => o.y),
        );
    return { hi, lo, w, tooFew };
  });
  const unresolved = pairs.filter((p) => p.w && p.w.includesZero);
  // A pair with no computable Welch interval -- two zero-variance groups, say --
  // is neither resolved nor unresolved. It used to vanish from both lists, so
  // `unresolved.length === 0` read as "every pair is separated" when in fact no
  // pair had been evaluated at all.
  const computable = pairs.filter((p) => p.w);
  const notComputable = pairs.length - computable.length;
  const tooFewPairs = pairs.filter((p) => p.tooFew).length;
  const noSpreadPairs = notComputable - tooFewPairs;
  const halfWidths = estimable.map((m) => (m.stats.ciUpper! - m.stats.ciLower!) / 2);
  // Every mark, not just the estimable ones: a group of n = 1 is still drawn,
  // and "each bar summarizes 3 observations" was false whenever one did not.
  const ns = marks.map((m) => m.stats.n);
  const nText = minOf(ns) === maxOf(ns) ? `${minOf(ns)}` : `${minOf(ns)} to ${maxOf(ns)}`;
  const hwText =
    halfWidths.length === 1 || Math.abs(minOf(halfWidths) - maxOf(halfWidths)) < 1e-12
      ? `±${fv(ctx, halfWidths[0]!)}`
      : `from ±${fv(ctx, minOf(halfWidths))} to ±${fv(ctx, maxOf(halfWidths))}`;
  const pairText = unresolved
    .slice(0, 2)
    .map(
      (p) =>
        `${p.hi.label} minus ${p.lo.label} is ${fv(ctx, p.w!.difference)}, with a 95% interval from ${fv(ctx, p.w!.lower)} to ${fv(ctx, p.w!.upper)}. That includes zero, so these data do not establish which of the two is larger.`,
    )
    .join(' ') + (unresolved.length > 2 ? ` ${plural(unresolved.length - 2, 'more neighbouring pair')} ${unresolved.length - 2 === 1 ? 'is' : 'are'} also unresolved.` : '');
  const how = [
    '95% CI of a mean: x̄ ± t(0.975, n − 1) × s / √n',
    'Difference of neighbouring means (by rank): Welch interval (x̄₁ − x̄₂) ± t(0.975, ν) × √(s₁²/n₁ + s₂²/n₂), ν by Welch–Satterthwaite',
    ...pairs
      .filter((p) => p.w)
      .slice(0, 6)
      .map((p) => `${p.hi.label} − ${p.lo.label} = ${fp(p.w!.difference)}, 95% interval [${fp(p.w!.lower)}, ${fp(p.w!.upper)}], ν = ${fr(p.w!.df)}`),
  ];
  // The half-widths are computed over the estimable marks, so the sentence may
  // not speak for every mean the chart draws.
  const ciScope =
    estimable.length === marks.length
      ? 'The 95% confidence intervals of the means are'
      : `The 95% confidence intervals of the ${estimable.length} means that can be estimated (of ${marks.length} drawn) are`;
  const limits =
    'Assumes independent observations and roughly normal sampling distributions of the means. Pairs are not adjusted for multiple comparisons. Repeated measurements on the same subjects, clustered samples or survey weights need a different method.';
  // One count per sentence. Naming the pair count and then repeating it inside
  // the reason printed "1 neighbouring pair could not be compared: 1 pair has a
  // group with no variation to estimate from" -- the same number twice for the
  // same set. The count is stated once and the reason is carried by a pronoun
  // unless the two reasons have to be split.
  const TOO_FEW = 'a group with fewer than two observations';
  const NO_SPREAD = 'a group with no variation to estimate from';
  const soleCause = tooFewPairs > 0 && noSpreadPairs === 0 ? TOO_FEW : noSpreadPairs > 0 && tooFewPairs === 0 ? NO_SPREAD : null;
  const causeClause = soleCause
    ? `${notComputable === 1 ? 'it has' : 'each has'} ${soleCause}`
    : `${plural(tooFewPairs, 'pair')} ${tooFewPairs === 1 ? 'has' : 'have'} ${TOO_FEW} and ${plural(noSpreadPairs, 'pair')} ${noSpreadPairs === 1 ? 'has' : 'have'} ${NO_SPREAD}`;
  const notComputableText =
    notComputable > 0 ? ` ${plural(notComputable, 'neighbouring pair')} could not be compared: ${causeClause}.` : '';
  // The claim is made only over pairs that were actually evaluated, and says so.
  const separationText =
    computable.length === 0
      ? ` No pair of neighbouring groups could be compared: ${causeClause}.`
      : notComputable > 0
        ? ` The ${computable.length === 1 ? 'one pair' : `${computable.length} pairs`} that could be compared ${computable.length === 1 ? 'is' : 'are'} separated by more than ${computable.length === 1 ? 'its' : 'their'} uncertainty.${notComputableText}`
        : ' Every pair of neighbouring groups is separated by more than its uncertainty.';
  const values = {
    minN: minOf(ns),
    maxN: maxOf(ns),
    unresolvedPairs: unresolved.length,
    resolvedPairs: computable.length - unresolved.length,
    notComputablePairs: notComputable,
    pairsWithTooFewObservations: tooFewPairs,
    pairsWithNoSpread: noSpreadPairs,
    pairs: pairs.length,
  };
  const markKeys = [...new Set(unresolved.flatMap((p) => [p.hi.key, p.lo.key]))];

  if (spec.interval === 'none') {
    const alternatives: Alternative[] = [{ label: 'Show means with 95% intervals', patch: { kind: 'dot', interval: 'ci95' } }];
    if (spec.kind === 'bar') alternatives.push({ label: 'Add 95% intervals to the bars', patch: { interval: 'ci95' } });
    findings.push(
      finding({
        id: 'uncertainty',
        kind: unresolved.length ? 'consider' : 'note',
        title: unresolved.length
          ? `No uncertainty shown, and ${plural(unresolved.length, 'neighbouring pair')} ${unresolved.length === 1 ? 'is' : 'are'} not distinguishable`
          : 'No uncertainty shown',
        observed: `Each ${spec.kind === 'bar' ? 'bar' : 'dot'} summarizes ${nText} observations. ${ciScope} ${hwText}.${pairText ? ` ${pairText}${notComputableText}` : separationText}`,
        why: 'Without intervals, every difference between bars looks equally certain. Readers then rank groups whose order the data cannot settle.',
        how,
        limits,
        marks: markKeys,
        alternatives,
        values,
        references: [REFS.welch, REFS.cumming],
      }),
    );
    return { findings, notEvaluated: [] };
  }

  const shownText =
    spec.interval === 'ci95'
      ? '95% confidence intervals of the means are shown.'
      : spec.interval === 'sd'
        ? 'The error bars show ±1 standard deviation: the spread of the observations, not the uncertainty of the mean. Label them as such.'
        : 'The error bars show ±1 standard error, roughly a 68% interval for the mean. Label them as such.';
  findings.push(
    finding({
      id: 'uncertainty',
      kind: 'note',
      title: spec.interval === 'ci95' ? '95% intervals are shown' : spec.interval === 'sd' ? 'Error bars show the spread, not the uncertainty' : 'Error bars show ±1 standard error',
      observed: `${shownText}${pairText ? ` ${pairText} Overlap of two intervals is not itself a test; the interval for the difference is.${notComputableText}` : notComputable > 0 ? notComputableText : ''}`,
      why: 'Readers interpret error bars differently depending on what they represent, so the caption needs to say which kind they are.',
      how,
      limits,
      marks: markKeys,
      alternatives: spec.interval === 'ci95' ? [] : [{ label: 'Show 95% intervals instead', patch: { interval: 'ci95' } }],
      values,
      references: [REFS.welch, REFS.cumming],
    }),
  );
  return { findings, notEvaluated: [] };
}


/**
 * Totals and counts: how many rows each bar is built from.
 *
 * `plotproof/validation.md` §3.5. For a sum, a bar's height is magnitude
 * multiplied by count and the reader sees only the product: fifty rows of 10
 * draw taller than two rows of 200, so the chart says A > B while every
 * observation in A is twenty times smaller. The arithmetic was already here --
 * `stats.n` per mark -- and nothing said it.
 *
 * `count` has the mirror problem. The bar IS the row count, which is honest,
 * but the value column plays no part in the height and a reader who chose the
 * column expects it to.
 *
 * The n per group is stated whatever the imbalance; only the tier depends on
 * COUNT_IMBALANCE.
 */
export function checkGroupSizes(ctx: CheckContext): CheckOutput {
  const { spec, model, y } = ctx;
  if (spec.kind === 'line') return EMPTY;
  if (spec.aggregate !== 'sum' && spec.aggregate !== 'count') return EMPTY;
  const marks = model.marks;
  if (marks.length < 2) return EMPTY;

  const ns = marks.map((m) => m.stats.n);
  const hi = maxOf(ns)!;
  const lo = minOf(ns)!;
  const ratio = lo > 0 ? hi / lo : Infinity;
  const biggest = marks.find((m) => m.stats.n === hi)!;
  const smallest = marks.find((m) => m.stats.n === lo)!;
  const how = marks.slice(0, 8).map((m) => `${m.label}: n = ${m.stats.n}`);
  if (marks.length > 8) how.push(`and ${marks.length - 8} more groups`);
  how.push(
    `Largest group ${plural(hi, 'row')}, smallest ${lo}; ratio ${lo > 0 ? fr(ratio) : 'undefined, a group has no rows'}`,
    `Raised above a note when that ratio exceeds ${COUNT_IMBALANCE}`,
  );

  const uneven = ratio > COUNT_IMBALANCE;
  // Every group the same size. `marks.find(n === hi)` and `marks.find(n === lo)`
  // then resolve to the SAME mark, which printed "A totals 1 rows and A totals
  // 1" under a title asserting the totals rest on different numbers of rows --
  // false, and on the commonest shape there is, one row per category.
  const equalSizes = hi === lo;
  if (equalSizes) {
    if (spec.aggregate === 'sum') {
      return {
        findings: [
          pass(
            'group-sizes',
            `Every total is the sum of the same number of rows (${hi}), so the counts behind the bars cannot distort the comparison.`,
            how,
          ),
        ],
        notEvaluated: [],
      };
    }
    return {
      findings: [
        finding({
          id: 'group-sizes',
          kind: 'note',
          title: `Each bar is a row count, not a ${y.label}`,
          observed: `Every group has ${plural(hi, 'row')}, so every bar is drawn the same height. The values in ${y.label} are not used at all.`,
          why: `The height of each bar is how many rows fall in that group. The values in ${y.label} play no part, so a column chosen for its values does not appear in the chart.`,
          how,
          limits: 'Whether the number of rows per group is itself meaningful depends on how the data were collected, which the file does not say.',
          marks: marks.map((m) => m.key),
          alternatives: [
            { label: 'Show means instead', patch: { aggregate: 'mean' } },
            { label: 'Show medians instead', patch: { aggregate: 'median' } },
          ],
          values: { largestN: hi, smallestN: lo, ratio: 1 },
        }),
      ],
      notEvaluated: [],
    };
  }

  if (spec.aggregate === 'count') {
    return {
      findings: [
        finding({
          id: 'group-sizes',
          kind: uneven ? 'consider' : 'note',
          title: `Each bar is a row count, not a ${y.label}`,
          observed: `${biggest.label} has ${plural(hi, 'row')} and ${smallest.label} has ${lo}.${uneven ? ` The tallest bar is ${fr(ratio)} times the shortest purely because of how many rows each group has.` : ''}`,
          why: `The height of each bar is how many rows fall in that group. The values in ${y.label} are not used at all, so a group of many small values outranks a group of few large ones by construction.`,
          how,
          limits: 'Whether the number of rows per group is itself meaningful depends on how the data were collected, which the file does not say. An uneven count can be the finding or can be an artefact of sampling.',
          marks: [biggest.key, smallest.key],
          alternatives: [
            { label: 'Show means instead', patch: { aggregate: 'mean' } },
            { label: 'Show medians instead', patch: { aggregate: 'median' } },
          ],
          values: { largestN: hi, smallestN: lo, ratio: lo > 0 ? ratio : null },
        }),
      ],
      notEvaluated: [],
    };
  }

  return {
    findings: [
      finding({
        id: 'group-sizes',
        kind: uneven ? 'consider' : 'note',
        title: uneven
          ? `The groups behind these totals are very different sizes (${hi} rows against ${lo})`
          : `Each total is the sum of a different number of rows`,
        observed: `${biggest.label} totals ${plural(hi, 'row')} and ${smallest.label} totals ${lo}.${uneven ? ` ${biggest.label} would draw ${fr(ratio)} times ${smallest.label} even if every observation in both were identical.` : ''}`,
        why: 'A total is magnitude multiplied by count, and a bar shows only the product. Two bars of the same height can mean a few large values or many small ones, and the chart cannot distinguish them.',
        how,
        limits: 'A larger group can be the real finding rather than a flaw. This check reports the group sizes; whether they should differ is a question about the data, not about the chart.',
        marks: [biggest.key, smallest.key],
        alternatives: [
          { label: 'Show means instead', patch: { aggregate: 'mean' } },
          { label: 'Show the observations', patch: { showObservations: true } },
        ],
        values: { largestN: hi, smallestN: lo, ratio: lo > 0 ? ratio : null },
      }),
    ],
    notEvaluated: [],
  };
}

/**
 * Groups in which every value is identical.
 *
 * `plotproof/validation.md` §3.6, the half left open after `dec0a8a`. Six
 * identical values in a group is almost never real replication: it is a
 * fill-down, a duplicated export, or one value repeated per row from a wider
 * table. The chart draws an interval of zero width, which reads as a quantity
 * measured with perfect precision, and every other check passes.
 *
 * The outlier half of §3.6 was fixed in `dec0a8a`: the screen now reports the
 * spread estimate it used and returns Not-evaluated when no screened group has
 * any spread. This is the other half -- saying that the data itself has the
 * shape, whether or not intervals were asked for.
 */
export function checkZeroVariance(ctx: CheckContext): CheckOutput {
  const { spec, model, y } = ctx;
  if (spec.kind === 'line') return EMPTY;
  const flat = model.marks.filter((m) => m.stats.n >= ZERO_VARIANCE_MIN_N && m.stats.sd === 0);
  const drawn = spec.aggregate === 'mean' && spec.interval !== 'none';
  // Groups with identical values but too few rows to remark on. `thresholds.ts`
  // promises that the information is always disclosed and only the tier is
  // thresholded; returning EMPTY here broke that promise, and broke it in the
  // one case the check exists for -- at n = 2 with intervals on, the chart
  // draws an error bar of literally zero width and nothing said so.
  const belowN = model.marks.filter((m) => m.stats.n >= 2 && m.stats.n < ZERO_VARIANCE_MIN_N && m.stats.sd === 0);
  // The 10 December fix above covered only datasets with NO group at or above
  // the threshold. Where one existed, the whole `belowN` set was dropped again
  // -- and the `how` line went on to tell the reader that two identical values
  // are not remarked on, which is the threshold deciding whether the reader is
  // told. Both sets are reported together below; the tier follows the larger
  // groups and the per-group lines say which is which.
  if (flat.length === 0) {
    if (belowN.length === 0) return EMPTY;
    const names = listJoin(belowN.slice(0, 4).map((m) => `${m.label} (${m.stats.n} rows, all ${fv(ctx, m.stats.mean)})`));
    const more = belowN.length > 4 ? `, and ${belowN.length - 4} more` : '';
    if (drawn) {
      return {
        findings: [
          finding({
            id: 'zero-variance',
            kind: 'note',
            title: `${plural(belowN.length, 'group')} ${belowN.length === 1 ? 'has' : 'have'} an interval of zero width`,
            observed: `${names}${more}. Their intervals are drawn with zero width.`,
            why: 'An interval of zero width reads as a quantity measured with perfect precision. Here it means only that the group\'s values are identical, which at two rows is as likely to be a duplicated row as a real replication.',
            how: [
              ...belowN.slice(0, 6).map((m) => `${m.label}: ${m.stats.n} rows, every value ${fp(m.stats.mean)}, sd = 0`),
              `Reported as a note rather than a Consider below ${ZERO_VARIANCE_MIN_N} rows: at two identical values replication and duplication cannot be told apart`,
            ],
            limits: 'This check reports the shape; it cannot tell replication from duplication, and the file does not say which it is.',
            marks: belowN.map((m) => m.key),
            alternatives: [{ label: 'Show the observations', patch: { showObservations: true } }],
            values: { groups: belowN.length, intervalsDrawn: drawn, belowThreshold: true },
          }),
        ],
        notEvaluated: [],
      };
    }
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'zero-variance',
          title: `Groups with no variation in ${y.label}`,
          reason: `${names}${more} ${belowN.length === 1 ? 'has' : 'have'} identical values, but fewer than ${ZERO_VARIANCE_MIN_N} rows, which is too few to tell replication from duplication.`,
        },
      ],
    };
  }

  const all = [...flat, ...belowN];
  const how = flat.slice(0, 6).map((m) => `${m.label}: ${plural(m.stats.n, 'row')}, every value ${fp(m.stats.mean)}, sd = 0`);
  if (flat.length > 6) how.push(`and ${flat.length - 6} more groups`);
  for (const m of belowN.slice(0, 6)) {
    how.push(`${m.label}: ${plural(m.stats.n, 'row')}, every value ${fp(m.stats.mean)}, sd = 0 (below ${ZERO_VARIANCE_MIN_N} rows, so it does not raise the tier: replication and duplication cannot be told apart at two identical values)`);
  }
  if (belowN.length > 6) how.push(`and ${belowN.length - 6} more groups below ${ZERO_VARIANCE_MIN_N} rows`);
  how.push(
    `The tier is set by the ${flat.length === 1 ? 'group' : `${flat.length} groups`} of ${ZERO_VARIANCE_MIN_N} rows or more; smaller groups are reported, not escalated`,
  );

  return {
    findings: [
      finding({
        id: 'zero-variance',
        kind: 'consider',
        title: `${plural(all.length, 'group')} ${all.length === 1 ? 'has' : 'have'} no variation at all in ${y.label}`,
        observed:
          `${listJoin(all.slice(0, 4).map((m) => `${m.label} (${plural(m.stats.n, 'row')}, all ${fv(ctx, m.stats.mean)})`))}${all.length > 4 ? `, and ${all.length - 4} more` : ''}.` +
          (drawn ? ' Their intervals are drawn with zero width.' : ''),
        why:
          'Several rows carrying exactly the same value is rarely replication. It is usually a value filled down a column, a duplicated export, or one figure repeated on every row of a wider table.' +
          (drawn
            ? ' An interval of zero width reads as a quantity measured with perfect precision, which is the opposite of what a repeated value shows.'
            : ''),
        how,
        limits:
          'Genuinely identical measurements do occur, especially for counts, rounded readings and anything recorded to few digits. This check reports the shape; it cannot tell replication from duplication, and the file does not say which it is.',
        marks: all.map((m) => m.key),
        alternatives: [{ label: 'Show the observations', patch: { showObservations: true } }],
        values: { groups: all.length, groupsAtOrAboveThreshold: flat.length, groupsBelowThreshold: belowN.length, intervalsDrawn: drawn },
      }),
    ],
    notEvaluated: [],
  };
}
