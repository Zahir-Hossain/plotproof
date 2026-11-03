import { format as d3format } from 'd3-format';

const integer = d3format(',d');
const oneDecimal = d3format(',.1f');
const twoDecimalsTrim = d3format(',.2~f');
const threeSignificant = d3format('.3~r');
const threeSigWithThousands = d3format(',.3~r');

/**
 * Format a data value for prose: enough precision to be checked, not so much
 * that it implies false accuracy. Uses the true minus sign.
 */
export function formatValue(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (Number.isInteger(v) && a < 1e15) return integer(v);
  if (a >= 1000) return integer(Math.round(v));
  if (a >= 100) return oneDecimal(v);
  if (a >= 1) return twoDecimalsTrim(v);
  if (a === 0) return '0';
  return threeSignificant(v);
}

/** More precise form for the "how it was computed" lines. */
export function formatPrecise(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  const a = Math.abs(v);
  if (Number.isInteger(v) && a < 1e15) return integer(v);
  if (a >= 100) return oneDecimal(v);
  if (a >= 1) return d3format(',.3~f')(v);
  if (a === 0) return '0';
  return d3format('.4~r')(v);
}

/** Ratios and factors: three significant figures. */
export function formatRatio(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  return Math.abs(v) >= 1000 ? threeSigWithThousands(v) : threeSignificant(v);
}

export function formatPercent(fraction: number, digits = 0): string {
  return d3format(`.${digits}%`)(fraction);
}

export function withUnit(text: string, unit: string): string {
  return unit ? `${text} ${unit}` : text;
}

export function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${integer(n)} ${n === 1 ? one : many}`;
}

/** "a, b and c" */
export function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(ms: number, granularity: 'year' | 'month' | 'day'): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  if (granularity === 'year') return String(y);
  if (granularity === 'month') return `${MONTHS[d.getUTCMonth()]} ${y}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${y}`;
}
