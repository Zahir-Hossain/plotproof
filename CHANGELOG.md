# Changelog

## 0.1.0-dev (unreleased)

First working version.

- Analysis core with no DOM dependency: CSV parsing and validation, chart model, eleven checks, audit report.
- Checks: bar length proportionality (lie factor), hidden and clipped values, log axis bars, measurement scale, vertical zoom, dynamic range, missing values, unparseable entries, missing periods in series, unusual values and their influence on order, mean versus median order, uncertainty and ranking of neighbouring groups.
- Statistics implemented in TypeScript and checked against SciPy and NumPy reference values.
- Interface: landing page with a live example and proportion gauge, workspace with decision bar, side by side charts, findings panel, decision ledger, table views, keyboard reading of charts.
- Exports: comparison PNG and SVG, single chart SVG with embedded font, audit report in Markdown and JSON with the data file's SHA-256.
- Examples: Palmer penguins (real, CC0) and two seeded synthetic datasets.
- Tests: unit, property, golden and metamorphic tests (Vitest); browser workflows with an axe accessibility scan (Playwright).
