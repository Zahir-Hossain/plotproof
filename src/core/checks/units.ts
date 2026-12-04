import { columnNameUnitHint, describeFactor, parseUnit } from '../units';
import { type CheckContext, type CheckOutput, finding, fp } from './context';

/**
 * Units: report any conversion applied, and catch a unit label that
 * contradicts the column name (the usual sign of a relabel without a
 * conversion, which would misstate every value by a constant factor).
 */
export function checkUnits(ctx: CheckContext): CheckOutput {
  const { units, spec } = ctx;
  const out: CheckOutput = { findings: [], notEvaluated: [] };
  const hint = columnNameUnitHint(spec.y);
  const hinted = hint?.unit ?? null;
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

  if (hint && hinted && declared && hinted.symbol !== declared.symbol) {
    const sameDimension = hinted.dimension === declared.dimension;
    const ratio = sameDimension ? hinted.toBase / declared.toBase : null;
    // A short or ambiguous suffix is a guess about the name, not evidence about
    // the data. Consider is the accusatory tier and saying "your declared unit
    // contradicts your data" on the strength of one character is exactly the
    // unsupported accusation the studio brief forbids.
    const weak = hint.strength === 'weak';
    const misstatement =
      ratio !== null
        ? ` If the numbers really are in ${hinted.symbol}, every value is labelled ${ratio > 1 ? `${fp(ratio)} times too small` : `${fp(1 / ratio)} times too large`}.`
        : '';
    out.findings.push(
      finding({
        id: 'unit-name-mismatch',
        kind: weak ? 'note' : 'consider',
        title: weak
          ? `The column name ends in ${hinted.symbol}, which is also a unit, and the file's unit is given as ${declared.symbol}`
          : `The column name suggests ${hinted.symbol}, but the file's unit is given as ${declared.symbol}`,
        observed: weak
          ? `"${spec.y}" ends in ${hinted.symbol}, which could be ${hinted.name}s or could be an abbreviation. The unit stated for the numbers in the file is ${declared.symbol} (${declared.name}s). This is raised only so you can confirm the file's unit is right.${misstatement}`
          : `"${spec.y}" ends in ${hinted.symbol} (${hinted.name}s); the unit stated for the numbers in the file is ${declared.symbol} (${declared.name}s).${misstatement}`,
        why: 'Changing a unit label does not convert the numbers. A label that disagrees with the data misstates every value by the same factor, and nothing in the chart reveals it.',
        how: [
          `Column name suffix: ${hinted.symbol}`,
          ...(weak ? [`Weak match: ${hint.caution}`] : []),
          `Unit stated for the file: ${declared.symbol}${units.source === 'declared' ? ' (set in PlotProof)' : ''}`,
        ],
        limits: weak
          ? 'Column names are a hint, not proof, and a short suffix is a weak hint. Suffixes like these are abbreviations at least as often as units, so this is a Note rather than a problem to fix.'
          : 'Column names are a hint, not proof. Check the source of the file; if the name is wrong, ignore this.',
        values: { hinted: hinted.symbol, declared: declared.symbol, strength: hint.strength },
      }),
    );
  }

  if (!units.fileUnit) {
    out.notEvaluated.push({
      id: 'unit',
      title: `The unit of ${ctx.y.label}`,
      reason:
        hint && hinted
          ? hint.strength === 'weak'
            ? `Not stated. The column name ends in ${hinted.symbol}, which may mean ${hinted.name}s or may be an abbreviation; state the unit under Names and units.`
            : `Not stated. The column name suggests ${hinted.symbol} (${hinted.name}s); state it under Names and units if that is right.`
          : 'Not stated, so values are shown without a unit. State it under Names and units.',
    });
  }
  return out;
}
