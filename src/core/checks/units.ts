import { describeFactor, parseUnit, unitFromColumnName } from '../units';
import { type CheckContext, type CheckOutput, finding, fp } from './context';

/**
 * Units: report any conversion applied, and catch a unit label that
 * contradicts the column name (the usual sign of a relabel without a
 * conversion, which would misstate every value by a constant factor).
 */
export function checkUnits(ctx: CheckContext): CheckOutput {
  const { units, spec } = ctx;
  const out: CheckOutput = { findings: [], notEvaluated: [] };
  const hinted = unitFromColumnName(spec.y);
  const declared = parseUnit(units.fileUnit);

  if (units.factor !== 1) {
    out.findings.push(
      finding({
        id: 'unit-conversion',
        kind: 'note',
        title: `Values are shown in ${units.displayUnit}, converted from ${units.fileUnit} in the file`,
        observed: `Every value, interval and axis limit was multiplied by ${fp(units.factor)}. Ratios, orderings and the other findings do not change with a conversion.`,
        why: 'Readers and the audit report need to know that the numbers on the chart are not the numbers in the file.',
        how: [`1 ${units.fileUnit} = ${fp(units.factor)} ${units.displayUnit}`, `Displayed value = file value ${describeFactor(units.factor)}`],
        limits: 'The conversion is only as right as the unit declared for the file.',
        values: { fileUnit: units.fileUnit, displayUnit: units.displayUnit, factor: units.factor },
      }),
    );
  }

  if (hinted && declared && hinted.symbol !== declared.symbol) {
    const sameDimension = hinted.dimension === declared.dimension;
    const ratio = sameDimension ? hinted.toBase / declared.toBase : null;
    out.findings.push(
      finding({
        id: 'unit-name-mismatch',
        kind: 'consider',
        title: `The column name suggests ${hinted.symbol}, but the file's unit is given as ${declared.symbol}`,
        observed: `"${spec.y}" ends in ${hinted.symbol} (${hinted.name}s); the unit stated for the numbers in the file is ${declared.symbol} (${declared.name}s).${
          ratio !== null
            ? ` If the numbers really are in ${hinted.symbol}, every value is labelled ${ratio > 1 ? `${fp(ratio)} times too small` : `${fp(1 / ratio)} times too large`}.`
            : ''
        }`,
        why: 'Changing a unit label does not convert the numbers. A label that disagrees with the data misstates every value by the same factor, and nothing in the chart reveals it.',
        how: [`Column name suffix: ${hinted.symbol}`, `Unit stated for the file: ${declared.symbol}${units.source === 'declared' ? ' (set in PlotProof)' : ''}`],
        limits: 'Column names are a hint, not proof. Check the source of the file; if the name is wrong, ignore this.',
        values: { hinted: hinted.symbol, declared: declared.symbol },
      }),
    );
  }

  if (!units.fileUnit) {
    out.notEvaluated.push({
      id: 'unit',
      title: `The unit of ${ctx.y.label}`,
      reason: hinted
        ? `Not stated. The column name suggests ${hinted.symbol} (${hinted.name}s); state it under Names and units if that is right.`
        : 'Not stated, so values are shown without a unit. State it under Names and units.',
    });
  }
  return out;
}
