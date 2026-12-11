import { formatPercent, listJoin, plural } from '../format';
import { maxOf, minOf } from '../stats/descriptive';
import type { Alternative, Finding, Mark, NotEvaluated } from '../types';
import { type CheckContext, type CheckOutput, REFS, finding, fp, fr, fv, pass } from './context';

const EMPTY: CheckOutput = { findings: [], notEvaluated: [] };

/**
 * Bar length proportionality (Tufte's lie factor).
 *
 * For same sign bars drawn from an axis floor b instead of zero, the drawn
 * length of a bar with value v is |v - b|. Comparing the shortest and longest
 * visible bars:
 *   drawn ratio = (v_max - b) / (v_min - b)
 *   data ratio  = v_max / v_min
 *   lie factor  = (drawn ratio - 1) / (data ratio - 1)
 * which simplifies to v_min / (v_min - b) when nothing is clipped. It equals 1
 * only when b = 0.
 */
export function checkBarProportion(ctx: CheckContext): CheckOutput {
  const { spec, model } = ctx;
  if (spec.kind !== 'bar' || spec.yScale === 'log' || model.anchor === null) return EMPTY;
  const marks = model.marks.filter((m) => Number.isFinite(m.value));
  if (marks.length === 0) return EMPTY;
  const anchor = model.anchor;

  if (anchor === 0) {
    return {
      findings: [
        pass('bar-proportion', 'Bars start at zero, so their lengths are proportional to the values.', [
          `Bars are drawn from b = 0`,
        ]),
      ],
      notEvaluated: [],
    };
  }

  const positives = marks.filter((m) => m.value > 0);
  const negatives = marks.filter((m) => m.value < 0);
  if (positives.length > 0 && negatives.length > 0) {
    return {
      findings: [
        finding({
          id: 'bar-proportion',
          kind: 'discrepancy',
          title: `Bars start at ${fv(ctx, anchor)}, not zero, and the values have both signs`,
          observed: `The values range from ${fv(ctx, minOf(negatives.map((m) => m.value)))} to ${fv(ctx, maxOf(positives.map((m) => m.value)))}, but every bar grows from ${fv(ctx, anchor)}. Bar direction no longer shows whether a value is above or below zero.`,
          why: 'Readers take a bar going up as positive and a bar going down as negative. With the bars anchored away from zero, that reading is wrong for some bars.',
          how: [`Bars are drawn from b = ${fp(anchor)}, the point of the axis closest to zero`],
          limits: 'This concerns the drawing only. It says nothing about the data themselves.',
          alternatives: [{ label: 'Start the axis at zero', patch: { yMin: null, yMax: null } }],
          values: { anchor },
          references: [REFS.tufte],
        }),
      ],
      notEvaluated: [],
    };
  }

  const sign = positives.length > 0 ? 1 : -1;
  const a = sign * anchor;
  const far = sign > 0 ? model.yDomain[1] : -model.yDomain[0];
  const visible = marks
    .map((m) => ({ m, v: sign * m.value }))
    .filter((d) => d.v > a)
    .sort((p, q) => p.v - q.v);
  const alternatives: Alternative[] = [
    { label: 'Start the axis at zero', patch: spec.yMin !== null ? { yMin: null } : { yMin: 0 } },
  ];
  if (spec.aggregate === 'mean') {
    alternatives.push({ label: 'Keep the range, show dots with 95% intervals', patch: { kind: 'dot', interval: 'ci95' } });
  } else {
    alternatives.push({ label: 'Keep the range, show dots', patch: { kind: 'dot' } });
  }

  if (visible.length < 2 || a <= 0) {
    // Two different reasons reach this branch and only one of them is about
    // how many bars there are, so the sentence has to name the one that
    // applied: with three bars on an axis that lies wholly the other side of
    // zero, "fewer than two visible bars" is simply false.
    const noRatio =
      a <= 0
        ? `The axis runs from ${fv(ctx, model.yDomain[0])} to ${fv(ctx, model.yDomain[1])}, so the baseline at ${fv(ctx, anchor)} is on the far side of zero from the values and every bar is drawn longer than its own value. There is no ratio of truncated lengths to report.`
        : visible.length === 0
          ? `No bar reaches past ${fv(ctx, anchor)}, so there are no lengths to compare.`
          : `Only one bar reaches past ${fv(ctx, anchor)}, so there is no second length to compare it with.`;
    return {
      findings: [
        finding({
          id: 'bar-proportion',
          kind: 'discrepancy',
          title: `Bars start at ${fv(ctx, anchor)}, not zero`,
          observed: `Every bar grows from ${fv(ctx, anchor)}, so its length shows the value minus ${fv(ctx, anchor)} rather than the value.`,
          why: 'Readers judge bars by their length. When bars start away from zero, lengths are not proportional to the values.',
          how: [`Bars are drawn from b = ${fp(anchor)}`],
          limits: noRatio,
          alternatives,
          values: { anchor },
          references: [REFS.tufte],
        }),
      ],
      notEvaluated: [],
    };
  }

  const shortest = visible[0]!;
  const longest = visible[visible.length - 1]!;
  const vminDrawnTop = Math.min(shortest.v, far);
  const vmaxDrawnTop = Math.min(longest.v, far);
  const drawnRatio = (vmaxDrawnTop - a) / (vminDrawnTop - a);
  const dataRatio = longest.v / shortest.v;
  const lieFactor = dataRatio === 1 ? null : (drawnRatio - 1) / (dataRatio - 1);
  const s = (v: number) => fv(ctx, sign * v);

  // The drawn top of a bar that runs past the end of the axis is the axis
  // maximum, not the bar's value. The drawn ratio then measures the baseline
  // AND the clipping together, so the substituted number has to appear in the
  // arithmetic rather than arriving unexplained.
  const clipped = [
    ...(vmaxDrawnTop < longest.v ? [longest] : []),
    ...(vminDrawnTop < shortest.v ? [shortest] : []),
  ];
  const how = [
    `Bars are drawn from b = ${fp(anchor)}`,
    ...clipped.map(
      (d) =>
        `${d.m.label} runs past the end of the axis, so it is drawn only to ${fp(sign * far)} and not to its value of ${fp(sign * d.v)}`,
    ),
    `Drawn ratio = (${fp(sign * vmaxDrawnTop)} − ${fp(anchor)}) / (${fp(sign * vminDrawnTop)} − ${fp(anchor)}) = ${fr(drawnRatio)}`,
    `Data ratio = ${fp(sign * longest.v)} / ${fp(sign * shortest.v)} = ${fr(dataRatio)}`,
  ];
  if (lieFactor !== null) how.push(`Lie factor = (${fr(drawnRatio)} − 1) / (${fr(dataRatio)} − 1) = ${fr(lieFactor)}`);

  const observed =
    lieFactor === null
      ? `The bars have equal values (${s(shortest.v)}) and are drawn from ${fv(ctx, anchor)}.`
      : `The longest bar (${longest.m.label}, ${s(longest.v)}) is drawn ${fr(drawnRatio)} times as long as the shortest (${shortest.m.label}, ${s(shortest.v)}). The values themselves differ by a factor of ${fr(dataRatio)}.`;

  const why =
    lieFactor === null
      ? 'Readers judge bars by their length. Starting away from zero makes the length of every bar smaller than its value.'
      : `Readers judge bars by their length. Each bar here is drawn as its value minus ${fv(ctx, anchor)}, so the relative difference between the shortest and longest bar is drawn ${fr(lieFactor)} times as large as it is in the data. Tufte calls this ratio the lie factor; 1 means proportional.`;

  return {
    findings: [
      finding({
        id: 'bar-proportion',
        kind: 'discrepancy',
        title: `Bars start at ${fv(ctx, anchor)}, not zero`,
        observed,
        why,
        how,
        limits:
          'This describes the drawing, not the data or the intent of whoever made it. A floor above zero is a reasonable choice for dots or lines, where position rather than length carries the value. Whether the difference between groups matters is a question about the subject, not something this check can answer.' +
          (clipped.length
            ? ` And ${clipped.length === 1 ? 'the longest bar in that ratio is' : 'both bars in that ratio are'} cut off by the end of the axis, so the ratio reflects that clipping as well as the baseline. The clipping is reported on its own by the check for bars that run past the axis.`
            : ''),
        marks: [shortest.m.key, longest.m.key],
        alternatives,
        values: {
          anchor,
          shortest: sign * shortest.v,
          longest: sign * longest.v,
          shortestLabel: shortest.m.label,
          longestLabel: longest.m.label,
          drawnRatio,
          dataRatio,
          lieFactor,
          // The tops the drawn ratio was actually taken between, so every
          // number in its arithmetic appears here. They differ from the values
          // above only when a bar is cut off by the end of the axis. The count
          // is of the two bars in THIS ratio, not of every clipped bar on the
          // chart, which is what the clipped-bars check reports.
          drawnTopLongest: sign * vmaxDrawnTop,
          drawnTopShortest: sign * vminDrawnTop,
          clippedInRatio: clipped.length,
        },
        references: [REFS.tufte],
      }),
    ],
    notEvaluated: [],
  };
}

/** Bars on a logarithmic axis grow from an arbitrary floor. */
export function checkLogBars(ctx: CheckContext): CheckOutput {
  const { spec, model } = ctx;
  if (spec.kind !== 'bar' || spec.yScale !== 'log') return EMPTY;
  const floor = model.yDomain[0];
  const vals = model.marks.filter((m) => m.value > floor).map((m) => m.value);
  if (vals.length < 2) {
    // Bars on a log axis still grow from an arbitrary floor, but with fewer
    // than two drawn bars there is no length ratio to show it with.
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'log-bars',
          title: 'How much the logarithmic floor changes the bar lengths',
          reason: `Fewer than two bars rise above the axis floor (${fv(ctx, floor)}), so there are no two lengths to compare.`,
        },
      ],
    };
  }
  const lo = minOf(vals);
  const hi = maxOf(vals);
  if (lo === hi) {
    // log(hi/f) / log(lo/f) is identically 1 for every floor when the bars are
    // equal, so the finding's whole argument -- watch this number move when the
    // floor moves -- cannot be made. The floor is still arbitrary; say that
    // without offering a ratio as the evidence.
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'log-bars',
          title: 'How much the logarithmic floor changes the bar lengths',
          reason: `Every bar above the axis floor has the same value (${fv(ctx, hi)}), so the drawn ratio is 1 wherever the floor is put and there is no change in length to measure. The floor (${fv(ctx, floor)}) is still an arbitrary choice.`,
        },
      ],
    };
  }
  const ratioAt = (f: number) => Math.log(hi / f) / Math.log(lo / f);
  const now = ratioAt(floor);
  const lower = ratioAt(floor / 10);
  return {
    findings: [
      finding({
        id: 'log-bars',
        kind: 'consider',
        title: `Bars on a logarithmic axis grow from an arbitrary floor (${fv(ctx, floor)})`,
        observed: `With the axis starting at ${fv(ctx, floor)}, the longest bar is drawn ${fr(now)} times as long as the shortest. Start the same axis at ${fv(ctx, floor / 10)} and that becomes ${fr(lower)} times, with no change in the data.`,
        why: 'A logarithmic axis gives equal distances to equal ratios, which suits growth and wide ranges. It has no zero, so the length of a bar depends on where the axis happens to start, and comparing lengths has no fixed meaning.',
        how: [
          `Drawn ratio with floor f = log(${fp(hi)} / f) / log(${fp(lo)} / f)`,
          `f = ${fp(floor)}: ${fr(now)}`,
          `f = ${fp(floor / 10)}: ${fr(lower)}`,
        ],
        limits: 'The logarithmic scale itself may be the right choice. The concern is only that bars encode length from an arbitrary start.',
        alternatives: [{ label: 'Keep the log scale, show dots', patch: { kind: 'dot' } }],
        values: { floor, drawnRatio: now, drawnRatioLowerFloor: lower },
      }),
    ],
    notEvaluated: [],
  };
}

/** Whether zero means "none" for the plotted variable. */
export function checkMeasurement(ctx: CheckContext): CheckOutput {
  const { spec, y } = ctx;
  if (spec.kind !== 'bar') return EMPTY;
  if (y.measurement === 'interval') {
    return {
      findings: [
        finding({
          id: 'measurement-scale',
          kind: 'consider',
          title: `Bars imply amounts measured from zero, but zero is arbitrary for ${y.label}`,
          observed: `${y.label} is marked as a scale where zero is a convention rather than "none" (like °C or a calendar year). A bar's length then has no physical meaning, and ratios between bars do not either.`,
          why: 'A bar invites the reading "twice as long means twice as much". That only holds when zero means none of the quantity.',
          how: ['Measurement scale set to "Zero is arbitrary" in the Y variable options'],
          limits: 'This depends on what you declared about the variable. PlotProof cannot tell from numbers alone.',
          alternatives: [{ label: 'Show dots instead of bars', patch: { kind: 'dot' } }],
          values: { measurement: y.measurement },
        }),
      ],
      notEvaluated: [],
    };
  }
  if (y.measurement === 'unknown') {
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'measurement-scale',
          title: `Whether zero means "none" for ${y.label}`,
          reason:
            'Bar lengths only make sense when zero means none of the quantity (mass, counts, money), not when zero is a convention (°C, calendar years, test scores). Set this in the Y variable options to include it in the audit.',
        },
      ],
    };
  }
  return EMPTY;
}

/** Values that the axis range or scale prevents from being drawn correctly. */
export function checkHiddenValues(ctx: CheckContext): CheckOutput {
  const { model, spec } = ctx;
  const marks = model.marks;
  if (marks.length === 0) return EMPTY;
  const findings: Finding[] = [];
  // `listJoin` already supplies the final "and", so appending " and N more"
  // produced "A (1), B (2), C (3) and D (4) and 2 more".
  const names = (ms: Mark[]) => {
    const shown = ms.slice(0, 4).map((m) => `${m.label} (${fv(ctx, m.value)})`);
    return ms.length > 4 ? `${shown.join(', ')}, and ${ms.length - 4} more` : listJoin(shown);
  };

  const nonPositive = marks.filter((m) => m.visibility === 'nonpositive-log');
  if (nonPositive.length) {
    findings.push(
      finding({
        id: 'hidden-log',
        kind: 'discrepancy',
        title: `${plural(nonPositive.length, 'value')} cannot be drawn on a logarithmic axis`,
        observed: `${names(nonPositive)} ${nonPositive.length === 1 ? 'is' : 'are'} zero or negative. A logarithm is undefined there, so ${nonPositive.length === 1 ? 'it is' : 'they are'} missing from the chart without any visible sign.`,
        why: 'A reader cannot tell that a value is absent rather than never measured.',
        how: [`log(v) is undefined for v ≤ 0; ${nonPositive.length} of ${marks.length} marks affected`],
        limits: 'Zero and negative values may be valid data. The issue is that this axis cannot show them.',
        marks: nonPositive.map((m) => m.key),
        alternatives: [{ label: 'Use a linear axis', patch: { yScale: 'linear' } }],
        values: { count: nonPositive.length },
      }),
    );
  }

  const outside = marks.filter((m) => m.visibility === 'outside-high' || m.visibility === 'outside-low');
  if (outside.length) {
    findings.push(
      finding({
        id: 'hidden-range',
        kind: 'discrepancy',
        title: `${plural(outside.length, 'value')} ${outside.length === 1 ? 'falls' : 'fall'} outside the axis range and ${outside.length === 1 ? 'is' : 'are'} not drawn`,
        observed: `The axis runs from ${fv(ctx, model.yDomain[0])} to ${fv(ctx, model.yDomain[1])}. ${names(outside)} ${outside.length === 1 ? 'lies' : 'lie'} beyond it.`,
        why: 'Values cut off by the axis disappear from the comparison, and nothing in the chart says so.',
        how: [`Axis range [${fp(model.yDomain[0])}, ${fp(model.yDomain[1])}]`, `Marks outside: ${outside.length} of ${marks.length}`],
        limits: 'A deliberately restricted range can be fine if the caption says what was left out.',
        marks: outside.map((m) => m.key),
        alternatives: [{ label: 'Use the automatic axis range', patch: { yMin: null, yMax: null } }],
        values: { count: outside.length },
      }),
    );
  }

  const clipped = marks.filter((m) => m.visibility === 'clipped-high' || m.visibility === 'clipped-low');
  if (clipped.length) {
    findings.push(
      finding({
        id: 'clipped-bars',
        kind: 'discrepancy',
        title: `${plural(clipped.length, 'bar')} ${clipped.length === 1 ? 'runs' : 'run'} past the end of the axis and ${clipped.length === 1 ? 'is' : 'are'} cut off`,
        observed: `${names(clipped)} ${clipped.length === 1 ? 'extends' : 'extend'} beyond the axis (${fv(ctx, model.yDomain[0])} to ${fv(ctx, model.yDomain[1])}), so ${clipped.length === 1 ? 'it is' : 'they are'} drawn shorter than the value.`,
        why: 'A cut off bar looks like it ends where the axis ends.',
        how: [`Axis range [${fp(model.yDomain[0])}, ${fp(model.yDomain[1])}]`],
        limits: 'Some charts cut a single extreme bar on purpose and mark the break. This chart has no such mark.',
        marks: clipped.map((m) => m.key),
        alternatives: [{ label: 'Use the automatic axis range', patch: { yMin: spec.yMin, yMax: null } }],
        values: { count: clipped.length },
      }),
    );
  }

  // A group that reaches the chart with nothing to draw is not inside the axis
  // range and is not outside it: it has no value to place. `model.marks` has
  // already had it removed, so iterating the marks and then saying "every
  // value is drawn" asserted a property of a set the defect had emptied -- a
  // pass on exactly the check a reader scans for "is anything hidden?".
  const notEvaluated: NotEvaluated[] = [];
  if (model.undrawn.length > 0) {
    const u = model.undrawn;
    const listed = listJoin(u.slice(0, 4).map((g) => `${g.label} (${plural(g.rows, 'row')})`)) + (u.length > 4 ? ` and ${u.length - 4} more` : '');
    const one = u.length === 1;
    const why =
      u.every((g) => g.reason === 'unusable')
        ? `no row of ${one ? 'its own' : 'theirs'} carries a readable value`
        : u.every((g) => g.reason === 'excluded')
          ? `every observation of ${one ? 'its own' : 'theirs'} was excluded as a flagged outlier`
          : `${one ? 'it has' : 'they have'} no observation left to draw`;
    notEvaluated.push({
      id: 'hidden-values',
      title: 'Whether every value is drawn',
      reason: `${listed} ${one ? 'is' : 'are'} not drawn at all, because ${why}. Whether ${one ? 'a value of its own' : 'a value of theirs'} would fall inside the axis range cannot be assessed, so this check covers only the ${plural(marks.length, 'group')} that ${marks.length === 1 ? 'is' : 'are'} drawn.`,
    });
  } else if (findings.length === 0) {
    findings.push(pass('hidden-values', 'Every value falls inside the axis range and is drawn.'));
  }
  return { findings, notEvaluated };
}

/** For dots and lines, how much a range that excludes zero magnifies differences. Informational. */
export function checkVerticalZoom(ctx: CheckContext): CheckOutput {
  const { spec, model } = ctx;
  if (spec.kind === 'bar' || spec.yScale === 'log') return EMPTY;
  const [dmin, dmax] = model.yDomain;
  const visible = model.marks.filter((m) => m.visibility === 'visible');
  const values = visible.map((m) => m.value);
  // The range below is over the marks inside the axis, which is the right set
  // for an occupancy figure. The sentence used to call them "the plotted
  // values", which is false when a mark lies off scale: `hidden-range` reports
  // that mark separately, and the two findings then disagreed about what was
  // plotted.
  const offScale = model.marks.length - visible.length;
  if (values.length < 2) return EMPTY;
  const lo = minOf(values);
  const hi = maxOf(values);
  const sameSign = lo > 0 || hi < 0;
  const zeroInside = dmin <= 0 && dmax >= 0;
  if (zeroInside || !sameSign || lo === hi) return EMPTY;
  const drawnPhrase = offScale > 0 ? 'The values inside the axis range' : 'The plotted values';
  const occupancy = (hi - lo) / (dmax - dmin);
  const magLo = Math.min(Math.abs(lo), Math.abs(hi));
  const magHi = Math.max(Math.abs(lo), Math.abs(hi));
  const relative = magHi / magLo - 1;
  const withZero = lo > 0 ? (hi - lo) / Math.max(dmax, hi) : (hi - lo) / Math.max(-dmin, -lo);
  // Share of height is a ratio of differences and holds on any numeric scale.
  // Relative spread and "include zero" are ratios of the values themselves, so
  // they depend on where the scale's zero was put and mean nothing when that
  // zero is a convention (degrees Celsius, a calendar year, a test score).
  const interval = ctx.y.measurement === 'interval';
  const heightLine = `Share of height = (${fp(hi)} − ${fp(lo)}) / (${fp(dmax)} − ${fp(dmin)}) = ${formatPercent(occupancy, 1)}`;
  const how = interval
    ? [heightLine, `No ratio is formed: zero is a convention for ${ctx.y.label}, so ${fp(magHi)} / ${fp(magLo)} would change with the scale's zero`]
    : [heightLine, `Relative spread = ${fp(magHi)} / ${fp(magLo)} − 1 = ${formatPercent(relative, 1)}`];
  if (!interval && ctx.y.measurement === 'unknown') {
    how.push(`Relative spread and the suggestion to include zero assume zero means none of the quantity. The measurement scale for ${ctx.y.label} is not set.`);
  }
  return {
    findings: [
      finding({
        id: 'vertical-zoom',
        kind: 'note',
        title: `The axis excludes zero; the values fill ${formatPercent(occupancy)} of its height`,
        observed: interval
          ? `${drawnPhrase} run from ${fv(ctx, lo)} to ${fv(ctx, hi)} and fill ${formatPercent(occupancy, 1)} of the axis. How large that difference is cannot be stated as a percentage of the values, because zero is a convention for ${ctx.y.label}.`
          : `${drawnPhrase} run from ${fv(ctx, lo)} to ${fv(ctx, hi)}, so the largest magnitude is ${formatPercent(relative, relative < 0.1 ? 1 : 0)} above the smallest. On an axis that includes zero, the same values would fill ${formatPercent(withZero, withZero < 0.1 ? 1 : 0)} of the height.`,
        why: 'For dots and lines, position carries the value, so a range that excludes zero is often the right choice and makes changes readable. It also makes any change look large. Whether a change of this size matters depends on the subject.',
        how,
        limits: interval
          ? 'This is not a problem in itself. It is here so the size of the visual change can be seen. Including zero is not offered, because on this scale the position of zero carries no meaning.'
          : 'This is not a problem in itself. It is here so the size of the visual change can be compared with the size of the numerical change.',
        alternatives: interval ? [] : [{ label: 'Include zero for scale', patch: lo > 0 ? { yMin: 0 } : { yMax: 0 } }],
        values: interval
          ? { occupancy, relative: null, withZero: null, measurement: 'interval' }
          : { occupancy, relative, withZero },
      }),
    ],
    notEvaluated: [],
  };
}

/** Wide dynamic range on a linear axis compresses small values. */
export function checkDynamicRange(ctx: CheckContext): CheckOutput {
  const { spec, model } = ctx;
  if (spec.yScale !== 'linear') return EMPTY;
  const values = model.marks.map((m) => m.value).filter((v) => v > 0);
  if (values.length < 3) return EMPTY;
  // The span is a ratio, so it needs every mark to be positive. When some are
  // not, say so: the values can still span orders of magnitude, and a silent
  // skip is indistinguishable from "checked and nothing to report".
  if (values.length !== model.marks.length) {
    const nonPositive = model.marks.length - values.length;
    const span = Math.log10(maxOf(values) / minOf(values));
    if (span < 3) return EMPTY;
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'dynamic-range',
          title: 'Whether a wide range of values is compressed on this axis',
          reason: `The positive values span ${fr(span)} orders of magnitude, but ${plural(nonPositive, 'mark')} ${nonPositive === 1 ? 'is' : 'are'} zero or negative, so the span is a ratio that cannot be formed. A logarithmic axis cannot show those marks either.`,
        },
      ],
    };
  }
  const lo = minOf(values);
  const hi = maxOf(values);
  const orders = Math.log10(hi / lo);
  if (orders < 3) return EMPTY;
  if (ctx.y.measurement === 'interval') {
    // hi / lo depends on where the scale's zero was put, and a logarithmic axis
    // is meaningless for the same reason, so neither the finding nor its
    // alternative can be offered.
    return {
      findings: [],
      notEvaluated: [
        {
          id: 'dynamic-range',
          title: 'Whether a wide range of values is compressed on this axis',
          reason: `The span is the ratio of the largest value to the smallest, and zero is a convention for ${ctx.y.label}, so that ratio would change with the scale's zero. A logarithmic axis is not meaningful on this scale either.`,
        },
      ],
    };
  }
  const [dmin, dmax] = model.yDomain;
  const squeezed = values.filter((v) => (v - dmin) / (dmax - dmin) < 0.05).length;
  return {
    findings: [
      finding({
        id: 'dynamic-range',
        kind: 'note',
        title: `Values span ${fr(orders)} orders of magnitude on a linear axis`,
        observed: `${squeezed} of ${values.length} marks sit in the lowest 5% of the axis height, where differences between them are hard to see.`,
        why: 'On a linear axis the largest values set the scale. Smaller values are squeezed together near the bottom.',
        how: [`log10(${fp(hi)} / ${fp(lo)}) = ${fr(orders)}`, `Marks below 5% of the axis height: ${squeezed}`],
        limits:
          'A logarithmic axis answers a different question: equal distances mean equal ratios, not equal differences. Some readers misread log axes, so label them clearly if you use one.',
        alternatives: [
          { label: 'Use a logarithmic axis', patch: spec.kind === 'bar' ? { yScale: 'log', kind: 'dot' } : { yScale: 'log' } },
        ],
        values: { orders, squeezed },
      }),
    ],
    notEvaluated: [],
  };
}
