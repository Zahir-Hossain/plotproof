# Methodology

PlotProof checks a chart against the data behind it. It works from structured data (a CSV file) and a chart specification (the decisions that shape the chart). It does not read chart images.

Every finding reports four things: what was observed, why it may matter, exactly how it was computed (with the actual numbers), and what it does not show. Findings carry one of four labels:

| Label | Meaning |
|---|---|
| Discrepancy | A reproducible mismatch between the drawing and the values, such as bar lengths that are not proportional or values the axis does not show. |
| Consider | A risk that depends on context, such as a ranking the data cannot settle or a summary that depends on one observation. |
| Note | A property of the data or the chart worth knowing, such as rows left out or how much of the axis the data fill. |
| Consistent | A check that ran and found nothing. Listed so the scope of the audit is visible. |

A separate **Not evaluated** list states what PlotProof did not or could not check for this chart. PlotProof never labels a chart "misleading", "dishonest" or "wrong". Whether a choice is appropriate depends on context the software does not have.

## The chart model

All checks run on a chart model built from the data and the specification (`src/core/model.ts`). The model holds exactly what will be drawn: the summary value of each mark, its interval, the observations behind it, the final axis range, where bars are anchored, which marks are clipped or hidden, and for line charts the inferred spacing and gaps. Because the renderer draws from the same model, findings describe the chart as rendered, not an approximation of it.

**Axis range.** With the automatic setting, bars always include zero; dots and lines use the extent of what is drawn (values, intervals and, if shown, observations). The range is then rounded outward to readable ticks (d3 `nice`). A user setting replaces either end. On a log axis a floor at or below zero is not possible; the automatic floor is used and the ledger says so.

**Bar anchor.** On a linear axis bars grow from the point of the axis closest to zero, `clamp(0, min, max)`. On a log axis there is no zero, so bars grow from the axis floor.

## Data parsing (`src/core/csv.ts`)

- The first row is the header. Blank names become "Column n"; duplicate names get a suffix. Both produce a warning.
- The delimiter is detected among comma, semicolon, tab and pipe (Papa Parse).
- Missing value tokens: empty, `NA`, `N/A`, `n/a`, `na`, `NaN`, `nan`, `null`, `NULL`, `Null`, `None`, `none`, `#N/A`, `.`, `..`.
- A column is numeric when more than half of its non-missing cells are plain numbers (decimal or scientific notation). Comma thousands separators (`1,234.5`) are accepted.
- In files separated by semicolons, tabs or pipes, each column's decimal notation is decided from its own cells: a cell such as `3,75` means commas are decimals (and dots thousands, as in `1.234,5`); a cell such as `0.125` or `2.5` means dots are decimals. If only cells like `1.234` appear, which could be either, dots are read as decimal points and a warning names the column. The cells that do not parse are counted as **unparseable**, separately from missing, with examples, and they become a finding. Units and symbols (`12%`, `$40`, `<5`) are never guessed.
- Dates are ISO style only (`YYYY-MM-DD`, `YYYY-MM`), parsed as UTC. Ambiguous formats such as `03/04/2021` are not parsed.
- Short rows are padded with empty cells and long rows truncated, with line numbers reported.
- Limits: 25 MB of text, 200,000 rows, 500 columns. Files with no numeric column, one column, or binary content are refused with a reason.

## Statistics (`src/core/stats`)

Implemented in TypeScript from standard published algorithms and checked against SciPy and NumPy (see Validation).

- Sums use Neumaier compensated summation. Sample variance uses the corrected two pass algorithm (denominator n − 1).
- Quantiles use linear interpolation between order statistics (Hyndman and Fan definition 7, the default in R and NumPy).
- The Student t distribution uses the regularized incomplete beta function (continued fraction, modified Lentz method) and a Lanczos log gamma. Quantiles are found by bisection on the upper tail probability.
- 95% confidence interval of a mean: x̄ ± t(0.975, n − 1) × s / √n. Undefined for n < 2.
- Welch interval for a difference of means: (x̄₁ − x̄₂) ± t(0.975, ν) × √(s₁²/n₁ + s₂²/n₂), with Welch–Satterthwaite degrees of freedom ν.
- Modified z score: M = 0.6745 × (x − median) / MAD (Iglewicz and Hoaglin 1993). When MAD is zero, M = (x − median) / (1.253314 × MeanAD), as the same authors suggest. Not computed for fewer than 5 observations.
- Standard normal quantile (used only for the series threshold): Acklam's rational approximation, relative error below 1.2e-9.

## Units (`src/core/units.ts`)

Two operations are kept apart:

- **Declaring the unit of the numbers in the file** ("Unit of the numbers in the file"). This is a label. No number changes. For the examples it comes from the dataset's documentation; for uploads it starts as not stated.
- **Showing values in another unit** ("Show values in"). Every value, interval and axis limit is multiplied by an exact factor before any check runs, and the conversion is reported as a Note, in the ledger and in the audit report.

Safeguards against relabelling numbers by accident:

- Changing a unit that is already stated never happens silently. PlotProof asks whether to convert the values or only change the label, shows what a real value from the file would turn into, and states the factor by which a wrong relabel would misstate every value.
- A display unit can only be one reachable from the file unit by an exact conversion; anything else is refused by the analysis core, not just hidden in the interface.
- If the column name ends in a unit (`body_mass_g`, `rt_ms`, `Length (mm)`) that disagrees with the stated unit, a Consider finding says so and gives the factor of the possible misstatement.
- **How hard that pushes depends on how certain the suffix is**, because a column name is a guess about the data and Consider is the accusatory tier. A suffix in parentheses, or a symbol of more than one character that is not itself a common abbreviation, is taken at face value. A one-character suffix is taken at face value only when the stem names a quantity of the same dimension — `body_mass_g` is grams, `duration_s` is seconds, `age_d` is days. Otherwise it is a Note that says a short suffix is as often an abbreviation as a unit. And a one-character suffix after a statistical stem produces nothing at all: `sd_m` is a standard deviation for males, `n_s` and `count_g` are counts, `total_t` is a total, and these are ordinary names in clinical and survey data.
- Restoring a saved report never overwrites a documented unit. If the report's unit differs, the documented one is kept and a warning explains; for a unit stated by the user, the change is applied and announced as a label change. A report whose display unit cannot be reached from the file's unit is refused, because its axis limits would be in the wrong unit.

Supported conversions are multiplicative within one dimension: mass (µg, mg, g, kg, t, oz, lb), length (nm, µm, mm, cm, m, km, in, ft, mi), time (µs, ms, s, min, h, d) and volume (µL, mL, L). Factors are exact by definition (for example 1 lb = 453.59237 g, 1 in = 25.4 mm). Temperature is deliberately excluded: °C, °F and K differ by an offset, which would move zero and change what bar lengths and axis floors mean. Because conversions are positive rescalings, they cannot change any finding's kind, any ratio or any ordering; a metamorphic test checks this.

## The checks

### Bar length proportionality (`bar-proportion`)

Applies to bar charts on a linear axis. Bars encode a value by their length, so lengths must be proportional to values. When bars grow from an anchor b ≠ 0, for same sign values the drawn length is |v − b|. Comparing the shortest and longest visible bars:

```
drawn ratio = (v_max − b) / (v_min − b)
data ratio  = v_max / v_min
lie factor  = (drawn ratio − 1) / (data ratio − 1)      (Tufte 1983)
```

Without clipping this simplifies to `v_min / (v_min − b)`, which equals 1 only when b = 0. All negative values are handled symmetrically. Bars of mixed sign that do not start at zero are a separate discrepancy: bar direction no longer shows sign.

Not applied to dots or lines. Those encode the value by position, and an axis that excludes zero is often the right choice there.

### Hidden or clipped values (`hidden-range`, `clipped-bars`, `hidden-log`)

Marks outside the axis range are not drawn; bars that run past the end are cut off; zero or negative values cannot appear on a log axis. Each is a discrepancy because a reader cannot see that something is absent.

### Vertical zoom (`vertical-zoom`, Note)

For dots and lines whose axis excludes zero, reports the share of the plot height the values fill and their relative spread (largest magnitude / smallest − 1), and how much of the height they would fill with zero included. This is a Note, never a warning.

The share of the height is a ratio of *differences* and holds on any numeric scale. The relative spread and the "include zero" alternative are ratios of the values themselves, so they depend on where the scale's zero was put: 20.45 / 20.15 is one number in °C, another in °F and another in K. When the value variable is declared as a scale whose zero is a convention, neither is reported and the alternative is not offered; the finding says so and keeps the share of the height. When the scale is not declared the ratio is still reported, with a line stating the assumption it rests on.

### Measurement scale (`measurement-scale`)

Whether zero means "none" of the quantity cannot be read from numbers. The user declares it ("Zero means: none of it / nothing special / not stated"). Bars on a scale where zero is arbitrary (°C, calendar years, test scores) get a Consider. If the scale is not stated, the question is listed under Not evaluated.

### Log scale (`log-bars`, `dynamic-range`)

- Bars on a log axis grow from an arbitrary floor. The finding shows the drawn ratio at the current floor and at a floor ten times lower. With fewer than two bars above the floor there are no two lengths to compare, which is listed under Not evaluated rather than passed over.
- On a linear axis, positive values spanning three or more orders of magnitude produce a Note with the number of marks in the lowest 5% of the axis, and offer a log axis as an alternative. The span is a ratio, so it needs every mark to be positive. When the positive marks span three or more orders but some mark is zero or negative, the check cannot form the ratio and says so under Not evaluated; a logarithmic axis could not draw those marks either. For the same reason the span cannot be formed when zero is a convention for the variable, and a logarithmic axis would not be meaningful there either; that case is listed under Not evaluated too.

### Missing data (`missing-y`, `unparseable-y`, `missing-x`)

Rows without a value are counted and broken down by group (or listed by position for lines). Non numeric entries are a Consider, because entries such as "<5" often mean censored or annotated values and dropping them can bias a summary in one direction.

`missing-y` is a Note by default and is raised to a Consider in two cases: when one group is missing more than 50% of its own rows, so its mark is built from a minority of the group while its neighbours are not; or when the share missing differs across groups by more than 30 percentage points (a difference of two shares is reported in points, not as a percentage). The second is the one that matters — missingness spread evenly across groups mostly costs precision, while missingness concentrated in one group means the marks are computed from systematically different subsets and the comparison between them is what breaks. Groups of fewer than 5 rows are excluded from those two tests, because a share computed over three rows is a count wearing a percentage sign; their missing rows are still counted and reported everywhere else. The finding states the largest and smallest group shares, the difference, and the thresholds that were applied, whichever tier it lands in.

### Group sizes behind totals and counts (`group-sizes`)

For bar and dot charts whose summary is `sum` or `count`. A total's height is magnitude multiplied by count and the reader sees only the product, so fifty rows of 10 draw taller than two rows of 200 — group A outranks B while every observation in A is twenty times smaller. The check states n for each group and is raised from a Note to a Consider when the largest group is more than 3 times the smallest, which is the point at which the count alone can account for a threefold difference in height. For `count`, the mirror problem: the bar is the row count and the value column plays no part in it, which the finding says. Means and medians are not affected and the check does not run for them.

### Groups with no variation (`zero-variance`)

Any group of 3 rows or more whose values are all identical is a Consider. Several rows carrying exactly the same value is rarely replication; in practice it is a value filled down a column, a duplicated export, or one figure repeated on every row of a wider table. When the chart shows means with intervals, such a group draws an interval of zero width, which reads as a quantity measured with perfect precision. Two identical values are not remarked on, because at n = 2 replication and duplication cannot be told apart at all. This is a data shape, so the check fires whether or not intervals are drawn. Genuinely identical measurements do occur — counts, rounded readings, values recorded to few digits — and the finding says so; it reports the shape and does not claim the data are wrong.

### Missing periods in a series (`gaps`)

For line charts with a date or numeric x, PlotProof infers the regular step: the median spacing between consecutive points, with calendar months handled as months. The series counts as regular when at least 80% of spacings are whole multiples of the step and at least half equal it exactly. A gap is any step larger than the expected one. Missing positions are reported, distinguishing rows present with an empty value from rows absent from the file. A line drawn across gaps is a Consider; a line broken at gaps is a Note. Otherwise spacing is treated as irregular and gaps are not evaluated.

### Unusual values and their influence (`outliers`)

- Bars and dots: modified z scores within each group (n ≥ 5). PlotProof then recomputes every summary with the flagged observations removed (or restored, if the chart excludes them) and compares the order of the groups. A change of order is a Consider; otherwise a Note. This is a small metamorphic test in the sense of McNutt, Kindlmann and Correll (2020): perturb the data and see whether the chart's main message survives.
- Lines: each point's residual r from the median of up to two neighbours on each side. Residuals are scaled by the larger of two robust noise estimates, 1.4826 × MAD(r) and 1.4826 × MAD(successive differences) / √2; the second stops smooth, noise free series (simulation output, for example) from flagging their own curvature. A point is flagged when its scaled residual exceeds 3.5, raised for long series to z(1 − 0.025 / n) so that the chance of any false flag in Gaussian noise stays near 5% (3.5 up to about 100 points, 5.1 at 150,000). If a flagged point extends the automatic axis and the other points fill less than half of its height, it is a Consider.

The spread estimate is reported as it was used, not as the method nominally prescribes. MAD is zero whenever more than half a group's values are identical, and the mean absolute deviation is then substituted, M = (x − median) / (1.253314 × MeanAD). That constant assumes a normal distribution, which a group of tied integers is not, so where the substitution happened the finding names the group, gives the MeanAD, and says the flag is weak evidence. A group whose values are all identical has no spread at all: it is listed as not screened rather than passed, and if no screened group has any spread the check returns a Not-evaluated entry instead of a pass, because a pass there would report the absence of something that could never have been found.

A flag never means a value is wrong.

### Mean versus median (`mean-median`)

For bar and dot charts of means or medians, compares the order of the groups under both summaries. Any pair that swaps is reported as a Consider.

### Uncertainty and ranking (`uncertainty`, `single-observation`)

For charts of means: n per group, 95% intervals, and a Welch interval for the difference between each pair of neighbouring groups (ranked by value). If the chart shows no intervals and some neighbouring pair's interval includes zero, the order of that pair is not established by the data: Consider. Error bars of ±1 SD or ±1 SE get a Note on what they represent. Groups with one observation are a Consider. Uncertainty for medians, sums and counts is listed under Not evaluated.

Assumptions, stated in the finding: independent observations, roughly normal sampling distribution of the means, no correction for multiple comparisons. Repeated measures, clustered samples and survey weights need other methods.

### Thresholds

Most of PlotProof's output is arithmetic and needs no threshold. Three checks have to decide how loudly to speak, and that is a judgement about when a reader would be misled rather than a result. Every such number lives in `src/core/checks/thresholds.ts` with its rationale, so it can be found and argued with in one place. **The information is always disclosed; only the tier is thresholded** — each quantity appears in the finding's text whatever the threshold does, so changing one of these numbers changes how prominent a finding is and never whether the reader is told.

## Always not evaluated

- Where the data came from and whether they are accurate.
- Rows, groups or periods left out before the file was made.
- Title, labels, annotations and colour of the original chart.
- Causal claims.

## Validation

| What | How | Where |
|---|---|---|
| Special functions, t and normal distributions | Compared with SciPy `gammaln`, `betainc`, `t.cdf`, `t.ppf`, `norm.ppf` on grids including small and fractional degrees of freedom; relative tolerance 1e-8 to 1e-12 | `tests/core/stats.test.ts` |
| Descriptive statistics, intervals | Compared with NumPy and SciPy on six datasets, including a large offset (precision) case | same |
| Welch interval | Compared with `scipy.stats.ttest_ind(equal_var=False).confidence_interval()` | same |
| Property tests | t quantile inverts the CDF; variance invariant to offset; outlier flags invariant to positive rescaling | same |
| CSV parsing | Hand written cases: BOM, semicolons, decimal commas, missing tokens, unparseable entries, blank and duplicate headers, ragged rows, quoted fields, refusals | `tests/core/csv.test.ts` |
| Checks | Hand computed lie factor (means 50 and 52 from 48 gives 25), agreement with pixel geometry from an independent scale, the closed form v_min / (v_min − b) and unit invariance as a property over random inputs, symmetry for negative values, gap counting, influence on order, mean and median swaps, Welch resolution | `tests/core/checks.test.ts` |
| False alarms | No flags on a smooth noise free curve; at most one on 20,000 points of seeded Gaussian noise; exactly one on a 150,000 point series with one spike, within a time budget | same |
| Metamorphic | Shuffling row order leaves every finding unchanged | same |
| Units | Exact factors; refusals across dimensions, unknown units and temperatures; round trips; converting g to kg scales every value by 0.001 and leaves every finding kind and the lie factor unchanged; a relabel that contradicts the column name is flagged with its factor; a one-character suffix is strong after a quantity stem, weak after any other stem and silent after a statistical one; units survive the report round trip and a report cannot relabel a documented unit | `tests/core/units.test.ts` |
| Real data | Palmer penguins group statistics and the Chinstrap minus Adelie Welch interval match SciPy | `tests/core/samples.test.ts` |
| Synthetic samples | Regenerated byte for byte from the seeded generator | same |
| Workflows | Real browser (Chromium, Firefox and WebKit in CI): specimen, findings, alternatives, editing, rendered bar heights against reported ratios, the relabel or convert dialog and both of its outcomes, report restore, keyboard reading, PNG/SVG/Markdown/JSON export, dark theme with light exports, print, upload of valid and invalid files, phone layout, axe accessibility scans in light and dark | `tests/e2e/workflow.spec.ts` |

Reference values are produced by `scripts/reference/generate_reference.py` and stored in `tests/fixtures/reference.json` together with the NumPy and SciPy versions used.

## References

- Tufte, E. R. (1983). *The Visual Display of Quantitative Information*. Graphics Press.
- Iglewicz, B., and Hoaglin, D. C. (1993). *How to Detect and Handle Outliers*. ASQC Quality Press.
- Welch, B. L. (1947). The generalization of "Student's" problem when several different population variances are involved. *Biometrika*, 34(1/2), 28–35.
- Cumming, G., and Finch, S. (2005). Inference by eye: Confidence intervals and how to read pictures of data. *American Psychologist*, 60(2), 170–180.
- McNutt, A., Kindlmann, G., and Correll, M. (2020). Surfacing Visualization Mirages. *Proceedings of CHI 2020*. doi:10.1145/3313831.3376420
- Hyndman, R. J., and Fan, Y. (1996). Sample quantiles in statistical packages. *The American Statistician*, 50(4), 361–365.
- Abramowitz, M., and Stegun, I. A. (1964). *Handbook of Mathematical Functions*, 26.5.8 and 26.7.1.
- Acklam, P. J. (2003). An algorithm for computing the inverse normal cumulative distribution function. Technical note.
