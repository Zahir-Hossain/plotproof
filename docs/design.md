# Design

PlotProof should feel like a calm instrument: quiet surfaces, precise type, one colour for data, and status colours reserved for findings. The data and the comparison are the loudest things on screen.

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| paper | `#F3F4F1` | `#15181B` | page background |
| surface | `#FBFBF9` | `#1C2024` | panels and chart surface |
| ink | `#1D2125` | `#E7E8E4` | primary text, selected controls |
| graphite | `#4A5057` | `#B4B9B6` | secondary text, interval lines |
| slate | `#646A71` | `#959CA3` | muted text, axis ticks |
| rule | `#E2E4E0` | `#2B3035` | gridlines, separators |
| data | `#2C5F99` | `#5F93CF` | every data mark, focus ring |
| forest | `#2E6A4E` | `#6BB290` | Consistent |
| ochre | `#8C5C14` | `#B98A3C` | Consider, flagged observations |
| oxblood | `#A23B32` | `#E27A6E` | Discrepancy, values the axis cannot show |

The dark column was selected for the dark surface, not produced by inverting the light one. In both themes the data blue and ochre were checked with a palette validator (lightness band for the surface, chroma floor, colour vision deficiency separation of about ΔE 20, at least 3:1 contrast as marks), and every text colour meets WCAG AA (4.5:1) on its surface. The axe scan in the browser tests runs in both themes. Status colours always appear with an icon and a word, never alone.

**Theme selection.** By default PlotProof follows the system setting; the viewer can choose Light or Dark (remembered in the browser when storage is available). Exports always use the light palette, because they go into papers, slides and print. Printing always uses light colours.

**Print.** The print stylesheet removes controls, keeps both charts side by side, expands every finding and the Checked and Not evaluated lists, and avoids breaking a chart or finding across pages.

## Type

Atkinson Hyperlegible Next for everything, Atkinson Hyperlegible Mono only inside "How it was computed" where literal arithmetic is shown. The face was designed by the Braille Institute so that similar characters cannot be confused (1, l and I; 0 and O; the zero is slashed). For a tool about reading numbers exactly, that is the point. Tabular figures are used for axis ticks and table columns.

Scale: 12, 13, 15, 17, 22, 30 px and a fluid headline. The landing headline is set light (330) with tight tracking; interface headings are 650 to 680.

## Principles

- **The comparison is the product.** Two charts side by side on the same baseline (CSS subgrid keeps them aligned when a header wraps), and a ledger listing exactly what differs.
- **Findings are evidence, not verdicts.** Each one leads with the observation and shows its arithmetic. No finding says "misleading".
- **One memorable moment, from the data.** The proportion gauge: how many times longer the longest bar is drawn than the shortest, against how many times larger its value is. On the landing page it sits under a real chart, and the first interaction ("Start the axis at zero") makes the two bars converge.
- **PlotProof's own marks are separable.** Gaps, flags and off axis markers are an overlay that can be switched off, so the chart as specified can be seen and exported exactly as specified.
- **Restraint.** Hairline borders, no shadows except on the export menu, no gradients, no decorative motion. The only animation is the axis moving when a decision changes (about 320 ms), and it is off under reduced motion.

## Accessibility

Every chart is focusable and readable with the arrow keys, with values announced through a live region. Every chart has a table view. Controls are native elements with visible labels. The browser tests run axe on the landing page and the workspace and fail on serious or critical violations.

## Not yet done

A review of the design by people other than its makers, and testing in Safari on a Mac.
