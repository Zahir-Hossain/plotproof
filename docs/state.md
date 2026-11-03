# Current state and handoff

Last updated 3 November 2026, end of the second working session.

## Where we are

Milestones M0 (foundations) and M1 (vertical slice) are done, and M2 (MLP checks) is done except intervals for medians. The full workflow works in a real browser: open an example or upload a CSV, see the chart as specified next to an alternative, read findings with their arithmetic, pick or edit an alternative, rename columns and set units, export PNG, SVG and a Markdown or JSON audit report, and apply a saved report to restore every decision.

The second session was an audit of the first version. It found and fixed four substantive errors (European decimal parsing, a crash on large series, false alarms in series outlier detection, missed gaps in short series) and two smaller ones; each has a regression test. See CHANGELOG.md.

## Verified (actually run)

| Suite | Result |
|---|---|
| `npm run typecheck` (app; core compiled with no DOM or Node types) | passed |
| `npm run lint` | passed, 0 problems |
| `npm test` (Vitest: stats and normal quantile against SciPy, CSV parsing including European notation, every check, false alarm and 150,000 point scale tests, metamorphic, golden samples, report, restore round trip) | 86 of 86 passed |
| `npm run test:e2e` locally (Playwright, Chromium: specimen, findings and alternatives, editing, rendered bar heights against reported ratios, names and units, report restore, keyboard reading, all four exports, valid and invalid upload, phone layout, axe scan) | 9 of 9 passed |
| GitHub Actions CI on commit d2c25d4 (ubuntu, Node 22) | type check, lint, build passed; 86 of 86 unit tests; 27 of 27 browser tests (the 9 above in Chromium, Firefox and WebKit), no retries |

Manual review: screenshots of the landing page, all three examples, dot charts with intervals and table views, the export menu, label editing, 1100 px, tablet and phone widths, and an exported comparison PNG were inspected. Problems found and fixed: value labels colliding with the top of the axis, truncated category labels, misaligned chart baselines when a header wraps (fixed with CSS subgrid), slate text at 4.46:1 on paper (darkened to 4.95:1), missing h1 in the workspace, emphasis and hover state leaking into exports.

## Not verified yet

- Safari on macOS and iOS. CI runs WebKit on Linux, which is close but not identical.
- Screen reader use by a person; axe is automated only.
- Real users. Nobody outside this session has used it.
- Downloads inside the claude.ai hosted preview (the save capability path is implemented but untested there).

## Known gaps and decisions still open

- **Dark theme** not built (design calls for a deliberately selected one, not an inversion).
- **Medians**: no interval for medians yet (listed under Not evaluated; a Note appears if intervals are requested).
- **Multi series charts** (colour by group) not supported; single series only.
- **Histograms and binning** check not built.
- **Time window sensitivity** (does the trend survive a different start date?) not built.
- **Units are free text**; there is no unit conversion or validation.
- **Name**: "PlotProof" is free of established products, but about ten small GitHub repos use it. Founder to confirm.
- **Repository**: github.com/Zahir-Hossain/plotproof, private for now. Demo hosting options while private: docs/deployment.md.

## Next milestones

1. **Human review**: the founder uses the hosted preview on his own data and records anything confusing or wrong in this file.
2. **M3 design polish**: dark theme, report print styles, Safari on a Mac.
3. **M4 validation**: three to five real users (a researcher, a journalist, a student) doing a think aloud session on their own data, ideally on a Cloudflare Pages preview (docs/deployment.md).
4. **M2 remainder**: distribution free intervals for medians.
5. **M5 release**: public repository, GitHub Pages demo, v0.1.0 tag and release notes.
6. **Later**: Vega-Lite spec import, `@plotproof/core` package and command line tool for CI, histogram binning, time window sensitivity, multi series.

## How to continue in a fresh session

Read `README.md`, then this file, then `docs/methodology.md`. Run `npm install && npm run check && npm run test:e2e` to confirm the state before changing anything.
