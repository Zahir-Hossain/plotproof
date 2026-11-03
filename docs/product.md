# Product

## The question

Does this chart communicate what the underlying data actually support?

## Who it is for, first

People who **have the data** and are about to publish or review a chart: a researcher preparing a figure, a journalist or fact checker working from a source file, an analyst before a presentation, an instructor teaching chart literacy.

Their immediate problem: a chart can look convincing while its drawing exaggerates a difference, hides values, implies observations that were never made, or ranks groups the data cannot separate. Spotting this by eye takes training and attention, and even then it is hard to say *how much* a choice matters.

## What PlotProof does

It takes a CSV file and the decisions that shape a chart (type, columns, summary, axis range, scale, gaps, outliers, intervals), draws the chart, and runs deterministic checks on exactly what was drawn. Each finding reports what was observed, why it may matter, the arithmetic behind it, and what it does not show. An alternative chart sits beside the original, and the differences between the two are listed. Everything can be exported as SVG, PNG and an audit report (Markdown and JSON) with a SHA-256 hash of the data file.

## First run

- First meaningful action: open the penguin example, or press "Start the axis at zero" on the landing page.
- First useful result: "The longest bar is drawn 7.85 times as long as the shortest. The values differ by a factor of 1.37."
- First memorable moment: the proportion gauge, where the drawn ratio and the data ratio converge as the axis moves to zero.
- Reason to return: checking one's own figures before submission or publication.
- Reason to recommend: findings that are specific, checkable and never accusatory.

## Landscape (survey of November 2026)

| Work | What it does | How PlotProof differs |
|---|---|---|
| VizLinter (Chen et al., IEEE TVCG 2022) | Lints Vega-Lite specifications against design rules and proposes fixes. Research prototype. | PlotProof's checks are about the statistics of the data behind the chart, not only the specification. |
| Draco (UW Interactive Data Lab) | Visualization design knowledge as constraints, for recommendation. | A library for recommending designs, not an audit interface. |
| VisuaLint (Hopkins, Correll and Satyanarayan, EuroVis 2020) | In situ annotations of chart construction errors. Found that people struggle to identify errors and prefer fuller explanations for unfamiliar flaws. | Supports PlotProof's explanation design. |
| Surfacing Visualization Mirages (McNutt, Kindlmann and Correll, CHI 2020) | Metamorphic testing: perturb data or specification and see whether a chart's message survives. | The closest scientific foundation. PlotProof turns a subset into an interactive tool (outlier influence on order, mean versus median). |
| Misviz (Tonglet et al., ACL 2026) | Detects misleading charts from images with machine learning. Annotator agreement on "misleader" labels was moderate (0.53). | Evidence that verdicts are subjective. PlotProof reports measurable properties instead, and works from data. |
| ChartChecker (Biselli et al., DIS 2025) | Extracts data from line and bar chart images and flags features. Participants wanted a direct comparison with a more neutral version. | Supports the side by side core. |
| Datawrapper, Flourish, spreadsheet charts | Build charts, often with good defaults. | No audit of a given chart against its data. |
| ydata-profiling, Great Expectations | Profile and validate tables. | Not tied to a particular chart's geometry. |

In this survey no maintained, free tool was found that ties data statistics to a specific chart's geometry, in the browser, with reproducible reports. That is a statement about the survey, not a claim that none exists.

## Name

No established product named PlotProof was found. About ten small GitHub repositories use the name, mostly for land plot verification, none with stars. The repository description should include "chart" for discoverability.

## Non goals for now

Reading charts from images; judging intent; replacing statistical analysis; large data (the limit is 200,000 rows).
