import { useId, useState } from 'react';
import type { ChartSpec, Dataset, Measurement, VariableMeta } from '../../core/types';
import type { Editing } from '../state';
import { canonicalUnit, compatibleUnits, conversionFactor, parseUnit } from '../../core/units';
import { formatRatio, formatValue } from '../../core/format';

const fmtFactor = (v: number) => formatRatio(v);

interface Props {
  spec: ChartSpec;
  dataset: Dataset;
  meta: Record<string, VariableMeta>;
  editing: Editing;
  /** Keys where the alternative differs from the specified chart. */
  differs: ReadonlySet<keyof ChartSpec>;
  onEditing: (e: Editing) => void;
  onChange: (patch: Partial<ChartSpec>) => void;
  onMeta: (column: string, patch: Partial<VariableMeta>) => void;
  /** Declare the unit of the numbers in the file (a label; no number changes). */
  onRelabelUnit: (column: string, unit: string) => void;
  /** Show values in another unit (every value and axis limit converted). */
  onDisplayUnit: (column: string, displayUnit: string) => void;
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  changed,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  changed?: boolean;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className={`control segmented${changed ? ' is-changed' : ''}`} disabled={disabled}>
      <legend>{label}</legend>
      <div className="segmented-track">
        {options.map((o) => (
          <label key={o.value} className={o.value === value ? 'is-on' : ''}>
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  changed,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  changed?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className={`control${changed ? ' is-changed' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} disabled={disabled}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Number field that commits on blur or Enter. Empty means automatic. */
function AxisInput({ label, value, onCommit, changed }: { label: string; value: number | null; onCommit: (v: number | null) => void; changed?: boolean }) {
  const id = useId();
  // The parent remounts this field (via key) when the committed value changes.
  const [text, setText] = useState(value === null ? '' : String(value));
  const [invalid, setInvalid] = useState(false);
  const commit = () => {
    const t = text.trim().replace(/,/g, '');
    if (t === '') {
      setInvalid(false);
      if (value !== null) onCommit(null);
      return;
    }
    const v = Number(t);
    if (!Number.isFinite(v)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (v !== value) onCommit(v);
  };
  return (
    <div className={`control axis-input${changed ? ' is-changed' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        placeholder="Auto"
        value={text}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-err` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setText(value === null ? '' : String(value));
            setInvalid(false);
          }
        }}
      />
      {invalid && (
        <span className="field-error" id={`${id}-err`}>
          Enter a number, or leave empty for automatic
        </span>
      )}
    </div>
  );
}

/** Text field that commits on blur or Enter. The parent remounts it (via key) when the value changes. */
function TextField({ label, value, onCommit, width, placeholder, maxLength }: { label: string; value: string; onCommit: (v: string) => void; width: number; placeholder?: string; maxLength: number }) {
  const id = useId();
  const [text, setText] = useState(value);
  const commit = () => {
    const t = text.trim();
    if (t !== value) onCommit(t);
  };
  return (
    <div className="control">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={text}
        maxLength={maxLength}
        placeholder={placeholder}
        style={{ width }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setText(value);
        }}
      />
    </div>
  );
}

const KIND_WORD = { bar: 'Bars', dot: 'Dots', line: 'Line' } as const;

export function DecisionBar({ spec, dataset, meta, editing, differs, onEditing, onChange, onMeta, onRelabelUnit, onDisplayUnit }: Props) {
  // A unit change waiting for the user to say whether it is a relabel or a conversion.
  const [pendingUnit, setPendingUnit] = useState<{ column: string; from: string; to: string } | null>(null);
  // On phones the controls fold behind a one line summary; on wider screens they are always shown.
  const [open, setOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const bodyId = useId();
  const numeric = dataset.columns.filter((c) => c.type === 'number');
  const ch = (k: keyof ChartSpec) => editing === 'alternative' && differs.has(k);
  const isLine = spec.kind === 'line';
  const yMeta = meta[spec.y];
  const xMeta = meta[spec.x];
  const displayOptions = yMeta ? compatibleUnits(yMeta.unit) : [];
  const displayUnit = yMeta?.displayUnit ?? (parseUnit(yMeta?.unit ?? '')?.symbol ?? '');
  const pendingFactor = pendingUnit ? conversionFactor(pendingUnit.from, pendingUnit.to) : null;
  // A real value from the file, to make the effect of a relabel concrete.
  const yColumn = dataset.columns.find((c) => c.name === spec.y);
  const exampleValue = yColumn?.values.find((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const summary = [
    editing === 'alternative' ? 'Editing the alternative' : 'Editing as specified',
    `${KIND_WORD[spec.kind]}, ${spec.aggregate} of ${yMeta?.label ?? spec.y} by ${xMeta?.label ?? spec.x}`,
    spec.yMin !== null ? `axis from ${spec.yMin}${yMeta?.displayUnit ?? yMeta?.unit ? ` ${yMeta?.displayUnit ?? yMeta?.unit}` : ''}` : null,
    spec.yScale === 'log' ? 'log scale' : null,
  ]
    .filter(Boolean)
    .join(', ');
  const colLabel = (name: string) => {
    const m = meta[name];
    return m && m.label.toLowerCase() !== name.toLowerCase() && m.label.toLowerCase().replace(/\s+/g, '_') !== name.toLowerCase()
      ? `${m.label} (${name})`
      : m?.label ?? name;
  };

  return (
    <section className={`decisions${editing === 'alternative' ? ' is-alt' : ''}${open ? ' is-open' : ''}`} aria-label="Chart decisions">
      <button type="button" className="decisions-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        <span className="decisions-toggle-label">Chart decisions</span>
        <span className="decisions-toggle-summary">{summary}</span>
      </button>
      <div className="decisions-body" id={bodyId}>
      <div className="decisions-target">
        <Segmented<Editing>
          label="Editing"
          value={editing}
          onChange={onEditing}
          options={[
            { value: 'specified', label: 'As specified' },
            { value: 'alternative', label: 'Alternative' },
          ]}
        />
      </div>
      <div className="decisions-group">
        <Segmented
          label="Chart"
          value={spec.kind}
          changed={ch('kind')}
          onChange={(kind) => onChange({ kind })}
          options={[
            { value: 'bar', label: 'Bars' },
            { value: 'dot', label: 'Dots' },
            { value: 'line', label: 'Line' },
          ]}
        />
        <Select
          label="X"
          value={spec.x}
          changed={ch('x')}
          onChange={(x) => onChange({ x })}
          options={dataset.columns.filter((c) => c.name !== spec.y).map((c) => ({ value: c.name, label: colLabel(c.name) }))}
        />
        <Select
          label="Y"
          value={spec.y}
          changed={ch('y')}
          onChange={(y) => onChange({ y, yMin: null, yMax: null })}
          options={numeric.filter((c) => c.name !== spec.x).map((c) => ({ value: c.name, label: colLabel(c.name) }))}
        />
        <Select<Measurement>
          label="Zero means"
          value={yMeta?.measurement ?? 'unknown'}
          onChange={(m) => onMeta(spec.y, { measurement: m })}
          options={[
            { value: 'ratio', label: 'None of it' },
            { value: 'interval', label: 'Nothing special' },
            { value: 'unknown', label: 'Not stated' },
          ]}
        />
        <Select
          label="Summary"
          value={spec.aggregate}
          changed={ch('aggregate')}
          onChange={(aggregate) => onChange({ aggregate })}
          options={[
            { value: 'mean', label: 'Mean' },
            { value: 'median', label: 'Median' },
            { value: 'sum', label: 'Sum' },
            { value: 'count', label: 'Count' },
          ]}
        />
      </div>
      <div className="decisions-group">
        <AxisInput key={`min-${editing}-${spec.yMin}`} label="Axis from" value={spec.yMin} changed={ch('yMin')} onCommit={(yMin) => onChange({ yMin })} />
        <AxisInput key={`max-${editing}-${spec.yMax}`} label="to" value={spec.yMax} changed={ch('yMax')} onCommit={(yMax) => onChange({ yMax })} />
        <Segmented
          label="Scale"
          value={spec.yScale}
          changed={ch('yScale')}
          onChange={(yScale) => onChange({ yScale })}
          options={[
            { value: 'linear', label: 'Linear' },
            { value: 'log', label: 'Log' },
          ]}
        />
        <Select
          label="Intervals"
          value={spec.interval}
          changed={ch('interval')}
          disabled={isLine || spec.aggregate !== 'mean'}
          onChange={(interval) => onChange({ interval })}
          options={[
            { value: 'none', label: 'None' },
            { value: 'ci95', label: '95% CI' },
            { value: 'sd', label: '±1 SD' },
            { value: 'se', label: '±1 SE' },
          ]}
        />
      </div>
      <div className="decisions-group">
        {isLine ? (
          <Segmented
            label="Missing periods"
            value={spec.gaps}
            changed={ch('gaps')}
            onChange={(gaps) => onChange({ gaps })}
            options={[
              { value: 'break', label: 'Break' },
              { value: 'connect', label: 'Connect' },
            ]}
          />
        ) : (
          <Select
            label="Order"
            value={spec.sort}
            changed={ch('sort')}
            onChange={(sort) => onChange({ sort })}
            options={[
              { value: 'data', label: 'Order in file' },
              { value: 'descending', label: 'High to low' },
              { value: 'ascending', label: 'Low to high' },
              { value: 'label', label: 'Name' },
            ]}
          />
        )}
        <Segmented
          label="Flagged values"
          value={spec.outliers}
          changed={ch('outliers')}
          onChange={(outliers) => onChange({ outliers })}
          options={[
            { value: 'include', label: 'Include' },
            { value: 'exclude', label: 'Exclude' },
          ]}
        />
        {!isLine && (
          <div className={`control checkbox${ch('showObservations') ? ' is-changed' : ''}`}>
            <span className="control-label" aria-hidden="true">
              Observations
            </span>
            <label>
              <input type="checkbox" aria-label="Show observations" checked={spec.showObservations} onChange={(e) => onChange({ showObservations: e.target.checked })} />
              <span>Show</span>
            </label>
          </div>
        )}
        <div className="control">
          <span className="control-label" aria-hidden="true">
            Names and units
          </span>
          <button type="button" className="button small" aria-expanded={labelsOpen} onClick={() => setLabelsOpen(!labelsOpen)}>
            {labelsOpen ? 'Done' : 'Edit'}
          </button>
        </div>
      </div>
      {labelsOpen && (
        <div className="decisions-group decisions-labels" role="group" aria-label="Names and units, used in charts, findings and reports">
          <TextField key={`yl-${spec.y}-${yMeta?.label}`} label={`Name for ${spec.y}`} value={yMeta?.label ?? spec.y} maxLength={120} width={170} onCommit={(v) => onMeta(spec.y, { label: v || spec.y })} />
          <TextField
            key={`yu-${spec.y}-${yMeta?.unit}-${pendingUnit ? 'p' : ''}`}
            label="Unit of the numbers in the file"
            value={yMeta?.unit ?? ''}
            placeholder="not stated"
            maxLength={40}
            width={110}
            onCommit={(v) => {
              const from = yMeta?.unit ?? '';
              if (canonicalUnit(v) === canonicalUnit(from)) return;
              // Stating a unit for the first time is a declaration. Changing a stated
              // unit is ambiguous (relabel or convert?), so ask instead of guessing.
              if (!from) onRelabelUnit(spec.y, v);
              else setPendingUnit({ column: spec.y, from, to: v });
            }}
          />
          {displayOptions.length > 0 && (
            <Select
              label="Show values in"
              value={displayUnit}
              onChange={(u) => onDisplayUnit(spec.y, u)}
              options={displayOptions.map((u) => ({ value: u.symbol, label: u.symbol === yMeta!.unit ? `${u.symbol} (as in the file)` : `${u.symbol} (convert)` }))}
            />
          )}
          <TextField key={`xl-${spec.x}-${xMeta?.label}`} label={`Name for ${spec.x}`} value={xMeta?.label ?? spec.x} maxLength={120} width={170} onCommit={(v) => onMeta(spec.x, { label: v || spec.x })} />
          <p className="decisions-hint">
            The unit of the numbers in the file is a label: changing it changes no number. To change the numbers, use Show values in, which
            converts every value and the axis limits.
          </p>
          {pendingUnit && (
            <div className="unit-confirm" role="alertdialog" aria-labelledby="unit-confirm-title" aria-describedby="unit-confirm-body">
              <p id="unit-confirm-title">
                <strong>
                  Change the label from {pendingUnit.from} to {pendingUnit.to}?
                </strong>
              </p>
              <p id="unit-confirm-body">
                No number will change
                {exampleValue !== undefined
                  ? `: the file's first value, ${formatValue(exampleValue)} ${pendingUnit.from}, would be read as ${formatValue(exampleValue)} ${pendingUnit.to}.`
                  : '.'}
                {pendingFactor !== null
                  ? ` If the file really is in ${pendingUnit.from}, that misstates every value ${pendingFactor >= 1 ? `${fmtFactor(pendingFactor)} times too small` : `${fmtFactor(1 / pendingFactor)} times too large`}.`
                  : ''}
              </p>
              <div className="unit-confirm-actions">
                {pendingFactor !== null && (
                  <button
                    type="button"
                    className="button primary small"
                    onClick={() => {
                      onDisplayUnit(pendingUnit.column, canonicalUnit(pendingUnit.to));
                      setPendingUnit(null);
                    }}
                  >
                    Convert the values to {canonicalUnit(pendingUnit.to)}
                  </button>
                )}
                <button
                  type="button"
                  className="button small"
                  onClick={() => {
                    onRelabelUnit(pendingUnit.column, pendingUnit.to);
                    setPendingUnit(null);
                  }}
                >
                  The file is in {pendingUnit.to}: change the label only
                </button>
                <button type="button" className="button small" onClick={() => setPendingUnit(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      </div>
    </section>
  );
}
