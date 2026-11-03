import { DECISION_LABEL, describeDecision, diffSpecs } from '../../core/spec';
import type { Analysis, ChartSpec, DataIssue, VariableMeta } from '../../core/types';
import { conversionFactor, describeFactor } from '../../core/units';

interface Props {
  spec: ChartSpec;
  alt: ChartSpec;
  analysis: Analysis;
  altAnalysis: Analysis | null;
  xLabel: string;
  yLabel: string;
  yMeta: VariableMeta | undefined;
  issues: DataIssue[];
}

function unitsText(m: VariableMeta | undefined): string {
  if (!m || !m.unit) return 'Not stated. Values are shown without a unit.';
  const source = m.unitSource === 'documented' ? "from the dataset's documentation" : 'stated by you';
  const factor = m.displayUnit ? conversionFactor(m.unit, m.displayUnit) : null;
  if (factor !== null && factor !== 1) return `Numbers in the file are in ${m.unit} (${source}); shown in ${m.displayUnit}, every value ${describeFactor(factor)}.`;
  return `Numbers in the file are in ${m.unit} (${source}); shown as they are.`;
}

function rowsText(a: Analysis, xLabel: string): string {
  const r = a.model.rows;
  const parts: string[] = [];
  if (r.missingY) parts.push(`${r.missingY} with no value`);
  if (r.unparseableY) parts.push(`${r.unparseableY} not numeric`);
  if (r.missingX) parts.push(`${r.missingX} with no ${xLabel}`);
  if (r.excludedOutliers) parts.push(`${r.excludedOutliers} excluded as flagged`);
  return `${r.used.toLocaleString('en-US')} of ${r.total.toLocaleString('en-US')} rows${parts.length ? ` (left out: ${parts.join(', ')})` : ''}`;
}

/** Exactly what differs between the two charts, plus how the rows were used. */
export function Ledger({ spec, alt, analysis, altAnalysis, xLabel, yMeta, issues }: Props) {
  const keys = diffSpecs(spec, alt);
  return (
    <section className="ledger" aria-labelledby="ledger-heading">
      <h2 id="ledger-heading">What differs</h2>
      {keys.length === 0 ? (
        <p className="ledger-empty">The two charts are identical. Choose an alternative from a finding, or switch Editing to Alternative and change a decision.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Decision</th>
              <th scope="col">As specified</th>
              <th scope="col">Alternative</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k}>
                <th scope="row">{DECISION_LABEL[k]}</th>
                <td>{describeDecision(spec, k)}</td>
                <td>{describeDecision(alt, k)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="ledger-rows">
        <div>
          <dt>Unit</dt>
          <dd>{unitsText(yMeta)}</dd>
        </div>
        <div>
          <dt>Rows used, as specified</dt>
          <dd>{rowsText(analysis, xLabel)}</dd>
        </div>
        {altAnalysis && (
          <div>
            <dt>Rows used, alternative</dt>
            <dd>{rowsText(altAnalysis, xLabel)}</dd>
          </div>
        )}
      </dl>
      {(issues.length > 0 || analysis.model.specIssues.length > 0) && (
        <div className="file-notes">
          <h3>Notes on the file</h3>
          <ul>
            {[...analysis.model.specIssues.map((m) => ({ level: 'warning', message: m })), ...issues].map((i, n) => (
              <li key={n} className={`level-${i.level}`}>
                {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
