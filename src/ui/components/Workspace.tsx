import { useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import { analyze } from '../../core/analyze';
import { SpecError } from '../../core/model';
import { buildReport, reportToMarkdown } from '../../core/report';
import { restoreFromReport } from '../../core/restore';
import { diffSpecs } from '../../core/spec';
import type { Analysis, ChartSpec, FindingKind, VariableMeta } from '../../core/types';
import type { Action, AppState } from '../state';
import { useElementWidth } from '../lib/hooks';
import { comparisonDocument, download, slug, svgDocument, svgToPng } from '../lib/exporters';
import { Chart, type ChartMeta } from './Chart';
import { DataTable } from './DataTable';
import { DecisionBar } from './DecisionBar';
import { ExportMenu, type ExportItem } from './ExportMenu';
import { FindingsPanel } from './FindingsPanel';
import { KindIcon, Logo } from './Icons';
import { Ledger } from './Ledger';
import { ThemeSelect } from './ThemeSelect';
import type { ThemePreference } from '../lib/appearance';

type Result = { analysis: Analysis; error: null } | { analysis: null; error: string };

function safeAnalyze(spec: ChartSpec, data: NonNullable<AppState['data']>): Result {
  try {
    const y: VariableMeta = data.meta[spec.y] ?? { label: spec.y, unit: '', measurement: 'unknown' };
    const xLabel = data.meta[spec.x]?.label ?? spec.x;
    return { analysis: analyze(data.dataset, spec, { y, xLabel }), error: null };
  } catch (e) {
    if (e instanceof SpecError) return { analysis: null, error: e.message };
    throw e;
  }
}

function Counts({ analysis }: { analysis: Analysis }) {
  const kinds: FindingKind[] = ['discrepancy', 'consider', 'note'];
  const counts = kinds.map((k) => [k, analysis.findings.filter((f) => f.kind === k).length] as const).filter(([, n]) => n > 0);
  if (counts.length === 0) {
    return (
      <span className="counts">
        <span className="count">
          <KindIcon kind="pass" size={14} />
          No issues found
        </span>
      </span>
    );
  }
  return (
    <span className="counts">
      {counts.map(([k, n]) => (
        <span key={k} className="count">
          <KindIcon kind={k} size={14} />
          {n} {k === 'discrepancy' ? (n === 1 ? 'discrepancy' : 'discrepancies') : k === 'consider' ? 'to consider' : n === 1 ? 'note' : 'notes'}
        </span>
      ))}
    </span>
  );
}

export function Workspace({
  state,
  dispatch,
  theme,
  printing,
}: {
  state: AppState;
  dispatch: Dispatch<Action>;
  theme: { preference: ThemePreference; onChange: (p: ThemePreference) => void };
  printing: boolean;
}) {
  const data = state.data!;
  const spec = state.spec!;
  const alt: ChartSpec = useMemo(() => ({ ...spec, ...state.altPatch }), [spec, state.altPatch]);
  const main = useMemo(() => safeAnalyze(spec, data), [spec, data]);
  const second = useMemo(() => safeAnalyze(alt, data), [alt, data]);
  const [gridRef, gridWidth] = useElementWidth<HTMLDivElement>(900);
  const specSvg = useRef<SVGSVGElement>(null);
  const altSvg = useRef<SVGSVGElement>(null);
  const [tables, setTables] = useState(false);
  const reportInput = useRef<HTMLInputElement>(null);

  const applyReport = async (file: File) => {
    if (file.size > 5_000_000) {
      dispatch({ type: 'notices', notices: [{ level: 'error', code: 'report', message: 'That file is too large to be a PlotProof report.' }] });
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      dispatch({ type: 'notices', notices: [{ level: 'error', code: 'report', message: `"${file.name}" is not valid JSON.` }] });
      return;
    }
    const result = restoreFromReport(json, data.dataset, data.sha256, data.meta);
    if (!result.ok) {
      dispatch({ type: 'notices', notices: [{ level: 'error', code: 'report', message: result.error }] });
      return;
    }
    const r = result.state;
    dispatch({
      type: 'restore',
      spec: r.spec,
      alternative: r.alternative,
      alternativeLabel: r.alternativeLabel,
      y: r.y,
      altY: r.altY,
      xLabel: r.xLabel,
      notices: [
        {
          level: 'info',
          code: 'report',
          message: `Applied the decisions from "${file.name}"${r.reportVersion ? `, written by PlotProof ${r.reportVersion}` : ''}.`,
        },
        ...r.warnings.map((w) => ({ level: w.includes('different file') ? ('warning' as const) : ('info' as const), code: 'report', message: w })),
      ],
    });
  };

  // While the user has not picked an alternative, follow the most important finding.
  useEffect(() => {
    if (state.altMode !== 'auto' || !main.analysis) return;
    const top = main.analysis.findings.find((f) => f.kind !== 'pass' && f.alternatives.length > 0);
    if (top) dispatch({ type: 'auto-alternative', patch: top.alternatives[0]!.patch, label: top.alternatives[0]!.label });
    else dispatch({ type: 'auto-alternative', patch: {}, label: 'Same as specified' });
  }, [main.analysis, state.altMode, dispatch]);

  const differs = useMemo(() => new Set(diffSpecs(spec, alt)), [spec, alt]);
  const focused = main.analysis?.findings.find((f) => f.id === state.focus);
  const highlight = focused && focused.marks.length ? new Set(focused.marks) : null;
  // Side by side is the point of the tool, so keep two columns down to about 300 px per chart.
  const twoUp = gridWidth >= 620;
  const chartW = Math.floor(twoUp ? (gridWidth - 20) / 2 : gridWidth);
  const chartH = twoUp ? 360 : 300;
  const metaFor = (s: ChartSpec): ChartMeta => ({
    yLabel: data.meta[s.y]?.label ?? s.y,
    yUnit: data.meta[s.y]?.displayUnit ?? data.meta[s.y]?.unit ?? '',
    xLabel: data.meta[s.x]?.label ?? s.x,
  });
  const yLabel = metaFor(spec).yLabel;
  const xLabel = metaFor(spec).xLabel;
  const altLabel = state.altLabel || 'Same as specified';
  const caption = `${data.fileName}. ${data.provenance === 'synthetic' ? 'Synthetic data. ' : ''}Checked with PlotProof ${__PLOTPROOF_VERSION__}.`;

  const report = () => {
    if (!main.analysis || !second.analysis) throw new Error('Fix the chart decisions first.');
    return buildReport({
      toolVersion: __PLOTPROOF_VERSION__,
      generatedAt: new Date().toISOString(),
      dataset: {
        name: data.fileName,
        source: data.source,
        ...(data.license ? { license: data.license } : {}),
        ...(data.citation ? { citation: data.citation } : {}),
        sha256: data.sha256,
        rows: data.dataset.rowCount,
        columns: data.dataset.columns.map((c) => ({ name: c.name, type: c.type, missing: c.missing, unparseable: c.unparseable })),
        issues: data.dataset.issues,
      },
      y: data.meta[spec.y] ?? { label: spec.y, unit: '', measurement: 'unknown' },
      xLabel,
      specified: { spec, analysis: main.analysis },
      alternative: {
        spec: alt,
        analysis: second.analysis,
        label: altLabel,
        // The alternative may plot another column, in which case its values are
        // in that column's unit and the report has to say so.
        y: data.meta[alt.y] ?? { label: alt.y, unit: '', measurement: 'unknown' },
        xLabel: data.meta[alt.x]?.label ?? alt.x,
      },
    });
  };
  const base = slug(data.fileName);
  const exportItems: ExportItem[] = [
    {
      id: 'png-comparison',
      label: 'Comparison (PNG)',
      detail: 'Both charts side by side, 2× resolution',
      run: async () => {
        if (!specSvg.current || !altSvg.current) throw new Error('Charts are not ready.');
        const doc = await comparisonDocument(
          [
            { svg: specSvg.current, title: 'As specified', subtitle: `${yLabel} by ${xLabel}` },
            { svg: altSvg.current, title: 'Alternative', subtitle: altLabel },
          ],
          caption,
        );
        await download(await svgToPng(doc, 2), `${base}-comparison.png`);
      },
    },
    {
      id: 'svg-comparison',
      label: 'Comparison (SVG)',
      detail: 'Both charts, editable vector file',
      run: async () => {
        if (!specSvg.current || !altSvg.current) throw new Error('Charts are not ready.');
        const doc = await comparisonDocument(
          [
            { svg: specSvg.current, title: 'As specified', subtitle: `${yLabel} by ${xLabel}` },
            { svg: altSvg.current, title: 'Alternative', subtitle: altLabel },
          ],
          caption,
        );
        await download(doc, `${base}-comparison.svg`, 'image/svg+xml');
      },
    },
    {
      id: 'svg-specified',
      label: 'As specified (SVG)',
      detail: 'The chart under review',
      run: async () => {
        if (!specSvg.current) throw new Error('Chart is not ready.');
        await download(await svgDocument(specSvg.current, caption), `${base}-as-specified.svg`, 'image/svg+xml');
      },
    },
    {
      id: 'svg-alternative',
      label: 'Alternative (SVG)',
      detail: altLabel,
      run: async () => {
        if (!altSvg.current) throw new Error('Chart is not ready.');
        await download(await svgDocument(altSvg.current, caption), `${base}-alternative.svg`, 'image/svg+xml');
      },
    },
    {
      id: 'report-md',
      label: 'Audit report (Markdown)',
      detail: 'Findings, decisions and methods, for people',
      run: () => download(reportToMarkdown(report()), `${base}-audit.md`, 'text/markdown'),
    },
    {
      id: 'report-json',
      label: 'Audit report (JSON)',
      detail: 'The same, structured for tools',
      run: () => download(JSON.stringify(report(), null, 2), `${base}-audit.json`, 'application/json'),
    },
  ];

  const tag = data.provenance === 'real' ? 'Real data' : data.provenance === 'synthetic' ? 'Synthetic data' : 'Your file';

  return (
    <div className="workspace">
      <header className="topbar">
        <button type="button" className="wordmark" onClick={() => dispatch({ type: 'home' })} aria-label="PlotProof home">
          <Logo />
          <span>PlotProof</span>
        </button>
        <div className="dataset-id">
          <h1 className="dataset-name">
            <span className="visually-hidden">Checking </span>
            {data.fileName}
          </h1>
          <span className={`tag tag-${data.provenance}`}>{tag}</span>
          <span className="dataset-meta">
            {data.dataset.rowCount.toLocaleString('en-US')} rows, {data.dataset.columns.length} columns
            {data.license ? `, ${data.license}` : ''}
          </span>
        </div>
        <div className="topbar-actions">
          <button type="button" className="button" onClick={() => dispatch({ type: 'home' })}>
            Change data
          </button>
          <button type="button" className="button" onClick={() => reportInput.current?.click()}>
            Apply a saved report
          </button>
          <input
            ref={reportInput}
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            tabIndex={-1}
            aria-label="Choose a PlotProof audit report (JSON)"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void applyReport(f);
              e.target.value = '';
            }}
          />
          <ExportMenu items={exportItems} />
        </div>
      </header>

      <DecisionBar
        spec={state.editing === 'alternative' ? alt : spec}
        dataset={data.dataset}
        meta={data.meta}
        editing={state.editing}
        differs={differs}
        onEditing={(editing) => dispatch({ type: 'editing', editing })}
        onChange={(patch) => dispatch({ type: 'edit', patch })}
        onMeta={(column, patch) => dispatch({ type: 'meta', column, patch })}
        onRelabelUnit={(column, unit) => dispatch({ type: 'unit-relabel', column, unit })}
        onDisplayUnit={(column, displayUnit) => dispatch({ type: 'unit-display', column, displayUnit })}
      />

      {state.notices.length > 0 && (
        <div className="notices" role="status">
          <ul>
            {state.notices.map((n, i) => (
              <li key={i} className={`level-${n.level}`}>
                {n.message}
              </li>
            ))}
          </ul>
          <button type="button" className="link-button" onClick={() => dispatch({ type: 'notices', notices: [] })}>
            Dismiss
          </button>
        </div>
      )}

      <main className="workbench">
        <div className="charts-column">
          <div className="charts" ref={gridRef} data-two-up={twoUp}>
            <section className={`chart-panel${state.editing === 'specified' ? ' is-editing' : ''}`} aria-labelledby="spec-title">
              <header className="chart-head">
                <div>
                  <h2 id="spec-title">As specified</h2>
                  <p>
                    {yLabel} by {xLabel}
                  </p>
                </div>
                {main.analysis && <Counts analysis={main.analysis} />}
              </header>
              {!main.analysis ? (
                <p className="chart-error">{main.error}</p>
              ) : (
                <Chart
                  model={main.analysis.model}
                  meta={metaFor(spec)}
                  width={chartW}
                  height={chartH}
                  highlight={highlight}
                  annotations={state.annotations}
                  label="Chart as specified"
                  idPrefix="spec"
                  svgRef={specSvg}
                />
              )}
              {tables && main.analysis && <DataTable model={main.analysis.model} caption="Values in the chart as specified" xLabel={xLabel} />}
            </section>
            <section className={`chart-panel is-alternative${state.editing === 'alternative' ? ' is-editing' : ''}`} aria-labelledby="alt-title">
              <header className="chart-head">
                <div>
                  <h2 id="alt-title">Alternative</h2>
                  <p>{altLabel}</p>
                </div>
                {second.analysis && <Counts analysis={second.analysis} />}
              </header>
              {!second.analysis ? (
                <p className="chart-error">{second.error}</p>
              ) : (
                <Chart
                  model={second.analysis.model}
                  meta={metaFor(alt)}
                  width={chartW}
                  height={chartH}
                  highlight={highlight}
                  annotations={state.annotations}
                  label="Alternative chart"
                  idPrefix="alt"
                  svgRef={altSvg}
                />
              )}
              {tables && second.analysis && <DataTable model={second.analysis.model} caption="Values in the alternative chart" xLabel={metaFor(alt).xLabel} />}
            </section>
          </div>
          <div className="chart-options">
            <label className="toggle">
              <input type="checkbox" checked={state.annotations} onChange={(e) => dispatch({ type: 'annotations', on: e.target.checked })} />
              <span>Show PlotProof annotations</span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={tables} onChange={(e) => setTables(e.target.checked)} />
              <span>Show values as tables</span>
            </label>
            {state.focus && (
              <button type="button" className="link-button" onClick={() => dispatch({ type: 'focus', id: null })}>
                Clear highlight
              </button>
            )}
            <ThemeSelect value={theme.preference} onChange={theme.onChange} />
          </div>
        </div>
        {main.analysis && (
          <FindingsPanel
            key={data.sha256}
            analysis={main.analysis}
            printing={printing}
            focus={state.focus}
            activeAlternative={state.altMode === 'chosen' ? state.altLabel : ''}
            onFocus={(id) => dispatch({ type: 'focus', id })}
            onAlternative={(a, id) => dispatch({ type: 'choose-alternative', patch: a.patch, label: a.label, focus: id })}
          />
        )}
        <div className="ledger-column">
            {main.analysis && (
              <Ledger
                spec={spec}
                alt={alt}
                analysis={main.analysis}
                altAnalysis={second.analysis}
                xLabel={xLabel}
                yLabel={yLabel}
                yMeta={data.meta[spec.y]}
                issues={data.dataset.issues}
              />
            )}
        </div>
      </main>
    </div>
  );
}
