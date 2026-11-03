import { useState } from 'react';
import type { Alternative, Analysis, Finding, FindingKind } from '../../core/types';
import { KIND_WORD, KindIcon } from './Icons';
import { ProportionGauge } from './ProportionGauge';

interface Props {
  analysis: Analysis;
  /** While printing, every finding and list is shown expanded. */
  printing: boolean;
  focus: string | null;
  activeAlternative: string;
  onFocus: (id: string | null) => void;
  onAlternative: (alt: Alternative, findingId: string) => void;
}

const GROUPS: { kind: FindingKind; heading: string }[] = [
  { kind: 'discrepancy', heading: 'Discrepancies' },
  { kind: 'consider', heading: 'Worth considering' },
  { kind: 'note', heading: 'Notes' },
];

function countLine(findings: Finding[]): string {
  const n = (k: FindingKind) => findings.filter((f) => f.kind === k).length;
  const parts: string[] = [];
  const d = n('discrepancy');
  const c = n('consider');
  const o = n('note');
  if (d) parts.push(`${d} ${d === 1 ? 'discrepancy' : 'discrepancies'}`);
  if (c) parts.push(`${c} to consider`);
  if (o) parts.push(`${o} ${o === 1 ? 'note' : 'notes'}`);
  if (!parts.length) return 'No discrepancies or points to consider.';
  return parts.join(', ') + '.';
}

function FindingItem({
  f,
  open,
  focused,
  activeAlternative,
  onToggle,
  onAlternative,
}: {
  f: Finding;
  open: boolean;
  focused: boolean;
  activeAlternative: string;
  onToggle: () => void;
  onAlternative: (a: Alternative) => void;
}) {
  const bodyId = `finding-${f.id}`;
  const showGauge =
    f.id === 'bar-proportion' && typeof f.values.drawnRatio === 'number' && typeof f.values.dataRatio === 'number';
  return (
    <li className={`finding kind-${f.kind}${focused ? ' is-focused' : ''}`}>
      <button type="button" className="finding-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="finding-kind">
          <KindIcon kind={f.kind} />
          <span>{KIND_WORD[f.kind]}</span>
        </span>
        <span className="finding-title">{f.title}</span>
      </button>
      {open && (
        <div className="finding-body" id={bodyId}>
          {f.observed && <p className="finding-observed">{f.observed}</p>}
          {showGauge && (
            <ProportionGauge
              drawnRatio={f.values.drawnRatio as number}
              dataRatio={f.values.dataRatio as number}
              shortLabel={String(f.values.shortestLabel)}
              longLabel={String(f.values.longestLabel)}
              width={320}
            />
          )}
          {f.why && (
            <>
              <h4>Why it may matter</h4>
              <p>{f.why}</p>
            </>
          )}
          {f.how.length > 0 && (
            <>
              <h4>How it was computed</h4>
              <pre className="how">{f.how.join('\n')}</pre>
            </>
          )}
          {f.limits && (
            <>
              <h4>What this does not show</h4>
              <p>{f.limits}</p>
            </>
          )}
          {f.alternatives.length > 0 && (
            <div className="finding-alts" role="group" aria-label="Compare with an alternative">
              {f.alternatives.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  className={`alt-button${activeAlternative === a.label ? ' is-active' : ''}`}
                  aria-pressed={activeAlternative === a.label}
                  onClick={() => onAlternative(a)}
                >
                  Compare: {a.label}
                </button>
              ))}
            </div>
          )}
          {f.references.length > 0 && (
            <p className="finding-refs">
              {f.references.map((r) => (
                <span key={r}>{r}</span>
              ))}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

export function FindingsPanel({ analysis, printing, focus, activeAlternative, onFocus, onAlternative }: Props) {
  const issues = analysis.findings.filter((f) => f.kind !== 'pass');
  const [open, setOpen] = useState<Set<string>>(() => new Set(issues[0] ? [issues[0].id] : []));
  const [showPass, setShowPass] = useState(false);
  const [showNe, setShowNe] = useState(false);
  const passes = analysis.findings.filter((f) => f.kind === 'pass');

  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) {
      next.delete(id);
      if (focus === id) onFocus(null);
    } else {
      next.add(id);
      onFocus(id);
    }
    setOpen(next);
  };

  return (
    <aside className="findings" aria-labelledby="findings-heading">
      <header className="findings-header">
        <h2 id="findings-heading">Findings</h2>
        <p>
          For the chart as specified. {countLine(analysis.findings)}
        </p>
      </header>
      {GROUPS.map(({ kind, heading }) => {
        const fs = analysis.findings.filter((f) => f.kind === kind);
        if (!fs.length) return null;
        return (
          <section key={kind} className="findings-group" aria-label={heading}>
            <h3>{heading}</h3>
            <ul>
              {fs.map((f) => (
                <FindingItem
                  key={f.id}
                  f={f}
                  open={printing || open.has(f.id)}
                  focused={focus === f.id}
                  activeAlternative={activeAlternative}
                  onToggle={() => toggle(f.id)}
                  onAlternative={(a) => onAlternative(a, f.id)}
                />
              ))}
            </ul>
          </section>
        );
      })}
      {issues.length === 0 && <p className="findings-empty">Every check that applies to this chart came back consistent. The list below shows what was checked.</p>}
      <section className="findings-group is-quiet">
        <button type="button" className="disclosure" aria-expanded={showPass} onClick={() => setShowPass(!showPass)}>
          <KindIcon kind="pass" size={14} />
          Checked and consistent ({passes.length})
        </button>
        {(printing || showPass) && (
          <ul className="quiet-list">
            {passes.map((p) => (
              <li key={p.id}>{p.title}</li>
            ))}
          </ul>
        )}
      </section>
      <section className="findings-group is-quiet">
        <button type="button" className="disclosure" aria-expanded={showNe} onClick={() => setShowNe(!showNe)}>
          <KindIcon kind="unevaluated" size={14} />
          Not evaluated ({analysis.notEvaluated.length})
        </button>
        {(printing || showNe) && (
          <ul className="quiet-list">
            {analysis.notEvaluated.map((n) => (
              <li key={n.id}>
                <strong>{n.title}.</strong> {n.reason}
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
