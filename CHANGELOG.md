# Changelog

## 0.1.0-dev, tenth session (12 December 2026)

The last two defects any validation pass had left open, both in
`checkBarProportion`, neither of them arithmetic.

- **A sentence that named the wrong reason.** Two conditions reach the branch
  that cannot compute a length ratio -- fewer than two bars with any length, and
  a baseline on the far side of zero from the values -- and both printed "With
  fewer than two visible bars there is no length ratio to compare." On an axis
  running from -100 to -5 with three positive bars, that is false in a report
  whose selling point is auditability. The sentence now names the condition that
  applied, and the one-bar case says so without a count that could be wrong.
- **An arithmetic line that substituted a number it did not show.** When a bar
  runs past the end of the axis, the renderer draws it only to the axis maximum,
  and the drawn ratio is taken between the drawn tops. The `how` line therefore
  read `Drawn ratio = (120 - 90) / (100 - 90) = 3` for a bar of value 1,000,
  with the 120 appearing nowhere in `values` and nothing saying where it came
  from. The clipping is now named in the arithmetic, both drawn tops are in
  `values` so the ratio can be recomputed from the finding alone, and the limits
  sentence says the ratio reflects the clipping as well as the baseline.

**What is still the founder's to decide is unchanged and is now narrower.** The
headline lie factor still mixes a clipped drawn length with an unclipped value,
and for `A: 100, B: 110, C: 1,000` on an axis of 90 to 120 it still reports
0.222 -- a chart understating by 4.5x -- where the truncated baseline alone
exaggerates by 10x. Nothing above changes that number. The question is whether
the headline should become two quantities (baseline lie factor, and the loss to
clipping) or stay as one; both are a short patch either way, and the choice is a
product decision rather than a defect to fix overnight.

**Verified.** Typecheck, lint and build clean; **206/206 unit tests** (5 added),
12/12 Playwright on Chromium. The clipped-bar case read in the rendered page at
1440 px and 390 px on a build confirmed to be the one just made, which is what
caught two faults in the first version of this change: a clumsy caveat sentence,
and a `values` field named `clippedBars` that counts only the two bars in the
ratio while the separate `clipped-bars` check counts every clipped bar on the
chart. **Four negative controls, one process each, all caught, every restore
verified by SHA-256.**

## 0.1.0-dev, ninth session (12 December 2026)

A fourth validation pass, aimed at the one part of the product no earlier pass
had looked at: **the audit report export and the restore round trip.** A report
is the artefact PlotProof asks to be trusted -- it is shared, read by people and
by other tools, and read back by PlotProof itself -- so the question each
finding had to answer was whether the JSON, the prose and the chart a restore
rebuilds all say the same thing. **Nine defects, all reproduced here before
anything was changed, all closed.** None was an arithmetic error; that is now
**thirty-five defects across four passes with no arithmetic error among the last
twenty-six.**

The two that would mislead a reader of a shared report:

- **The report stated axis limits the chart never used.** `buildModel` discards
  a limit it cannot honour -- a log floor at or below zero, a maximum not above
  the minimum -- and records why in `ChartModel.specIssues`, which the on-screen
  ledger shows. The report's section carried the rejected limit in `spec` and
  the drawn range in `axis`, two lines apart in the Markdown, and never
  reconciled them, so a reader concluded the chart under review had been
  truncated at a limit it had in fact ignored. A randomised sweep of 600 reports
  found **151** that stated at least one discarded limit. `ChartSection` now
  carries `specIssues`, and the Markdown prints "Not applied to the chart ...",
  per chart, under its own name.
- **The report described two charts with one variable and one unit block.** The
  alternative chart can be drawn from a different column: its `axis` and `marks`
  were then in that column's unit while `units` described only the specified
  chart, so a tool applying that factor to the alternative's numbers would
  convert millimetres as though they were grams. Each `ChartSection` now carries
  its own `variable` and `units`, the Markdown says what the alternative plots
  and that the two charts' numbers are not comparable as printed, and the
  restore brings the alternative column's own label, unit and measurement scale
  back with it. The top-level `variable` and `units` are unchanged and documented
  as the specified chart's.

Four were a restore changing something that moves a finding, and saying nothing:

- **A warning denied the conversion the same call applied.** Adopting a report's
  unit label warned "no value was converted" and the call then adopted the
  report's *display* unit, multiplying every value and both axis limits. On the
  same file, with no different-file warning to soften it, a chart drew 59,210.6
  and labelled it oz for file values near 3,700. The relabelling sentence is now
  about relabelling only, and a display unit is reported as the conversion it
  is, with its factor.
- **A measurement scale the report did not state was taken as unknown in
  silence**, which moves the `measurement-scale` check into Not-evaluated and
  loses a finding the report carried. Both an absent and an unrecognised value
  are now reported, naming what it costs.
- **`unitSource` did not round-trip**, so re-exporting a restored report changed
  its own provenance claim from "from the dataset's documentation" to "stated in
  PlotProof". The report's provenance is now inherited when the file is
  byte-identical, and flagged when it cannot be confirmed. The same rule applies
  to the alternative chart's unit.
- **An error message named a unit the report never mentioned.** When PlotProof
  keeps a dataset's documented unit over the report's, an unreachable display
  unit was blamed on the kept unit alone. The message now names the report's
  unit, the dataset's, and which of them the conversion failed from.

And three narrower ones:

- **A renamed duplicate header could collide with an existing name.** Headers
  `v (2), v, v` produced two columns called `v (2)`, and every later lookup by
  name silently resolved to the first. The replacement name is now checked for a
  clash of its own, and the warning no longer calls the third column "the
  second".
- **`readSpec` validated the value column by name membership** while the chart
  resolves it by first match, so a restore could report success for a column the
  chart then rejects. It now checks the column the chart will use, which is what
  makes its purpose-built message reachable.
- **`reportToMarkdown` threw on a truncated report** (a non-null assertion on
  the alternative's decisions) and printed `- Measurement scale of X: undefined`
  for an unrecognised scale. Both are library surface, so both are handled.

`RestoredState.warnings` now keeps the promise its own comment makes --- empty
when the restore is exact. The writer's version was pushed into it
unconditionally, so no restore was ever exact and no caller could use the list
as a test; it is a field of its own, reported in the notice bar.

**Verified.** Typecheck, lint and build clean. **201/201 unit tests** (181
unchanged, 20 added) and **12/12 Playwright on Chromium**, run locally to
completion. The rendered page read at 1440 px and 390 px on a build confirmed to
be the one just made, exporting and restoring real reports through the real
interface: no console errors, no horizontal overflow. **Thirteen negative
controls, one process each, every restore verified by SHA-256 against a pristine
copy kept outside the repository, all thirteen caught.** Two were dead on their
first version and both deaths were findings about the tests rather than the
fixes.

## 0.1.0-dev, eighth session (11 December 2026)

A third adversarial validation pass, by an agent that had seen neither earlier
review, asking one question of every finding: **does the sentence it prints
assert exactly what was computed?** Seventeen defects, all reproduced before
anything was changed, all closed. **Not one of them was an arithmetic error.**
Full record in `plotproof/claims-pass.md`.

Two would let a chart that is broken in PlotProof's own terms come back clean:

- **`zero-variance` dropped every 2-row flat group whenever a larger flat group
  existed**, and then printed a `how` line saying two identical values are not
  remarked on. A group of two identical values with intervals on draws an error
  bar of literally zero width -- the one case the check exists for -- and it
  appeared in no finding and no Not-evaluated entry. The seventh session's fix
  for this was placed inside an `if (flat.length === 0)` gate and so only ever
  ran for datasets with no larger flat group. Both sets are now reported in one
  finding; the tier follows the larger groups and the per-group lines say which
  is which.
- **`hidden-values` passed "Every value falls inside the axis range and is
  drawn" for a chart with a whole group missing.** The check iterates
  `model.marks`, from which a group whose every row is unusable had already been
  filtered out, so the universal claim ranged over a set the defect had emptied.
  `ChartModel` now carries `undrawn`: groups the file names that reach the chart
  with nothing to draw. The check reports Not-evaluated naming them.

Four more were a check going silent, or asserting the positive, where "could not
be evaluated" is the honest answer:

- **`uncertainty` formed its neighbouring pairs from the estimable marks only**,
  so a pair touching a group of n < 2 was deleted before it was counted and
  "every pair of neighbouring groups is separated by more than its uncertainty"
  printed when no pair had been compared at all. Pairs are now formed over every
  drawn mark, and the two reasons a pair cannot be compared are counted and
  named separately. The interval sentence is scoped to the means it could
  estimate.
- **`uncertainty` returned nothing whatever below two estimable groups** -- no
  finding, no Not-evaluated entry -- so a chart could draw a 95% error bar and
  the audit not mention uncertainty at all.
- **`mean-median` did the same**, and **`line-outliers` did it for every
  categorical x axis**, leaving a spike of 800 among values of 1 to 7
  unmentioned anywhere in the output.
- **`log-bars` offered a ratio of 1 as its demonstration that the ratio moves.**
  `log(hi/f)/log(lo/f)` is identically 1 for every floor when all bars are
  equal.

Four were a tier or a quantity the printed arithmetic does not support:

- **`missing` escalated on unrounded shares and printed rounded ones.** A
  finding that fired on 50.4% printed "50%" beside a rule reading "raised when
  one group exceeds 50%", with the real number only in the JSON. Shares now
  carry the fewest digits that keep them on the correct side of the threshold
  they are tested against, and the per-group list uses one precision chosen the
  same way. **A tier the reader cannot reproduce from the numbers shown is as
  good as undisclosed.**
- **"so its summary rests on 0 rows" for a group that is not drawn at all**, via
  a subtraction fallback indistinguishable from a measurement.
- **"so" joined two different accountings** where the outlier setting had
  dropped further rows: 11 rows, 6 unusable, "so" 4 retained. Now "and", with
  the excluded rows named.
- **`outliers` treated a summary moving to exactly zero as a change of sign**,
  because `Math.sign(0)` is 0, suppressing a relative change that is perfectly
  well defined at -100%.
- **`group-sizes` asserted a difference between a group and itself.** With one
  row per category -- the commonest shape there is -- it printed "A totals 1
  rows and A totals 1" under the title "Each total is the sum of a different
  number of rows". Equal sizes now give a pass for sums, and for counts a note
  saying every bar is drawn the same height.

Dates:

- **A month-end series was reported as irregularly spaced.** 31 Jan, 29 Feb,
  31 Mar is one calendar month apart each time; the detector required an
  identical day-of-month. Month ends are now recognised, and where no step can
  be inferred the reason says that is a limit of the detector rather than a
  finding about the data.
- **And once detected, the missing April was labelled "1 May".** Adding a month
  to 31 March with `Date.UTC(y, m + 1, 31)` rolls into May. The day is now
  clamped to the target month's length.

Grammar faults that change or muddy meaning: `1 rows checked`, `difference 1
percentage points`, `Largest group 1 rows`, `D (4) and 2 more` from appending to
a list that already had its final "and", two precisions in one sentence, and
"The plotted values run from 100 to 102" while a plotted value of 500 lies off
scale.

**Three of the seventeen were found only by loading the built page with a real
dataset and reading it** -- including a sentence stating the same count twice,
introduced by this session's own fix for the pair-counting defect.

Verified: typecheck, lint and build clean; **181/181 unit tests** (142 unchanged
plus 39 added); 11/11 Playwright on Chromium locally; **CI run `48632733812`
green with the job log read -- 181/181 unit and 33/33 browser across Chromium,
Firefox and WebKit.** Twenty-four negative controls, one process each, every one
caught and every restore verified by checksum; 32 of the 39 new tests fail under
at least one control and the other seven prove only that the fixes do not
over-fire.

Still open: the lie factor's clipped-bar arithmetic, which needs a decision
about which number is the headline rather than a patch.

## 0.1.0-dev, seventh session (10 December 2026)

A second adversarial validation pass. It re-derived **all 365 statistical
fixtures** independently from SciPy and NumPy and found **zero mismatches** --
and then found nine defects, every one of them about what a finding claims.
Seven were closed in this session; see `plotproof/validation-status.md` for the
nine in detail and `thresholds.ts` for the rule they produced.

Fixed: unparseable entries such as `<5` were counted in a group's total but
never its missing tally, so a group could lose nine rows in ten and register as
complete; "its summary rests on N rows" was computed by subtraction and
contradicted the model; separation was claimed over pairs that were never
evaluated; the n range was stated over estimable marks only; a relative change
printed `+Infinity%` in prose while the same finding's JSON said `null`; zero
variance below the row threshold was disclosed nowhere; and a differential of
`0` was reported where the differential had not been measured.

`thresholds.ts` gained the rule it now states in its own header: **a threshold
may set the tier; it may not decide whether the reader is told.**

Left open deliberately: the lie factor's clipped-bar arithmetic, and one
cosmetic `limits` sentence.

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
