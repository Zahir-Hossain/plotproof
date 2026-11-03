import { formatDate, formatPercent, listJoin, plural } from '../format';
import type { ColumnProfile, Finding, NotEvaluated } from '../types';
import { type CheckContext, type CheckOutput, finding, pass } from './context';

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
      findings: [pass('missing', `No missing values in ${ctx.xLabel} or ${y.label}.`, [`${total} rows checked`])],
      notEvaluated: [],
    };
  }

  // Breakdown of rows without a y value, by x group, for bar and dot charts.
  const xCol = col(ctx, spec.x);
  const yCol = col(ctx, spec.y);
  const byGroup = new Map<string, { missing: number; total: number }>();
  const unparseableRows = new Set(yCol.unparseableRows);
  if (spec.kind !== 'line' || xCol.type === 'category') {
    for (let r = 0; r < ctx.dataset.rowCount; r++) {
      const x = xCol.values[r];
      if (x === null || x === undefined) continue;
      const key = String(x);
      const g = byGroup.get(key) ?? { missing: 0, total: 0 };
      g.total++;
      if (yCol.values[r] === null && !unparseableRows.has(r)) g.missing++;
      byGroup.set(key, g);
    }
  }
  const labelOf = new Map(model.marks.map((m) => [m.key, m.label]));
  const groupsWithMissing = [...byGroup.entries()].filter(([, g]) => g.missing > 0);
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
  const breakdown = groupsWithMissing
    .slice(0, 6)
    .map(([k, g]) => `${labelOf.get(k) ?? k} ${g.missing} of ${g.total} (${formatPercent(g.missing / g.total, g.missing / g.total < 0.1 ? 1 : 0)})`);

  if (missingY > 0) {
    findings.push(
      finding({
        id: 'missing-y',
        kind: 'note',
        title: `${plural(missingY, 'row')} ${missingY === 1 ? 'has' : 'have'} no ${y.label} value and ${missingY === 1 ? 'is' : 'are'} left out`,
        observed:
          breakdown.length > 0
            ? `By group: ${listJoin(breakdown)}${groupsWithMissing.length > 6 ? `, and ${groupsWithMissing.length - 6} more groups` : ''}.`
            : positionsMissing.length > 0
              ? `At ${listJoin(positionsMissing)}${missingY > positionsMissing.length ? ` and ${missingY - positionsMissing.length} more` : ''}.`
              : `${missingY} of ${total} rows ${missingY === 1 ? 'is' : 'are'} affected.`,
        why: 'Summaries are computed from the rows that remain. If values are missing more often in some groups or for some reason related to the value itself, the summaries can shift.',
        how: [
          'Empty cells and the tokens NA, N/A, NaN, null, None, #N/A, "." and ".." are treated as missing',
          `Rows left out: ${missingY} of ${total}`,
        ],
        limits: 'Why values are missing cannot be determined from the file. Missing at random and missing for a reason look the same here.',
        values: { missingY, total },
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
        observed: `For example ${listJoin(examples)}.`,
        why: 'Entries such as "<5", "12*" or "n.s." often mean a value was censored, estimated or annotated at the source. Dropping them can bias a summary in one direction, for instance when every "<5" is a small value.',
        how: ['A cell counts as a number if it matches a plain decimal or scientific notation, with optional thousands separators'],
        limits: 'PlotProof does not guess what the original entries mean. Check the source and decide how to code them.',
        values: { unparseableY },
      }),
    );
  }

  if (missingX > 0) {
    findings.push(
      finding({
        id: 'missing-x',
        kind: 'note',
        title: `${plural(missingX, 'row')} ${missingX === 1 ? 'has' : 'have'} no ${ctx.xLabel} value and ${missingX === 1 ? 'is' : 'are'} left out`,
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
        reason: `The spacing of ${ctx.xLabel} is irregular, so PlotProof cannot tell which positions are expected.`,
      });
    }
    return { findings: [], notEvaluated };
  }
  const reg = model.regularity;
  const totalMissing = model.gaps.reduce((acc, g) => acc + g.missingCount, 0);
  const how = [
    `Expected step: ${reg.label} (the most common spacing between consecutive values of ${ctx.xLabel})`,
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
