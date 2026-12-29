import { useEffect, useMemo, useRef, useState } from 'react';
import { analyze } from '../../core/analyze';
import { parseCsv } from '../../core/csv';
import { formatRatio } from '../../core/format';
import type { DataIssue } from '../../core/types';
import { SAMPLES } from '../../app/samples';
import { useElementWidth, usePrefersReducedMotion } from '../lib/hooks';
import { Chart } from './Chart';
import { KindIcon, Logo } from './Icons';
import { ProportionGauge } from './ProportionGauge';
import { ThemeSelect } from './ThemeSelect';
import type { ThemePreference } from '../lib/appearance';

interface Props {
  theme: { preference: ThemePreference; onChange: (p: ThemePreference) => void };
  onSample: (id: string) => void;
  onFile: (file: File) => void;
  issues: DataIssue[];
  busy: boolean;
}

const penguins = SAMPLES.find((s) => s.id === 'penguins')!;

function Specimen() {
  const [zero, setZero] = useState(false);
  // The specimen demonstrates itself: the same three numbers, on the cut axis
  // and on the honest one, back and forth. It stops for good the moment the
  // reader touches the button, waits while they are pointing at it or have
  // focus in it, and never starts under prefers-reduced-motion.
  const reduced = usePrefersReducedMotion();
  const [demo, setDemo] = useState(true);
  const [held, setHeld] = useState(false);
  const running = demo && !held && !reduced;
  useEffect(() => {
    if (!running) return;
    const t = window.setTimeout(() => setZero((z) => !z), zero ? 3600 : 4400);
    return () => window.clearTimeout(t);
  }, [running, zero]);
  const [ref, width] = useElementWidth<HTMLDivElement>(480);
  const dataset = useMemo(() => parseCsv(penguins.csv, penguins.file).dataset!, []);
  const meta = penguins.columns.body_mass_g!;
  const truncated = useMemo(() => analyze(dataset, penguins.spec, { y: meta, xLabel: 'Species' }), [dataset, meta]);
  const fromZero = useMemo(() => analyze(dataset, { ...penguins.spec, yMin: null }, { y: meta, xLabel: 'Species' }), [dataset, meta]);
  const lf = truncated.findings.find((f) => f.id === 'bar-proportion')!;
  const dataRatio = lf.values.dataRatio as number;
  const drawnRatio = zero ? dataRatio : (lf.values.drawnRatio as number);
  const current = zero ? fromZero : truncated;
  const chartW = Math.min(width, 520);

  return (
    <figure
      className="specimen"
      ref={ref}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div className="specimen-head">
        <span className="finding-kind">
          <KindIcon kind={zero ? 'pass' : 'discrepancy'} />
          <span>{zero ? 'Consistent' : 'Discrepancy'}</span>
        </span>
        <span className="specimen-title">
          {zero
            ? 'Bars start at zero, so their lengths are proportional to the values.'
            : `Gentoo's bar is drawn ${formatRatio(lf.values.drawnRatio as number)} times as long as Adelie's. Its value is ${formatRatio(dataRatio)} times as large.`}
        </span>
      </div>
      <Chart
        model={current.model}
        meta={{ yLabel: 'Body mass', yUnit: 'g', xLabel: 'Species' }}
        width={chartW}
        height={300}
        highlight={null}
        annotations
        label="Example chart"
        idPrefix="specimen"
      />
      <ProportionGauge drawnRatio={drawnRatio} dataRatio={dataRatio} shortLabel="Adelie" longLabel="Gentoo" width={Math.min(chartW, 400)} />
      <div className="specimen-actions">
        <button type="button" className="button" aria-pressed={zero} onClick={() => {
            setDemo(false);
            setZero(!zero);
          }}>
          {zero ? 'Restore the 3,500 g axis' : 'Start the axis at zero'}
        </button>
      </div>
      <figcaption>
        Mean body mass of three penguin species (Palmer Station LTER, CC0). The 3,500 g axis is our own example, not taken from a
        publication.
      </figcaption>
    </figure>
  );
}

export function Landing({ onSample, onFile, issues, busy, theme }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const errors = issues.filter((i) => i.level === 'error');

  return (
    <div className="landing">
      <header className="topbar landing-bar">
        <span className="wordmark">
          <Logo />
          <span>PlotProof</span>
        </span>
        <nav aria-label="Page">
          <a href="#how">How it works</a>
          <a href="#limits">Limits</a>
        </nav>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-text">
            <h1 id="hero-title">See what your data is really saying.</h1>
            <p className="lede">
              PlotProof checks a chart against the data behind it: whether bar lengths match the values, what the axis hides, where
              data are missing, which values sway a summary, and whether a ranking is within the noise. Every finding shows its
              arithmetic and a chart to compare.
            </p>
            <p className="privacy">Your file is read in this browser. Nothing is uploaded.</p>
            <div className="hero-actions">
              <button type="button" className="button primary large" onClick={() => onSample('penguins')} disabled={busy}>
                Open the penguin example
              </button>
              <button type="button" className="button large" onClick={() => input.current?.click()} disabled={busy}>
                Upload a CSV
              </button>
            </div>
          </div>
          <Specimen />
        </section>

        <section className="examples" aria-labelledby="examples-title">
          <h2 id="examples-title">Start with an example</h2>
          <ul className="example-list">
            {SAMPLES.map((s) => (
              <li key={s.id}>
                <button type="button" className="example" onClick={() => onSample(s.id)} disabled={busy}>
                  <span className="example-title">
                    {s.title}
                    <span className={`tag tag-${s.provenance}`}>{s.provenance === 'real' ? 'Real data' : 'Synthetic'}</span>
                  </span>
                  <span className="example-desc">{s.description}</span>
                  <span className="example-open">Open</span>
                </button>
              </li>
            ))}
          </ul>

          <div
            className={`dropzone${drag ? ' is-drag' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files[0];
              if (f) onFile(f);
            }}
          >
            <p>
              <strong>Or use your own data.</strong> Drop a CSV file here, or{' '}
              <button type="button" className="link-button" onClick={() => input.current?.click()}>
                choose a file
              </button>
              . The first row should hold column names. Up to 25 MB.
            </p>
            <input
              ref={input}
              type="file"
              accept=".csv,.tsv,.txt,text/csv"
              className="visually-hidden"
              tabIndex={-1}
              aria-label="Choose a CSV file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f);
                e.target.value = '';
              }}
            />
            {busy && <p role="status">Reading the file…</p>}
            {errors.length > 0 && (
              <div className="load-errors" role="alert">
                {errors.map((e, i) => (
                  <p key={i}>{e.message}</p>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="how" id="how" aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <ol>
            <li>
              <h3>Describe the chart</h3>
              <p>Pick the columns, the summary, the axis range and the other decisions that shaped the chart you want to check.</p>
            </li>
            <li>
              <h3>Read the findings</h3>
              <p>
                Each one says what was observed, why it may matter, exactly how it was computed, and what it does not show. Findings
                are labelled Discrepancy, Consider or Note, never "misleading".
              </p>
            </li>
            <li>
              <h3>Compare and export</h3>
              <p>An alternative chart sits beside the original. Export both as SVG or PNG, with an audit report that records every decision.</p>
            </li>
          </ol>
        </section>

        <section className="limits" id="limits" aria-labelledby="limits-title">
          <h2 id="limits-title">What PlotProof does not do</h2>
          <ul>
            <li>It does not read charts from images. It works from the data.</li>
            <li>It does not judge intent, and a finding is not a verdict that a chart is wrong.</li>
            <li>It cannot check where the data came from, or what was left out before the file was made.</li>
            <li>Its statistics assume independent observations; the audit says so wherever that matters.</li>
          </ul>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <p>PlotProof is open source under the MIT license. It was built with AI assistance; its statistics are tested against SciPy.</p>
          <ThemeSelect value={theme.preference} onChange={theme.onChange} />
        </div>
      </footer>
    </div>
  );
}
