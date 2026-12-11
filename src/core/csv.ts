import Papa from 'papaparse';
import type { ColumnProfile, ColumnType, DataIssue, Dataset, DateGranularity } from './types';

export const LIMITS = {
  /** Characters of text accepted (roughly bytes for ASCII files). */
  maxCharacters: 25_000_000,
  maxRows: 200_000,
  maxColumns: 500,
} as const;

/** Cell contents read as "no value". Compared after trimming whitespace. */
export const MISSING_TOKENS: ReadonlySet<string> = new Set([
  '',
  'NA',
  'N/A',
  'n/a',
  'na',
  'NaN',
  'nan',
  'null',
  'NULL',
  'Null',
  'None',
  'none',
  '#N/A',
  '..',
  '.',
]);

/**
 * A column is numeric (or a date column) when more than half of its non-missing
 * cells parse as such. The rest are reported as unparseable rather than
 * silently turning the whole column into text, so entries like "<5" stay
 * visible as a finding.
 */
const TYPE_THRESHOLD = 0.5;

const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const COMMA_THOUSANDS = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
/** 3,75 or 1.234,5: a comma that can only be a decimal separator. */
const DECIMAL_COMMA = /^[+-]?\d+(?:\.\d{3})*,\d+$/;
/** 1.234 or 12.500.000: dots that could be thousands separators (first group has no leading zero). */
const DOT_THOUSANDS = /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+$/;

export interface NumberParse {
  value: number | null;
  /** 'thousands' or 'decimal-comma' when a non plain format was interpreted. */
  format: 'plain' | 'thousands' | 'decimal-comma' | null;
}

/**
 * Read one cell as a number.
 * decimalComma: the column uses European notation (comma for decimals,
 * dots for thousands). Decided per column by decimalConvention(), never per cell.
 */
export function parseNumberCell(raw: string, decimalComma: boolean): NumberParse {
  const s = raw.trim();
  const fail: NumberParse = { value: null, format: null };
  if (decimalComma) {
    if (/^[+-]?\d+$/.test(s)) return { value: Number(s), format: 'plain' };
    if (DECIMAL_COMMA.test(s) || DOT_THOUSANDS.test(s)) {
      const v = Number(s.replace(/\./g, '').replace(',', '.'));
      return Number.isFinite(v) ? { value: v, format: 'decimal-comma' } : fail;
    }
    return fail;
  }
  if (PLAIN_NUMBER.test(s)) {
    const v = Number(s);
    return Number.isFinite(v) ? { value: v, format: 'plain' } : fail;
  }
  if (COMMA_THOUSANDS.test(s)) {
    const v = Number(s.replace(/,/g, ''));
    return Number.isFinite(v) ? { value: v, format: 'thousands' } : fail;
  }
  return fail;
}

export interface DecimalConvention {
  decimalComma: boolean;
  /** Cells such as 1.234 that could be read either way, when no other cell settles it. */
  ambiguous: number;
}

/**
 * Decide, for one column of a file not separated by commas, whether commas are
 * decimal separators. A cell like 3,75 settles it one way and a cell like
 * 0.125 or 2.5 the other. If nothing settles it, dots are read as decimal
 * points and the ambiguous cells are counted so the user can be warned.
 */
export function decimalConvention(cells: readonly string[]): DecimalConvention {
  let commaCells = 0;
  let dotCells = 0;
  let ambiguous = 0;
  for (const raw of cells) {
    const s = raw.trim();
    if (DECIMAL_COMMA.test(s)) commaCells++;
    else if (DOT_THOUSANDS.test(s)) ambiguous++;
    else if (PLAIN_NUMBER.test(s) && s.includes('.')) dotCells++;
  }
  if (commaCells > 0 && dotCells === 0) return { decimalComma: true, ambiguous: 0 };
  return { decimalComma: false, ambiguous: commaCells === 0 && dotCells === 0 ? ambiguous : 0 };
}

const ISO_DATE = /^(\d{4})[-/](\d{2})(?:[-/](\d{2}))?$/;

export interface DateParse {
  value: number | null;
  granularity: DateGranularity | null;
}

/** ISO style dates only (YYYY-MM-DD, YYYY-MM, with - or /). Returns UTC epoch ms. */
export function parseDateCell(raw: string): DateParse {
  const m = ISO_DATE.exec(raw.trim());
  if (!m) return { value: null, granularity: null };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = m[3] === undefined ? 1 : Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return { value: null, granularity: null };
  const t = Date.UTC(year, month - 1, day);
  const d = new Date(t);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return { value: null, granularity: null };
  }
  return { value: t, granularity: m[3] === undefined ? 'month' : 'day' };
}

function isMissing(raw: string): boolean {
  return MISSING_TOKENS.has(raw.trim());
}

function profileColumn(name: string, index: number, cells: string[], commaFree: boolean): ColumnProfile {
  const convention = commaFree ? decimalConvention(cells) : { decimalComma: false, ambiguous: 0 };
  const decimalComma = convention.decimalComma;
  let missing = 0;
  let numberCount = 0;
  let dateCount = 0;
  const formats = new Set<string>();
  for (const c of cells) {
    if (isMissing(c)) {
      missing++;
      continue;
    }
    const n = parseNumberCell(c, decimalComma);
    if (n.value !== null) {
      numberCount++;
      if (n.format && n.format !== 'plain') formats.add(n.format);
    }
    if (parseDateCell(c).value !== null) dateCount++;
  }
  const present = cells.length - missing;
  let type: ColumnType = 'category';
  if (present > 0 && numberCount / present > TYPE_THRESHOLD) type = 'number';
  else if (present > 0 && dateCount / present > TYPE_THRESHOLD) type = 'date';

  const values: (number | string | null)[] = [];
  const unparseableExamples: string[] = [];
  const unparseableRows: number[] = [];
  let unparseable = 0;
  let granularity: DateGranularity | undefined;
  cells.forEach((c, row) => {
    if (isMissing(c)) {
      values.push(null);
      return;
    }
    if (type === 'number') {
      const v = parseNumberCell(c, decimalComma).value;
      if (v === null) {
        unparseable++;
        unparseableRows.push(row);
        if (unparseableExamples.length < 5 && !unparseableExamples.includes(c.trim())) unparseableExamples.push(c.trim());
      }
      values.push(v);
    } else if (type === 'date') {
      const d = parseDateCell(c);
      if (d.value === null) {
        unparseable++;
        unparseableRows.push(row);
        if (unparseableExamples.length < 5 && !unparseableExamples.includes(c.trim())) unparseableExamples.push(c.trim());
      } else if (d.granularity === 'day' || granularity === undefined) {
        granularity = d.granularity ?? undefined;
      }
      values.push(d.value);
    } else {
      values.push(c.trim());
    }
  });
  const distinct = new Set(values.filter((v) => v !== null)).size;
  const profile: ColumnProfile = {
    name,
    index,
    type,
    values,
    missing,
    unparseable,
    unparseableExamples,
    unparseableRows,
    distinct,
  };
  if (granularity) profile.dateGranularity = granularity;
  if (type === 'number' && formats.size > 0) {
    profile.numberFormatNote = formats.has('decimal-comma')
      ? 'Commas were read as decimal separators and dots as thousands separators.'
      : 'Commas were read as thousands separators.';
  }
  if (type === 'number' && convention.ambiguous > 0) {
    profile.numberFormatNote = `${convention.ambiguous} ${convention.ambiguous === 1 ? 'value such as' : 'values such as'} "${cells.find((c) => /\./.test(c.trim()))?.trim() ?? ''}" could use a dot for decimals or for thousands. They were read with the dot as a decimal point. If the file uses European notation, check these values.`;
  }
  return profile;
}

export interface ParseResult {
  dataset: Dataset | null;
  issues: DataIssue[];
}

/**
 * Parse and validate CSV text. The first row must be a header. Problems that
 * make charting impossible are returned as errors with no dataset; everything
 * else is a warning or info attached to the dataset.
 */
export function parseCsv(text: string, name: string): ParseResult {
  const issues: DataIssue[] = [];
  const fail = (code: string, message: string): ParseResult => ({
    dataset: null,
    issues: [...issues, { level: 'error', code, message }],
  });

  if (text.length > LIMITS.maxCharacters) {
    return fail('too-large', `The file is larger than ${LIMITS.maxCharacters / 1_000_000} MB of text. Reduce it to the columns and rows you want to chart.`);
  }
  if (text.includes('\u0000')) {
    return fail('binary', 'This file contains binary data. Export it from your spreadsheet as CSV (comma separated values) and try again.');
  }
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  if (body.trim().length === 0) return fail('empty', 'The file is empty.');

  const parsed = Papa.parse<string[]>(body, {
    header: false,
    dynamicTyping: false,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t', '|'],
  });
  const delimiter = parsed.meta.delimiter || ',';
  const rows = parsed.data;
  for (const e of parsed.errors.slice(0, 5)) {
    if (e.code === 'UndetectableDelimiter') continue; // single column files are handled below
    issues.push({
      level: 'warning',
      code: `csv-${e.code}`,
      message: e.row !== undefined ? `Line ${e.row + 2}: ${e.message}.` : `${e.message}.`,
    });
  }

  if (rows.length < 2) return fail('no-rows', 'The file needs a header row and at least one row of data.');
  const header = rows[0]!.map((h) => h.trim());
  if (header.length < 2) {
    return fail('one-column', 'Only one column was found. PlotProof needs at least two columns (for example a category and a value). Check that the file uses commas, semicolons, tabs or pipes between values.');
  }
  if (header.length > LIMITS.maxColumns) return fail('too-many-columns', `The file has ${header.length} columns; the limit is ${LIMITS.maxColumns}.`);
  const dataRows = rows.slice(1);
  if (dataRows.length > LIMITS.maxRows) return fail('too-many-rows', `The file has ${dataRows.length.toLocaleString('en-US')} rows; the limit is ${LIMITS.maxRows.toLocaleString('en-US')}.`);

  // Header names: fill blanks, make duplicates unique. The replacement name
  // has to be checked for a clash of its own — a file with headers
  // `v (2), v, v` would otherwise end up with two columns called `v (2)`, and
  // every later lookup by name would silently resolve to the first of them.
  const used = new Set<string>();
  const names = header.map((h, i) => {
    let base = h;
    if (base === '') {
      base = `Column ${i + 1}`;
      issues.push({ level: 'warning', code: 'blank-header', message: `Column ${i + 1} has no name; it is called "${base}".` });
    }
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let n = 2;
    while (used.has(`${base} (${n})`)) n++;
    const renamed = `${base} (${n})`;
    used.add(renamed);
    issues.push({ level: 'warning', code: 'duplicate-header', message: `Column ${i + 1} repeats the name "${base}"; it is called "${renamed}".` });
    return renamed;
  });

  // Ragged rows: pad short rows with missing cells, ignore extra cells.
  const width = names.length;
  const shortLines: number[] = [];
  const longLines: number[] = [];
  const grid = dataRows.map((r, i) => {
    if (r.length < width) shortLines.push(i + 2);
    if (r.length > width) longLines.push(i + 2);
    return Array.from({ length: width }, (_, j) => r[j] ?? '');
  });
  const describeLines = (lines: number[]) =>
    lines.slice(0, 5).join(', ') + (lines.length > 5 ? ` and ${lines.length - 5} more` : '');
  if (shortLines.length > 0) {
    issues.push({ level: 'warning', code: 'short-rows', message: `${shortLines.length} row${shortLines.length === 1 ? ' has' : 's have'} fewer cells than the header (line ${describeLines(shortLines)}). The missing cells are treated as empty.` });
  }
  if (longLines.length > 0) {
    issues.push({ level: 'warning', code: 'long-rows', message: `${longLines.length} row${longLines.length === 1 ? ' has' : 's have'} more cells than the header (line ${describeLines(longLines)}). The extra cells are ignored.` });
  }

  // In files not separated by commas (semicolons, tabs, pipes) a comma inside a
  // cell may be a decimal separator; that is decided per column.
  const commaFree = delimiter !== ',';
  const columns = names.map((n, j) => profileColumn(n, j, grid.map((r) => r[j]!), commaFree));
  const decimalComma = columns.some((c) => c.numberFormatNote?.startsWith('Commas were read as decimal'));

  if (!columns.some((c) => c.type === 'number')) {
    return fail('no-numbers', 'No column contains numbers, so there is nothing to put on a value axis. Check for units or symbols inside the cells (for example "12%" or "$40").');
  }
  for (const c of columns) {
    if (c.numberFormatNote) {
      const ambiguous = c.numberFormatNote.includes('could use a dot');
      issues.push({ level: ambiguous ? 'warning' : 'info', code: ambiguous ? 'number-format-ambiguous' : 'number-format', message: `${c.name}: ${c.numberFormatNote}` });
    }
    if (c.unparseable > 0) {
      issues.push({
        level: 'warning',
        code: 'unparseable',
        message: `${c.name}: ${c.unparseable} ${c.unparseable === 1 ? 'entry is' : 'entries are'} not ${c.type === 'date' ? 'a date' : 'a number'} (for example "${c.unparseableExamples[0]}") and ${c.unparseable === 1 ? 'is' : 'are'} treated as missing.`,
      });
    }
  }

  return {
    dataset: { name, rowCount: grid.length, columns, issues, delimiter, decimalComma },
    issues,
  };
}
