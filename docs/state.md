# Current state and handoff

Last updated 3 November 2026, end of the first working session.

## Where we are

Milestones M0 (foundations) and M1 (vertical slice) are done, and most of M2 (MLP checks) is in. The full workflow works in a real browser: open an example or upload a CSV, see the chart as specified next to an alternative, read findings with their arithmetic, pick or edit an alternative, and export PNG, SVG and a Markdown or JSON audit report.

## Verified (actually run)

| Suite | Result |
|---|---|
| `npm run typecheck` (app; core compiled with no DOM or Node types) | passed |
| `npm run lint` | passed, 0 problems |
| `npm test` (Vitest: stats against SciPy, CSV parsing, every check, metamorphic, golden samples, report) | 73 of 73 passed |
| `npm run test:e2e` (Playwright, Chromium: specimen, findings and alternatives, editing, keyboard reading, all four exports, valid and invalid upload, mobile overflow, axe scan on landing and workspace) | 6 of 6 passed |

Manual review: screenshots of the landing page, all three examples, a tablet width and a phone width, and an exported comparison PNG were inspected. Problems found and fixed: value labels colliding with the top of the axis, truncated category labels, misaligned chart baselines when a header wraps (fixed with CSS subgrid), slate text at 4.46:1 on paper (darkened to 4.95:1), missing h1 in the workspace, emphasis and hover state leaking into exports.

## Not verified yet

- Safari and Firefox (only Chromium has been run).
- Screen reader use by a person; axe is automated only.
- Real users. Nobody outside this session has used it.
- Downloads inside the claude.ai hosted preview (the save capability path is implemented but untested there).
- CI workflows have not run yet. The repository is private at github.com/Zahir-Hossain/plotproof; check the Actions tab after the next push.

## Known gaps and decisions still open

- **Dark theme** not built (design calls for a deliberately selected one, not an inversion).
- **Decision bar on phones** takes a full screen; should collapse into a disclosure.
- **Medians**: no interval for medians yet (listed under Not evaluated).
- **Multi series charts** (colour by group) not supported; single series only.
- **Histograms and binning** check not built.
- **Time window sensitivity** (does the trend survive a different start date?) not built.
- **Variable labels and units** for uploaded files default to the column name with no unit; there is no UI to edit them yet.
- **Restore from report**: a JSON report cannot yet be loaded back to reproduce the state.
- **Name**: "PlotProof" is free of established products, but about ten small GitHub repos use it. Founder to confirm.
- **Repository**: github.com/Zahir-Hossain/plotproof, private for now. Making it public (and turning on GitHub Pages) is the founder's call at release.

## Next milestones

1. **M2 finish**: unit and label editing for uploads, median intervals (order statistic method), restore state from a JSON report.
2. **M3 design polish**: dark theme, collapsible decision bar on phones, report print styles, Firefox and Safari pass.
3. **M4 validation**: three to five real users (a researcher, a journalist, a student) doing a think aloud session on their own data; record findings in this file.
4. **M5 release**: public repository, GitHub Pages demo (workflow ready in `.github/workflows/pages.yml`), v0.1.0 tag and release notes.
5. **Later**: Vega-Lite spec import, `@plotproof/core` package and command line tool for CI, histogram binning, time window sensitivity, multi series.

## How to continue in a fresh session

Read `README.md`, then this file, then `docs/methodology.md`. Run `npm install && npm run check && npm run test:e2e` to confirm the state before changing anything.
