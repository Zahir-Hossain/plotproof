# Changelog

## 0.1.0-dev, sixth session (9 December 2026)

The three findings left open in `plotproof/validation.md` after the fifth
session, all of them cases where the product knew something and did not say it
loudly enough, or at all. Each needed a number chosen rather than computed.

**Every judgement-call number now lives in `src/core/checks/thresholds.ts`**,
one per export, each stating what it is, what the consequence is at that level,
and that it is a judgement rather than a result. The rule they follow is that
**the information is always disclosed and only the tier is thresholded**: every
quantity below appears in the finding's text whichever side of the threshold it
falls, so changing one of these numbers changes how prominent a finding is and
never whether the reader is told. Nothing in that file can hide anything.

Fixed:

- **Severity did not escalate with the size of a missing-data problem** (§3.4).
  A bar resting on 4% of its rows beside a bar resting on all of its own was a
  Note, the lowest actionable tier, sorting below every Consider and carrying
  the same weight as "1 of 1000 rows is missing". `missing-y` is now raised to
  a Consider when one group is missing more than **50%** of its own rows, or
  when the share missing differs across groups by more than **30 percentage
  points**. The second is the one that matters: missingness spread evenly
  mostly costs precision, while missingness concentrated in one group means the
  marks are computed from systematically different subsets, and the comparison
  between them is what the chart is for. Groups of fewer than 5 rows are left
  out of those two tests, because a share computed over three rows is a count
  wearing a percentage sign; their missing rows are still counted and reported
  everywhere else. The finding states the largest and smallest group shares,
  the difference between them, and the thresholds applied, at either tier. A
  difference of two shares is reported in **points**, not as a percentage.

- **Bars of sums or counts over very unequal group sizes drew no comment**
  (§3.5). A total's height is magnitude multiplied by count and the reader sees
  only the product, so fifty rows of 10 draw taller than two rows of 200 and
  the chart says A > B while every observation in A is twenty times smaller.
  The arithmetic was already present as `stats.n` per mark and nothing said it.
  A new `group-sizes` check states n for every group whenever the summary is a
  sum or a count, and raises that from a Note to a Consider when the largest
  group is more than **3 times** the smallest — the point at which the count
  alone can account for a threefold difference in height. For `count` it also
  says the thing that is easy to miss: the bar is a row count and the value
  column plays no part in it. Both carry the alternative that exposes the
  hazard, "Show means instead".

- **Zero within-group variance passed everything** (§3.6, the half left open in
  `dec0a8a`). Six identical values in a group is almost never replication; it
  is a value filled down a column, a duplicated export, or one figure repeated
  on every row of a wider table. With intervals requested the chart drew error
  bars of zero width, which read as a quantity measured with perfect precision,
  and every other check passed. A new `zero-variance` check raises a Consider
  for any group of **3 rows or more** whose values are all identical. Two
  identical values are not remarked on, because at n = 2 replication and
  duplication cannot be told apart at all. It is a property of the data, so it
  fires whether or not intervals are drawn, and it states plainly that
  genuinely identical measurements do occur and that it cannot tell which this
  is.

Verified, run locally and read: typecheck clean, eslint clean, **129/129** unit
tests (was 119), build clean, **11/11** Playwright chromium tests. Ten tests
were added. **Six of the ten fail when the corresponding fix is reverted** —
two for §3.4, three for §3.5, one for §3.6 — confirmed by reverting each change
in turn and re-running. The other four assert that the checks do *not* fire on
balanced groups, on scattered missingness, on a group of two identical values
and on means and medians; they pass either way and prove only that the fixes do
not over-fire.

## 0.1.0-dev, fifth session (4 December 2026)

Two findings from the 29 November validation pass, both cases of the product
stating a method it had not applied.

Fixed:

- **The outlier screen reported the wrong spread estimate.** The modified z
  score falls back to the mean absolute deviation whenever MAD is zero, which
  happens as soon as over half a group's values are identical, and
  `modifiedZScores` already returned which estimate it used. `model.ts`
  discarded it, so the finding always claimed `M = 0.6745 × (x − median) /
  MAD`. Each mark now carries the estimate. Where MeanAD was substituted the
  finding names the group, gives the value, and says the flag is weak evidence
  because the 1.253314 constant assumes normality. A group whose values are
  all identical is listed as not screened, and when no screened group has any
  spread the check returns a Not-evaluated entry rather than "No observation
  is far from its group median" — a pass that could not have found anything.
  The audit report carries the estimate per mark.
- **Ratios were formed on scales where zero is a convention.** A temperature
  in °C, a calendar year or a test score has an arbitrary zero, so
  `20.45 / 20.15` changes with the scale and "include zero for scale" is not a
  remedy. `vertical-zoom` now drops the relative spread and that alternative
  when the variable is declared on an interval scale, keeping the share of the
  axis height, which is a ratio of differences and remains valid.
  `dynamic-range` lists the span under Not evaluated on such a scale for the
  same reason. When the scale has not been declared the ratio is still
  reported, with a line stating the assumption. The product asked the user to
  declare this and then ignored the declaration; it no longer does.

- **A one-character column-name suffix was read as a unit and used to accuse
  the user.** `sd_m` is a standard deviation for males, `n_s` and `count_g`
  are counts, `total_t` is a total. PlotProof read each as metres, seconds,
  grams and tonnes, then raised a **Consider** — its accusatory tier — saying
  the file's declared unit contradicted its own column name. The studio brief
  forbids unsupported accusations and `plotproof/validation.md` §3.7 named
  this as a release blocker. The hint now carries its own confidence. A
  one-character suffix after a statistical stem (`sd`, `se`, `n`, `count`,
  `total`, `sum`, `mean`, `median`, `min`, `max`, …) produces nothing at all.
  A one-character suffix after a stem that names a quantity of the unit's own
  dimension stays strong, so `body_mass_g`, `duration_s` and `age_d` are
  unchanged — the documented motivating example is not weakened. Anything else
  short, and symbols that are usually abbreviations (`min`, `max`, `h`, `d`),
  become a Note that explains why it is weak.
- **"48 rows have no value value".** The missing-data title interpolated the
  variable's label and then appended its own word "value", so a column
  actually named `value` read twice. Both pandas `melt` and R `pivot_longer`
  produce exactly that column name, so any tidy long-format CSV tripped it.
  The appended word is gone: "48 rows have no temperature and are left out".

Nineteen tests added. Ten of them fail with the previous logic restored,
checked by reverting each change in turn; the rest are regression guards for
the ratio-scale, ordinary-MAD and strong-suffix paths and pass either way,
which is what they are for.

Known and not yet fixed (see `plotproof/validation.md` for the evidence):

- Bars of sums or counts over very unequal group sizes draw no comment.
- Zero within-group variance across many rows still draws zero-width intervals
  without remark, and missing-data severity does not escalate with the share
  of rows missing.

## 0.1.0-dev, fourth session (29 November 2026)

A validation pass against section 6 of the studio brief, written up in the
project's `plotproof/validation.md`, with an adversarial attempt to produce
false alarms on honest data and to make the checks miss something real.

Fixed:

- **Two checks skipped silently.** `dynamic-range` returned nothing when any
  mark was zero or negative, even though the positive marks still spanned
  orders of magnitude; `log-bars` returned nothing when fewer than two bars
  rose above the axis floor. In both cases the absence of a finding was
  indistinguishable from "checked, nothing to report". Both now disclose what
  they could not evaluate and why. Covered by tests that fail without the
  change.

Known and not yet fixed (see `plotproof/validation.md` for the evidence):

- The modified z score's mean-absolute-deviation fallback flags an ordinary
  value in tied discrete data (nine 5s and one 6 gives M = 7.98). Which spread
  estimate was used is computed and then discarded, so the reader cannot tell.
  *(Fixed in the fifth session.)*
- `vertical-zoom` and `dynamic-range` state ratios of values, and
  `vertical-zoom` offers "include zero", regardless of whether the variable's
  zero is arbitrary. Both are meaningless on an interval scale such as °C,
  which the product already asks the user to declare.
  *(Fixed in the fifth session.)*
- Bars of sums or counts over very unequal group sizes draw no comment.
- Zero within-group variance across many rows passes every check and draws
  zero-width intervals without remark.

## 0.1.0-dev, third session (3 November 2026)

Fixed:

- **Unit labels could silently misstate values.** The Unit field relabelled numbers without converting them: changing `ms` to `s` made a finding read "Bars start at 350 s". Declaring a unit and converting values are now separate. Changing a stated unit asks whether to convert or relabel and shows the consequence with a real value from the file. Conversions use exact factors, apply to every value and axis limit, and are recorded as a Note, in the ledger and in the report. The core refuses a display unit it cannot reach by an exact conversion.
- A saved report could relabel a documented unit on restore; documented units are now kept, with a warning.
- The relabel dialog's example used a fixed number; it now uses the first value in the file.

Added:

- Units check: a Consider finding when a column name such as `rt_ms` contradicts the stated unit, with the size of the possible misstatement.
- Dark theme, selected and validated for its own surface; theme follows the system or the viewer's choice; exports always light.
- Print stylesheet: controls hidden, every finding expanded, light colours.
- Tests: units (registry, conversion metamorphic test, relabel detection, report round trip), relabel and convert dialog in the browser, dark theme with light exports, print.

## 0.1.0-dev, second session (3 November 2026)

Fixed (found in an audit of the first version):

- Semicolon separated files read `0.125` as 125. Decimal notation is now decided per column from its own cells, also for tab and pipe separated files, with a warning when values like `1.234` could be read either way.
- A line chart with 150,000 points crashed (a spread into `Math.min` overflowed the call stack). Replaced with loops; a 150,000 point test runs within a time budget.
- Series outlier detection flagged the curvature of smooth, noise free curves and would flag dozens of points in long noisy series. It now scales residuals by the larger of two robust noise estimates and raises the threshold for long series (3.5 up to about 100 points, z(1 − 0.025/n) beyond).
- Short series with one missing day or week were treated as irregular, so the gap was not reported. Regularity now needs 80% of spacings to be multiples of the step and half to equal it.
- An interval setting on a chart of medians, sums or counts had no visible effect; a Note now says so.
- Value labels were drawn for bars the axis cannot show.

Added:

- Names and units editing for the plotted columns.
- Apply a saved report: restores every decision from a JSON audit report, with a warning if the data file differs.
- On phones the decision bar folds behind a one line summary.
- Dot charts get a baseline rule; charts stay side by side down to about 300 px each.
- Browser tests in Firefox and WebKit on CI; a test that rendered bar heights reproduce the reported ratios; a normal quantile checked against SciPy.
- docs/deployment.md: hosting a demo while the repository is private.

## 0.1.0-dev (unreleased)

First working version.

- Analysis core with no DOM dependency: CSV parsing and validation, chart model, eleven checks, audit report.
- Checks: bar length proportionality (lie factor), hidden and clipped values, log axis bars, measurement scale, vertical zoom, dynamic range, missing values, unparseable entries, missing periods in series, unusual values and their influence on order, mean versus median order, uncertainty and ranking of neighbouring groups.
- Statistics implemented in TypeScript and checked against SciPy and NumPy reference values.
- Interface: landing page with a live example and proportion gauge, workspace with decision bar, side by side charts, findings panel, decision ledger, table views, keyboard reading of charts.
- Exports: comparison PNG and SVG, single chart SVG with embedded font, audit report in Markdown and JSON with the data file's SHA-256.
- Examples: Palmer penguins (real, CC0) and two seeded synthetic datasets.
- Tests: unit, property, golden and metamorphic tests (Vitest); browser workflows with an axe accessibility scan (Playwright).
