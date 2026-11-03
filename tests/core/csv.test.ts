import { describe, expect, it } from 'vitest';
import { parseCsv, parseDateCell, parseNumberCell } from '../../src/core/csv';

describe('number cells', () => {
  it('reads plain and scientific numbers', () => {
    expect(parseNumberCell('3.5', false).value).toBe(3.5);
    expect(parseNumberCell(' -1e3 ', false).value).toBe(-1000);
    expect(parseNumberCell('.5', false).value).toBe(0.5);
  });
  it('reads comma thousands only in comma decimal mode off', () => {
    expect(parseNumberCell('1,234,567.5', false)).toEqual({ value: 1234567.5, format: 'thousands' });
    expect(parseNumberCell('1,23', false).value).toBeNull();
  });
  it('reads decimal commas when the file uses semicolons', () => {
    expect(parseNumberCell('3,75', true)).toEqual({ value: 3.75, format: 'decimal-comma' });
    expect(parseNumberCell('1.234,5', true).value).toBe(1234.5);
    expect(parseNumberCell('1.234', true).value).toBe(1234);
  });
  it('rejects units and symbols rather than guessing', () => {
    for (const s of ['12%', '$40', '<5', '12*', '1 000', 'Infinity', 'NaN']) {
      expect(parseNumberCell(s, false).value, s).toBeNull();
    }
  });
});

describe('date cells', () => {
  it('reads ISO dates and months as UTC', () => {
    expect(parseDateCell('2020-02-29')).toEqual({ value: Date.UTC(2020, 1, 29), granularity: 'day' });
    expect(parseDateCell('2021-07')).toEqual({ value: Date.UTC(2021, 6, 1), granularity: 'month' });
  });
  it('rejects impossible dates', () => {
    expect(parseDateCell('2021-02-29').value).toBeNull();
    expect(parseDateCell('2021-13').value).toBeNull();
    expect(parseDateCell('03/04/2021').value).toBeNull();
  });
});

describe('parseCsv validation', () => {
  it('parses a simple file and infers types', () => {
    const { dataset, issues } = parseCsv('group,value,when\na,1,2020-01\nb,2.5,2020-02\n', 'x.csv');
    expect(issues).toEqual([]);
    expect(dataset!.rowCount).toBe(2);
    expect(dataset!.columns.map((c) => c.type)).toEqual(['category', 'number', 'date']);
    expect(dataset!.columns[2]!.dateGranularity).toBe('month');
  });

  it('strips a byte order mark', () => {
    const { dataset } = parseCsv('﻿a,b\nx,1\n', 'bom.csv');
    expect(dataset!.columns[0]!.name).toBe('a');
  });

  it('detects semicolons and decimal commas', () => {
    const { dataset, issues } = parseCsv('land;wert\nA;1,5\nB;2,25\n', 'eu.csv');
    expect(dataset!.delimiter).toBe(';');
    expect(dataset!.columns[1]!.values).toEqual([1.5, 2.25]);
    expect(issues.some((i) => i.code === 'number-format')).toBe(true);
  });

  // Regression: 0.125 in a semicolon file was once read as 125.
  it('keeps dot decimals in semicolon files', () => {
    const { dataset, issues } = parseCsv('g;v\na;0.125\nb;0.250\nc;1.5\n', 'dots.csv');
    expect(dataset!.columns[1]!.values).toEqual([0.125, 0.25, 1.5]);
    expect(issues.filter((i) => i.code.startsWith('number-format'))).toEqual([]);
  });

  it('decides decimal notation per column', () => {
    const text = 'g;eu;us\na;1.234,5;0.5\nb;2,25;1234.75\n';
    const { dataset } = parseCsv(text, 'mixed.csv');
    expect(dataset!.columns[1]!.values).toEqual([1234.5, 2.25]);
    expect(dataset!.columns[2]!.values).toEqual([0.5, 1234.75]);
  });

  it('reads decimal commas in tab separated files', () => {
    const { dataset } = parseCsv('g\tv\na\t3,5\nb\t4,25\n', 'tabs.tsv');
    expect(dataset!.delimiter).toBe('\t');
    expect(dataset!.columns[1]!.values).toEqual([3.5, 4.25]);
  });

  it('warns when dots could be decimals or thousands', () => {
    const { dataset, issues } = parseCsv('g;v\na;1.234\nb;2.500\n', 'ambiguous.csv');
    expect(dataset!.columns[1]!.values).toEqual([1.234, 2.5]);
    expect(issues.find((i) => i.code === 'number-format-ambiguous')!.level).toBe('warning');
  });

  it('counts missing tokens and unparseable entries separately', () => {
    const text = 'g,v\na,1\na,NA\nb,\nb,<5\nc,3\nc,4\nc,5\nd,6\nd,7\nd,8\n';
    const { dataset, issues } = parseCsv(text, 'm.csv');
    const v = dataset!.columns[1]!;
    expect(v.type).toBe('number');
    expect(v.missing).toBe(2);
    expect(v.unparseable).toBe(1);
    expect(v.unparseableRows).toEqual([3]);
    expect(v.unparseableExamples).toEqual(['<5']);
    expect(issues.find((i) => i.code === 'unparseable')!.message).toContain('"<5"');
  });

  it('keeps a mostly text column as categories', () => {
    const { dataset } = parseCsv('id,v\nA1,1\nB2,2\n3,3\n', 'ids.csv');
    expect(dataset!.columns[0]!.type).toBe('category');
  });

  it('renames blank and duplicate headers with a warning', () => {
    const { dataset, issues } = parseCsv('x,,x\n1,2,3\n', 'h.csv');
    expect(dataset!.columns.map((c) => c.name)).toEqual(['x', 'Column 2', 'x (2)']);
    expect(issues.filter((i) => i.level === 'warning').length).toBe(2);
  });

  it('pads short rows and reports them', () => {
    const { dataset, issues } = parseCsv('a,b,c\n1,2,3\n4,5\n6,7,8,9\n', 'r.csv');
    expect(dataset!.rowCount).toBe(3);
    expect(dataset!.columns[2]!.values).toEqual([3, null, 8]);
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(['short-rows', 'long-rows']));
  });

  it('rejects files it cannot chart, with a reason', () => {
    expect(parseCsv('', 'e.csv').issues[0]!.code).toBe('empty');
    expect(parseCsv('a,b\n', 'h.csv').issues.at(-1)!.code).toBe('no-rows');
    expect(parseCsv('only\n1\n2\n', 'one.csv').issues.at(-1)!.code).toBe('one-column');
    expect(parseCsv('a,b\nx,y\nz,w\n', 'text.csv').issues.at(-1)!.code).toBe('no-numbers');
    expect(parseCsv('a,b\n\u0000,1\n', 'bin.csv').issues.at(-1)!.code).toBe('binary');
  });

  it('handles quoted fields with embedded delimiters and newlines', () => {
    const { dataset } = parseCsv('name,v\n"Smith, J.",1\n"line\nbreak",2\n', 'q.csv');
    expect(dataset!.columns[0]!.values).toEqual(['Smith, J.', 'line\nbreak']);
  });
});
