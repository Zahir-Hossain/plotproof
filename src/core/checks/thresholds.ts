/**
 * Every judgement-call number in the check suite, in one place.
 *
 * WHY THIS FILE EXISTS. Most of PlotProof's output is arithmetic: a lie factor
 * is a ratio of ratios, a modified z score is a formula. Those need no
 * thresholds. But three checks have to decide *how loudly* to speak, and that
 * decision is not arithmetic -- it is a judgement about when a reader would be
 * misled. `plotproof/validation.md` flagged all three as open because they
 * needed a number chosen, and scattering such numbers through the check files
 * hides them from exactly the person who should be arguing with them.
 *
 * THE RULE THESE FOLLOW. **The information is always disclosed; only the tier
 * is thresholded.** Every quantity below appears in the finding's text whatever
 * the threshold does, so moving a number here changes how prominent a finding
 * is and never whether the reader is told. Nothing here can hide anything.
 *
 * Each number states what it is, what the consequence is at that level, and
 * that it is a judgement rather than a result. They are starting values chosen
 * so the product can ship with them; they are meant to be argued with.
 */

/**
 * Missing data: a group has to be at least this big before its missing *share*
 * is allowed to escalate the finding.
 *
 * A group of 2 rows with 1 missing is 50% missing and means almost nothing; the
 * same share over 40 rows is a different object. Five is the smallest size at
 * which a share is worth reading as a share rather than as a count, and the
 * count itself is reported either way.
 */
export const MISSING_MIN_GROUP_ROWS = 5;

/**
 * Missing data: one group missing more than this share of its own rows.
 *
 * At one half, fewer than half of the group's observations contribute to the
 * summary the chart draws, so the bar is a minority report presented beside
 * bars that are not. Judgement, not a result.
 */
export const MISSING_GROUP_SHARE = 0.5;

/**
 * Missing data: the spread, in share points, between the most and least
 * complete group.
 *
 * This is the one that matters. Missingness that is uniform across groups
 * shifts every summary in the same direction and mostly costs precision;
 * missingness concentrated in one group means the bars are computed from
 * systematically different subsets and the comparison between them is the
 * thing that breaks. Thirty points is the value `plotproof/validation.md`
 * proposed and nothing measured since argues against it. Judgement.
 */
export const MISSING_DIFFERENTIAL = 0.3;

/**
 * Totals and counts: the ratio between the largest and smallest group size at
 * which the n-per-group note is raised to a Consider.
 *
 * For a sum, a bar's height is magnitude multiplied by count, and the reader
 * can see only the product. At a ratio of three the count alone can make one
 * bar three times another when the per-observation values are identical, which
 * is larger than most readers would attribute to anything but the quantity
 * being plotted. Below it the note still states every n. Judgement.
 */
export const COUNT_IMBALANCE = 3;

/**
 * Zero variance: the smallest group in which identical values are worth
 * remarking on.
 *
 * Two identical values are unremarkable and happen constantly. Three or more
 * identical values, with an interval drawn from them, produce an error bar of
 * zero width that reads as perfect precision; in practice that pattern is
 * usually a fill-down, a duplicated export, or one value repeated per row from
 * a wider table. Three is the smallest n at which the shape is informative.
 * This one is close to a result rather than a judgement: at n = 2 the check
 * could not distinguish replication from duplication at all.
 *
 * Below this number the shape is still reported, which is what keeps the rule
 * above true. Two identical values drawn with an interval get a note saying the
 * interval has zero width; with no interval drawn they get a Not-evaluated
 * entry. Until 10 December 2026 this threshold returned silently instead, which
 * meant the one case the check exists for -- an error bar of literally zero
 * width on screen -- was reported nowhere. A threshold may set the tier; it may
 * not decide whether the reader is told.
 */
export const ZERO_VARIANCE_MIN_N = 3;
