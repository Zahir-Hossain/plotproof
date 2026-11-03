import { createContext, useContext } from 'react';

/**
 * Colour and type tokens used inside chart SVG. Charts carry their styling as
 * SVG attributes (not CSS classes) so that an exported SVG looks identical to
 * what is on screen. Keep in sync with styles/tokens.css.
 *
 * Both palettes were checked with the dataviz palette validator: data blue and
 * ochre sit inside the lightness band for their surface, clear the chroma
 * floor, stay apart under protanopia and deuteranopia (ΔE about 20), and have
 * at least 3:1 contrast as marks. Text colours meet WCAG AA (4.5:1) on their
 * surfaces. Exports always use the light palette, which suits print and
 * publication; see exporters.ts.
 */
export interface Palette {
  mode: 'light' | 'dark';
  paper: string;
  surface: string;
  ink: string;
  graphite: string;
  slate: string;
  rule: string;
  ruleStrong: string;
  data: string;
  dataWash: string;
  forest: string;
  ochre: string;
  oxblood: string;
  gapWash: string;
  /** Text on top of a status fill (the discrepancy icon). */
  onStatus: string;
  font: string;
  mono: string;
}

const font =
  "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, -apple-system, 'Segoe UI', sans-serif";
const mono = "'Atkinson Hyperlegible Mono Variable', 'Atkinson Hyperlegible Mono', ui-monospace, 'SF Mono', Menlo, monospace";

export const lightPalette: Palette = {
  mode: 'light',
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
  onStatus: '#FFFFFF',
  font,
  mono,
};

/** Selected for the dark surface, not inverted: every value was chosen and checked against #1C2024. */
export const darkPalette: Palette = {
  mode: 'dark',
  paper: '#15181B',
  surface: '#1C2024',
  ink: '#E7E8E4',
  graphite: '#B4B9B6',
  slate: '#959CA3',
  rule: '#2B3035',
  ruleStrong: '#454C53',
  data: '#5F93CF',
  dataWash: 'rgba(95, 147, 207, 0.14)',
  forest: '#6BB290',
  ochre: '#B98A3C',
  oxblood: '#E27A6E',
  gapWash: 'rgba(149, 156, 163, 0.10)',
  onStatus: '#15181B',
  font,
  mono,
};

/** Kept for modules that always draw in light (exports). */
export const theme = lightPalette;

export const PaletteContext = createContext<Palette>(lightPalette);

export function usePalette(): Palette {
  return useContext(PaletteContext);
}

/** Map every dark colour value to its light counterpart, for exports. */
export const DARK_TO_LIGHT: ReadonlyMap<string, string> = new Map(
  (Object.keys(darkPalette) as (keyof Palette)[])
    .filter((k) => k !== 'mode' && k !== 'font' && k !== 'mono')
    .map((k) => [String(darkPalette[k]).toLowerCase(), String(lightPalette[k])]),
);
