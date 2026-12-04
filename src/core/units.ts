/**
 * Units of measurement.
 *
 * Two different operations must never be confused:
 *  - declaring the unit of the numbers in the file (a label; no number changes), and
 *  - converting the numbers to another unit (every value, and the axis range,
 *    is multiplied by an exact factor).
 *
 * Only multiplicative conversions between units of the same dimension are
 * supported. Factors are exact by definition (SI prefixes; 1 lb = 453.59237 g,
 * 1 in = 25.4 mm, 1 ft = 0.3048 m, 1 mi = 1609.344 m, 1 oz = 28.349523125 g).
 * Temperature is deliberately excluded: °C, °F and K differ by an offset as
 * well as a factor, which would change where zero is and therefore what bar
 * lengths and axis floors mean.
 */

export type Dimension = 'mass' | 'length' | 'time' | 'volume';

export interface UnitDef {
  symbol: string;
  name: string;
  dimension: Dimension;
  /** Size of one of this unit in the dimension's base unit (g, m, s, L). */
  toBase: number;
}

const DEFS: UnitDef[] = [
  { symbol: 'µg', name: 'microgram', dimension: 'mass', toBase: 1e-6 },
  { symbol: 'mg', name: 'milligram', dimension: 'mass', toBase: 1e-3 },
  { symbol: 'g', name: 'gram', dimension: 'mass', toBase: 1 },
  { symbol: 'kg', name: 'kilogram', dimension: 'mass', toBase: 1e3 },
  { symbol: 't', name: 'tonne', dimension: 'mass', toBase: 1e6 },
  { symbol: 'oz', name: 'ounce', dimension: 'mass', toBase: 28.349523125 },
  { symbol: 'lb', name: 'pound', dimension: 'mass', toBase: 453.59237 },
  { symbol: 'nm', name: 'nanometre', dimension: 'length', toBase: 1e-9 },
  { symbol: 'µm', name: 'micrometre', dimension: 'length', toBase: 1e-6 },
  { symbol: 'mm', name: 'millimetre', dimension: 'length', toBase: 1e-3 },
  { symbol: 'cm', name: 'centimetre', dimension: 'length', toBase: 1e-2 },
  { symbol: 'm', name: 'metre', dimension: 'length', toBase: 1 },
  { symbol: 'km', name: 'kilometre', dimension: 'length', toBase: 1e3 },
  { symbol: 'in', name: 'inch', dimension: 'length', toBase: 0.0254 },
  { symbol: 'ft', name: 'foot', dimension: 'length', toBase: 0.3048 },
  { symbol: 'mi', name: 'mile', dimension: 'length', toBase: 1609.344 },
  { symbol: 'µs', name: 'microsecond', dimension: 'time', toBase: 1e-6 },
  { symbol: 'ms', name: 'millisecond', dimension: 'time', toBase: 1e-3 },
  { symbol: 's', name: 'second', dimension: 'time', toBase: 1 },
  { symbol: 'min', name: 'minute', dimension: 'time', toBase: 60 },
  { symbol: 'h', name: 'hour', dimension: 'time', toBase: 3600 },
  { symbol: 'd', name: 'day', dimension: 'time', toBase: 86400 },
  { symbol: 'µL', name: 'microlitre', dimension: 'volume', toBase: 1e-6 },
  { symbol: 'mL', name: 'millilitre', dimension: 'volume', toBase: 1e-3 },
  { symbol: 'L', name: 'litre', dimension: 'volume', toBase: 1 },
];

/** Other spellings, mapped to the canonical symbol. Matching is exact (case sensitive) after trimming. */
const ALIASES: Record<string, string> = {
  ug: 'µg',
  'μg': 'µg',
  mcg: 'µg',
  um: 'µm',
  'μm': 'µm',
  us: 'µs',
  'μs': 'µs',
  uL: 'µL',
  ul: 'µL',
  'μL': 'µL',
  ml: 'mL',
  l: 'L',
  sec: 's',
  secs: 's',
  hr: 'h',
  hrs: 'h',
  lbs: 'lb',
};

const BY_SYMBOL = new Map(DEFS.map((d) => [d.symbol, d]));

/** The unit a text names, or null if it is not one PlotProof can convert. */
export function parseUnit(text: string): UnitDef | null {
  const t = text.trim();
  if (!t) return null;
  return BY_SYMBOL.get(ALIASES[t] ?? t) ?? null;
}

/**
 * Factor that converts a value in `from` into `to` (value_to = value_from × factor).
 * null when either unit is unknown or the dimensions differ.
 */
export function conversionFactor(from: string, to: string): number | null {
  const a = parseUnit(from);
  const b = parseUnit(to);
  if (!a || !b || a.dimension !== b.dimension) return null;
  if (a.symbol === b.symbol) return 1;
  return a.toBase / b.toBase;
}

/** Units the values can be shown in, given the unit of the file. Empty when the file unit is unknown. */
export function compatibleUnits(from: string): UnitDef[] {
  const a = parseUnit(from);
  if (!a) return [];
  return DEFS.filter((d) => d.dimension === a.dimension);
}

/** Canonical symbol for a unit text, or the trimmed text itself if it is not in the registry. */
export function canonicalUnit(text: string): string {
  return parseUnit(text)?.symbol ?? text.trim();
}

/**
 * Stems that make a one-character suffix an abbreviation rather than a unit.
 * `sd_m` is a standard deviation for males, not a length in metres; `n_s`,
 * `count_g` and `total_t` are the same shape. Statistics only: a stem outside
 * this list still produces a hint, just a weak one.
 */
const STATISTICAL_STEMS = new Set([
  'sd', 'sdev', 'stdev', 'std', 'se', 'sem', 'var', 'variance', 'cv', 'iqr',
  'n', 'num', 'no', 'count', 'total', 'sum', 'mean', 'median', 'mode', 'avg',
  'average', 'min', 'max', 'rank', 'pct', 'percent', 'freq', 'prop',
]);

/**
 * Symbols that are more often an abbreviation than a unit when they end a
 * column name. `rate_min` is a minimum, not minutes. A match on one of these
 * is weak however long it is.
 */
const AMBIGUOUS_SYMBOLS = new Set(['min', 'max', 'd', 'h', 't', 'a', 'in', 'no']);

/**
 * Stems that name a physical quantity. When the stem's quantity and the
 * suffix's unit are the same dimension the hint is unambiguous however short
 * the suffix: `body_mass_g` is grams, `duration_s` is seconds, `age_d` is
 * days. `male_m` and `rate_min` match no quantity and stay weak.
 */
const QUANTITY_STEMS: Record<string, Dimension> = {
  mass: 'mass', weight: 'mass', wt: 'mass', load: 'mass', yield: 'mass',
  length: 'length', height: 'length', width: 'length', depth: 'length',
  distance: 'length', radius: 'length', diameter: 'length', thickness: 'length',
  altitude: 'length', elevation: 'length', girth: 'length', span: 'length',
  wingspan: 'length', circumference: 'length', culmen: 'length', flipper: 'length',
  time: 'time', duration: 'time', latency: 'time', delay: 'time', age: 'time',
  period: 'time', lifetime: 'time', runtime: 'time', elapsed: 'time',
  uptime: 'time', downtime: 'time',
  volume: 'volume', capacity: 'volume', dose: 'volume', dosage: 'volume',
};

export interface ColumnUnitHint {
  unit: UnitDef;
  /**
   * strong  the name states a unit, by parentheses or an unmistakable symbol
   * weak    the suffix matches a unit but is commonly an abbreviation instead
   */
  strength: 'strong' | 'weak';
  /** Why the hint is weak. Empty string when it is strong. */
  caution: string;
}

/**
 * The unit a column name suggests, from a final suffix such as body_mass_g,
 * rt_ms or length (mm), with how much weight it deserves.
 *
 * Returns null when the name carries no recognisable unit, and also when a
 * one-character suffix follows a statistical stem, because `sd_m` and `n_s`
 * are ordinary names in clinical and survey data and treating them as units
 * means telling the user their own unit declaration is wrong.
 *
 * A short suffix is strong again when the stem names a quantity of the unit's
 * own dimension: `body_mass_g`, `duration_s`, `age_d`.
 */
export function columnNameUnitHint(name: string): ColumnUnitHint | null {
  const paren = /[([]\s*([^()[\]]+?)\s*[)\]]\s*$/.exec(name);
  if (paren) {
    const unit = parseUnit(paren[1]!);
    return unit ? { unit, strength: 'strong', caution: '' } : null;
  }
  const parts = name.split(/[_\s.-]+/);
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1]!;
  const unit = parseUnit(last);
  if (!unit) return null;
  const short = unit.symbol.length === 1;
  const ambiguous = AMBIGUOUS_SYMBOLS.has(unit.symbol.toLowerCase());
  if (!short && !ambiguous) return { unit, strength: 'strong', caution: '' };
  const stem = parts[parts.length - 2]!.toLowerCase();
  if (STATISTICAL_STEMS.has(stem)) return null;
  // The stem names the quantity and it is the unit's own dimension, so the
  // suffix cannot be anything else.
  if (QUANTITY_STEMS[stem] === unit.dimension) return { unit, strength: 'strong', caution: '' };
  return {
    unit,
    strength: 'weak',
    caution: short
      ? `"${last}" is one character, which is as often an abbreviation as a unit`
      : `"${last}" is as often an abbreviation as a unit`,
  };
}

/**
 * The unit a column name suggests, ignoring how confident the match is.
 * Kept for callers that only need the unit; prefer `columnNameUnitHint`.
 */
export function unitFromColumnName(name: string): UnitDef | null {
  return columnNameUnitHint(name)?.unit ?? null;
}

export interface UnitResolution {
  /** Unit of the numbers as they are in the file ('' if not stated). */
  fileUnit: string;
  /** Unit the values are shown in. Equal to fileUnit unless converting. */
  displayUnit: string;
  /** Multiply file values by this to get displayed values. */
  factor: number;
}

/**
 * Work out how values are shown. Refuses (returns an error string) when a
 * display unit is requested that cannot be reached from the file unit by an
 * exact conversion, because showing it would relabel numbers without
 * converting them.
 */
export function resolveUnits(fileUnit: string, displayUnit: string | undefined): UnitResolution | string {
  const file = fileUnit.trim();
  const display = displayUnit?.trim() || file;
  if (canonicalUnit(display) === canonicalUnit(file)) return { fileUnit: file, displayUnit: display, factor: 1 };
  const factor = conversionFactor(file, display);
  if (factor === null) {
    return file
      ? `Values in ${file} cannot be shown in ${display}: there is no exact conversion between them.`
      : `Values cannot be shown in ${display} because the unit of the numbers in the file has not been stated.`;
  }
  return { fileUnit: file, displayUnit: canonicalUnit(display), factor };
}

/** Human readable factor, such as "× 0.001" or "× 1,000". */
export function describeFactor(factor: number): string {
  if (factor >= 1) return `× ${Number(factor.toPrecision(12)).toLocaleString('en-US', { maximumFractionDigits: 10 })}`;
  return `× ${Number(factor.toPrecision(12))}`;
}
