import { formatDate, formatPercent, listJoin, plural } from '../format';
import type { ColumnProfile, Finding, NotEvaluated } from '../types';
import { type CheckContext, type CheckOutput, finding, pass } from './context';
import { MISSING_DIFFERENTIAL, MISSING_GROUP_SHARE, MISSING_MIN_GROUP_ROWS } from './thresholds';

function col(ctx: CheckContext, name: string): ColumnProfile {
  return ctx.dataset.columns.find((c) => c.name === name)!;
}

/** Explicit missing values, unparseable entries and rows without an x value. */
export function checkMissing(ctx: CheckContext): CheckOutput {
  const { model, spec, y } = ctx;
  const { missingX, missingY, unparseableY, total } = model.rows;
  const findings: Finding[] = [];
  if (missingX + missingY + unparseableY === 0) {
    return {
      findings: [pass('missing', `No missing values in ${ctx.xLabel} or ${y.label}.`, [`${plural(total, 'row')} checked`])],
      notEvaluated: [],
    };
  }

  // Breakdown of rows without a y value, by x group, for bar and dot charts.
  const xCol = col(ctx, spec.x);
  const yCol = col(ctx, spec.y);
  // Three tallies per group, not one. A blank and an entry like "<5" are
  // different facts about the source and get different findings, but they have
  // the SAME consequence for the drawn mark: the row does not reach it. The
  // share tests below therefore run on `unusable`, while `missing` and
  // `unparseable` stay separate for the text. Counting only blanks here let a
  // group lose nine rows in ten to "<5" and register as fully complete.
  const byGroup = new Map<string, { missing: number; unparseable: number; total: number }>();
  const unparseableRows = new Set(yCol.unparseableRows);
  if (spec.kind !== 'line' || xCol.type === 'category') {
    for (let r = 0; r < ctx.dataset.rowCount; r++) {
      const x = xCol.values[r];
      if (x === null || x === undefined) continue;
      const key = String(x);
      const g = byGroup.get(key) ?? { missing: 0, unparseable: 0, total: 0 };
      g.total++;
      if (unparseableRows.has(r)) g.unparseable++;
      else if (yCol.values[r] === null) g.missing++;
      byGroup.set(key, g);
    }
  }
  const unusableOf = (g: { missing: number; unparseable: number }) => g.missing + g.unparseable;
  // Rows that actually reach the mark, read off the model rather than inferred
  // by subtraction. `total - missing` ignores unparseable rows and outlier
  // exclusion, and this number is a specific claim about the drawn mark.
  const retainedOf = new Map(model.marks.map((m) => [m.key, m.stats.n]));
  const labelOf = new Map(model.marks.map((m) => [m.key, m.label]));
  const groupsWithMissing = [...byGroup.entries()].filter(([, g]) => unusableOf(g) > 0);
  // For a positional line, name the positions instead of grouping.
  const positionsMissing: string[] = [];
  if (byGroup.size === 0) {
    for (let r = 0; r < ctx.dataset.rowCount && positionsMissing.length < 6; r++) {
      const x = xCol.values[r];
      if (x !== null && x !== undefined && yCol.values[r] === null && !unparseableRows.has(r)) {
        positionsMissing.push(typeof x === 'number' && xCol.type === 'date' ? formatDate(x, xCol.dateGranularity ?? 'day') : String(x));
      }
    }
  }
  // UNITS AND PRECISION. `differential` is a difference of two shares, so it is
  // percentage POINTS, not a percentage; printing it with a % sign beside two
  // real percentages invites exactly the confusion this product exists to
  // catch, so it is spelled out.
  //
  // Precision is not cosmetic here. These numbers are compared with the two
  // thresholds, and rounding them to whole percent printed "50%" beside a rule
  // reading "raised when one group exceeds 50%" for a finding that had
  // escalated on 50.4%. The tier was then unreproducible from the arithmetic
  // the finding shows, which is the one thing `thresholds.ts` promises. Each
  // share is printed with the fewest digits that keep it on the correct side of
  // the threshold it is tested against.
  const digitsAgainst = (value: number, threshold: number): number => {
    for (let d = 0; d <= 4; d++) {
      const pv = Number((value * 100).toFixed(d));
      const pt = Number((threshold * 100).toFixed(d));
      if (value === threshold || (value > threshold && pv > pt) || (value < threshold && pv < pt)) return d;
    }
    return 4;
  };
  const sharePrecise = (v: number, threshold: number) => formatPercent(v, digitsAgainst(v, threshold));
  const points = (d: number, threshold = MISSING_DIFFERENTIAL) => {
    const n = Number((d * 100).toFixed(digitsAgainst(d, threshold)));
    return `${n} ${n === 1 ? 'percentage point' : 'percentage points'}`;
  };
  // What the group's mark actually rests on. Three cases, and they used to be
  // one: a group with no mark fell through a `??` fallback to
  // `total - unusable`, printing "so its summary rests on 0 rows" for a group
  // that is not drawn at all -- a subtraction indistinguishable from a
  // measurement. And where the outlier setting dropped further rows, "so"
  // asserted an arithmetic relation between two numbers that does not hold
  // (11 rows, 6 unusable, "so" 4 retained). The connective is now "and", which
  // is true in every case, and the outlier rows are named.
  const restsClause = (k: string, g: { total: number; missing: number; unparseable: number }) => {
    const n = retainedOf.get(k);
    if (n === undefined) return 'and it is not drawn at all';
    const alsoExcluded = g.total - unusableOf(g) - n;
    const tail =
      alsoExcluded > 0
        ? `, ${plural(alsoExcluded, 'further row')} having been left out by the outlier setting`
        : '';
    return `and its summary rests on ${plural(n, 'row')}${tail}`;
  };
  // One precision for the whole list, not per entry: mixing them printed
  // "A 35 of 100 (35%) and B 5 of 100 (5.0%)" in one sentence. The list also
  // has to agree with the escalation sentence, which prints the worst share to
  // whatever precision keeps it on the right side of the threshold -- 50% here
  // and 50.4% there is the same prose/arithmetic disagreement in miniature.
  const breakdownDigits = Math.max(
    ...groupsWithMissing.map(([, g]) => {
      const share = unusableOf(g) / g.total;
      return Math.max(share < 0.1 ? 1 : 0, digitsAgainst(share, MISSING_GROUP_SHARE));
    }),
    0,
  );
  const breakdown = groupsWithMissing
    .slice(0, 6)
    .map(([k, g]) => {
      const u = unusableOf(g);
      const share = u / g.total;
      const split = g.unparseable > 0 && g.missing > 0 ? ` — ${g.missing} blank, ${g.unparseable} not a number` : g.unparseable > 0 ? ' — not a number' : '';
      return `${labelOf.get(k) ?? k} ${u} of ${g.total} (${formatPercent(share, breakdownDigits)})${split}`;
    });

  // How severe is it? A Note is the right tier for a few scattered blanks and
  // the wrong one for a bar resting on 4% of its rows beside a bar resting on
  // all of its own. Two conditions escalate, and the finding says which fired.
  // Groups below MISSING_MIN_GROUP_ROWS rows are excluded from the SHARE tests
  // only -- their missing rows still count everywhere else -- because a share
  // computed over three rows is a count wearing a percentage sign.
  const sizable = [...byGroup.entries()].filter(([, g]) => g.total >= MISSING_MIN_GROUP_ROWS);
  const shares = sizable.map(([k, g]) => ({ key: k, share: unusableOf(g) / g.total, ...g }));
  const worst = shares.reduce<(typeof shares)[number] | null>((a, b) => (a === null || b.share > a.share ? b : a), null);
  const best = shares.reduce<(typeof shares)[number] | null>((a, b) => (a === null || b.share < a.share ? b : a), null);
  // null, not 0, when fewer than two groups are big enough to compare. Zero is
  // a measurement meaning "the groups are equally complete"; this is the
  // absence of one, and the skip is disclosed in `how` either way.
  const differential = worst && best && shares.length >= 2 ? worst.share - best.share : null;
  const heavy = worst !== null && worst.share > MISSING_GROUP_SHARE;
  const uneven = differential !== null && differential > MISSING_DIFFERENTIAL;
  const escalate = heavy || uneven;
  const nameOf = (k: string) => labelOf.get(k) ?? k;
  // One sentence, not two. When a group is both the heaviest and the far end
  // of the spread -- which is the common case -- stating each rule separately
  // repeats the same number three times. The clauses are therefore composed
  // rather than listed.
  let reason = '';
  if (heavy && uneven && worst && best) {
    reason =
      `${nameOf(worst.key)} has no usable ${y.label} in ${sharePrecise(worst.share, MISSING_GROUP_SHARE)} of its ${worst.total} rows, ` +
      `${restsClause(worst.key, worst)}, while ${nameOf(best.key)} is missing ` +
      `${unusableOf(best) === 0 ? 'none' : sharePrecise(best.share, MISSING_GROUP_SHARE)} of its ${best.total}`;
  } else if (heavy && worst) {
    reason = `${nameOf(worst.key)} has no usable ${y.label} in ${sharePrecise(worst.share, MISSING_GROUP_SHARE)} of its ${worst.total} rows, ${restsClause(worst.key, worst)}`;
  } else if (uneven && worst && best) {
    reason =
      `completeness differs across the groups by ${points(differential!)}: ` +
      `${nameOf(worst.key)} has no usable ${y.label} in ${sharePrecise(worst.share, MISSING_GROUP_SHARE)} of its rows and ${nameOf(best.key)} ` +
      `${unusableOf(best) === 0 ? 'none' : sharePrecise(best.share, MISSING_GROUP_SHARE)}`;
  }

  // The escalation rule and its inputs are disclosed whether or not the tests
  // could run, because "we did not test this" and "we tested and it was fine"
  // are different things to a reader and were previously indistinguishable.
  const escalationHow =
    sizable.length >= 2
      ? [
          `Largest share of unusable rows in one group: ${sharePrecise(worst!.share, MISSING_GROUP_SHARE)}; smallest: ${sharePrecise(best!.share, MISSING_GROUP_SHARE)}; difference ${points(differential!)}`,
          `Raised above a note when one group exceeds ${formatPercent(MISSING_GROUP_SHARE, 0)} unusable, or the groups differ by more than ${points(MISSING_DIFFERENTIAL, Number.NaN)}; groups under ${MISSING_MIN_GROUP_ROWS} rows are not counted in those two tests`,
        ]
      : [
          `Fewer than two groups have ${MISSING_MIN_GROUP_ROWS} rows or more, so the share and difference tests were not run; the per-group counts above are the measurement`,
        ];
  const groupValues = {
    worstGroupShare: worst?.share ?? null,
    differential,
    escalated: escalate,
    shareTestsRun: sizable.length >= 2,
  };

  if (missingY > 0) {
    findings.push(
      finding({
        id: 'missing-y',
        kind: escalate ? 'consider' : 'note',
        title: escalate
          ? `${plural(missingY, 'row')} ${missingY === 1 ? 'has' : 'have'} no ${y.label}, and ${uneven ? 'not evenly across the groups' : 'one group loses most of its rows'}`
          : `${plural(missingY, 'row')} ${missingY === 1 ? 'has' : 'have'} no ${y.label} and ${missingY === 1 ? 'is' : 'are'} left out`,
        observed:
          (escalate ? `${reason}. ` : '') +
          (breakdown.length > 0
            ? `By group: ${listJoin(breakdown)}${groupsWithMissing.length > 6 ? `, and ${groupsWithMissing.length - 6} more groups` : ''}.`
            : positionsMissing.length > 0
              ? `At ${listJoin(positionsMissing)}${missingY > positionsMissing.length ? ` and ${missingY - positionsMissing.length} more` : ''}.`
              : `${missingY} of ${total} rows ${missingY === 1 ? 'is' : 'are'} affected.`),
        why: uneven
          ? 'Summaries are computed from the rows that remain. When some groups lose far more rows than others, the marks are computed from systematically different subsets and the comparison between them, which is what the chart is for, is the part that breaks.'
          : heavy
            ? 'Summaries are computed from the rows that remain. A mark built from a small remnant of its group is drawn the same size and weight as one built from a complete group, and nothing in the chart distinguishes them.'
            : 'Summaries are computed from the rows that remain. If values are missing more often in some groups or for some reason related to the value itself, the summaries can shift.',
        how: [
          'Empty cells and the tokens NA, N/A, NaN, null, None, #N/A, "." and ".." are treated as missing',
          `Rows left out: ${missingY} of ${total}`,
          ...(unparseableY > 0 ? [`A further ${unparseableY} ${unparseableY === 1 ? 'row carries an entry that is' : 'rows carry entries that are'} not a number; those rows count as unusable in the shares below`] : []),
          ...escalationHow,
        ],
        limits:
          'Why values are missing cannot be determined from the file. Missing at random and missing for a reason look the same here.' +
          (escalate ? ' The thresholds that raised this above a note are a judgement, set in src/core/checks/thresholds.ts; the shares above are the measurement.' : ''),
        values: { missingY, unparseableY, total, ...groupValues },
      }),
    );
  }

  if (unparseableY > 0) {
    const examples = yCol.unparseableExamples.slice(0, 3).map((e) => `"${e}"`);
    findings.push(
      finding({
        id: 'unparseable-y',
        kind: 'consider',
        title: `${plural(unparseableY, `${y.label} entry`, `${y.label} entries`)} ${unparseableY === 1 ? 'is' : 'are'} not a number and ${unparseableY === 1 ? 'is' : 'are'} left out`,
        observed:
          `For example ${listJoin(examples)}.` +
          // Without this the whole group-level picture was invisible whenever
          // the unusable rows happened to be unparseable rather than blank: an
          // identical chart escalated with blanks and said nothing with "<5".
          (escalate && reason ? ` ${reason[0]!.toUpperCase()}${reason.slice(1)}.` : '') +
          (breakdown.length > 0
            ? ` By group: ${listJoin(breakdown)}${groupsWithMissing.length > 6 ? `, and ${groupsWithMissing.length - 6} more groups` : ''}.`
            : ''),
        why: 'Entries such as "<5", "12*" or "n.s." often mean a value was censored, estimated or annotated at the source. Dropping them can bias a summary in one direction, for instance when every "<5" is a small value.',
        how: [
          'A cell counts as a number if it matches a plain decimal or scientific notation, with optional thousands separators',
          `Entries that are not a number: ${unparseableY} of ${total}`,
          ...escalationHow,
        ],
        limits: 'PlotProof does not guess what the original entries mean. Check the source and decide how to code them.',
        values: { unparseableY, total, ...groupValues },
      }),
    );
  }

  if (missingX > 0) {
    findings.push(
      finding({
        id: 'missing-x',
        kind: 'note',
        title: `${plural(missingX, 'row')} ${missingX === 1 ? 'has' : 'have'} no ${ctx.xLabel} and ${missingX === 1 ? 'is' : 'are'} left out`,
        observed: `${missingX} of ${total} rows cannot be placed on the chart.`,
        why: 'These rows do not appear anywhere in the chart.',
        how: ['Same missing value rules as above'],
        limits: 'Whether these rows belong to an existing group cannot be told from the file.',
        values: { missingX, total },
      }),
    );
  }
  return { findings, notEvaluated: [] };
}

/** Missing periods in a regular series, and whether the line is drawn across them. */
export function checkGaps(ctx: CheckContext): CheckOutput {
  const { model, spec } = ctx;
  if (spec.kind !== 'line') return { findings: [], notEvaluated: [] };
  const notEvaluated: NotEvaluated[] = [];
  if (model.xType === 'category') {
    notEvaluated.push({
      id: 'gaps',
      title: 'Missing periods in the series',
      reason: `${ctx.xLabel} holds labels, not dates or numbers, so PlotProof cannot tell which positions are expected.`,
    });
    return { findings: [], notEvaluated };
  }
  if (!model.regularity) {
    if (model.marks.length >= 3) {
      notEvaluated.push({
        id: 'gaps',
        title: 'Missing periods in the series',
        reason: `PlotProof could not infer a regular step from ${ctx.xLabel}: its median spacing does not divide the gaps between the values. That is a limit of the step detector rather than a finding about the data, and without an expected step there is no way to say which positions are missing.`,
      });
    }
    return { findings: [], notEvaluated };
  }
  const reg = model.regularity;
  const totalMissing = model.gaps.reduce((acc, g) => acc + g.missingCount, 0);
  const how = [
    `Expected step: ${reg.label} (the median spacing between consecutive values of ${ctx.xLabel})`,
    'A gap is any step larger than the expected one',
  ];
  if (totalMissing === 0) {
    return { findings: [pass('gaps', `No missing periods: every ${reg.label} from start to end has a value.`, how)], notEvaluated };
  }
  const unit = reg.unit === 'number' ? 'position' : reg.label;
  const describe = model.gaps
    .slice(0, 5)
    .map((g) => (g.missingCount === 1 ? g.firstLabel : `${g.firstLabel} to ${g.lastLabel} (${g.missingCount})`));
  const listText = listJoin(describe) + (model.gaps.length > 5 ? `, and ${model.gaps.length - 5} more gaps` : '');
  const explicit = model.gaps.reduce((acc, g) => acc + g.explicitMissing, 0);
  const provenance =
    explicit === 0
      ? `None of these appear in the file; the rows are absent.`
      : explicit === totalMissing
        ? `All of these appear in the file with an empty value.`
        : `${explicit} of these ${explicit === 1 ? 'appears' : 'appear'} in the file with an empty value; the others are absent.`;
  const markKeys = model.gaps.flatMap((g) => [model.marks[g.after]!.key, model.marks[g.after + 1]!.key]);
  const unitPlural = (n: number) => (n === 1 ? unit : unit === 'position' ? 'positions' : `${unit}s`);

  if (spec.gaps === 'connect') {
    return {
      findings: [
        finding({
          id: 'gaps',
          kind: 'consider',
          title: `The line is drawn across ${totalMissing} missing ${unitPlural(totalMissing)}`,
          observed: `Missing: ${listText}. ${provenance}`,
          why: 'A continuous line implies values between its points. Across a gap those values were never observed, and the straight segment can hide a dip, a spike or a break in how the data were collected.',
          how,
          limits: 'Joining across short gaps is a common convention. The concern is that the chart gives no sign the gap exists.',
          marks: markKeys,
          alternatives: [{ label: 'Break the line at missing periods', patch: { gaps: 'break' } }],
          values: { missing: totalMissing, gaps: model.gaps.length, explicit },
        }),
      ],
      notEvaluated,
    };
  }
  return {
    findings: [
      finding({
        id: 'gaps',
        kind: 'note',
        title: `The line breaks at ${totalMissing} missing ${unitPlural(totalMissing)}`,
        observed: `Missing: ${listText}. ${provenance}`,
        why: 'Breaking the line shows readers where no value was recorded.',
        how,
        limits: 'Whether the missing periods matter depends on why they are missing, which the file does not say.',
        marks: markKeys,
        values: { missing: totalMissing, gaps: model.gaps.length, explicit },
      }),
    ],
    notEvaluated,
  };
}
