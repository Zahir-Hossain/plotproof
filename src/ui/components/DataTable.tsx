import { formatValue } from '../../core/format';
import type { ChartModel } from '../../core/types';

const VIS: Record<string, string> = {
  visible: 'Yes',
  'clipped-high': 'Cut off at top',
  'clipped-low': 'Cut off at bottom',
  'outside-high': 'No, above axis',
  'outside-low': 'No, below axis',
  'nonpositive-log': 'No, not positive',
};

/** The table twin of a chart: every drawn value, readable without hovering. */
export function DataTable({ model, caption, xLabel }: { model: ChartModel; caption: string; xLabel: string }) {
  const showCi = model.marks.some((m) => m.interval);
  const showN = model.spec.aggregate !== 'count';
  const rows = model.marks.slice(0, 500);
  return (
    <div className="data-table-wrap">
      <table className="data-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{xLabel}</th>
            <th scope="col" className="num">
              {model.spec.aggregate === 'count' ? 'Count' : model.spec.aggregate === 'sum' ? 'Sum' : model.spec.aggregate === 'median' ? 'Median' : 'Mean'}
            </th>
            {showN && (
              <th scope="col" className="num">
                n
              </th>
            )}
            {showCi && <th scope="col">Interval</th>}
            <th scope="col">Drawn</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.key}>
              <th scope="row">{m.label}</th>
              <td className="num">{formatValue(m.value)}</td>
              {showN && <td className="num">{m.stats.n}</td>}
              {showCi && <td>{m.interval ? `${formatValue(m.interval[0])} to ${formatValue(m.interval[1])}` : ''}</td>}
              <td>{VIS[m.visibility]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {model.marks.length > rows.length && <p className="table-more">Showing the first {rows.length} of {model.marks.length} rows. The audit report lists all of them.</p>}
    </div>
  );
}
