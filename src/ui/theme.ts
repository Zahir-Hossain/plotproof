/**
 * Colour and type tokens used inside chart SVG. Charts carry their styling as
 * SVG attributes (not CSS classes) so that an exported SVG looks identical to
 * what is on screen. Keep in sync with styles/tokens.css.
 *
 * Validated with the dataviz palette validator (lightness band, chroma floor,
 * CVD separation between data blue and ochre, contrast on the chart surface).
 */
export const theme = {
  paper: '#F3F4F1',
  surface: '#FBFBF9',
  ink: '#1D2125',
  graphite: '#4A5057',
  slate: '#646A71',
  rule: '#E2E4E0',
  ruleStrong: '#C6CAC4',
  data: '#2C5F99',
  dataWash: 'rgba(44, 95, 153, 0.10)',
  forest: '#2E6A4E',
  ochre: '#8C5C14',
  oxblood: '#A23B32',
  gapWash: 'rgba(100, 106, 113, 0.09)',
  font: "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, -apple-system, 'Segoe UI', sans-serif",
  mono: "'Atkinson Hyperlegible Mono Variable', 'Atkinson Hyperlegible Mono', ui-monospace, 'SF Mono', Menlo, monospace",
} as const;
