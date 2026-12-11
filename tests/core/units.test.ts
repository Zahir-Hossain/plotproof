import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { analyze } from '../../src/core/analyze';
import { parseCsv } from '../../src/core/csv';
import { buildReport, reportToMarkdown } from '../../src/core/report';
import { restoreFromReport } from '../../src/core/restore';
import { SAMPLES } from '../../src/app/samples';
import {
  compatibleUnits,
  conversionFactor,
  parseUnit,
  resolveUnits,
  unitFromColumnName,
  columnNameUnitHint,
} from '../../src/core/units';
import type { ChartSpec, VariableMeta } from '../../src/core/types';

describe('unit registry', () => {
  it('uses exact defined factors', () => {
    expect(conversionFactor('g', 'kg')).toBeCloseTo(0.001, 15);
    expect(conversionFactor('kg', 'g')).toBe(1000);
    expect(conversionFactor('lb', 'g')).toBe(453.59237);
    expect(conversionFactor('in', 'mm')).toBeCloseTo(25.4, 12);
    expect(conversionFactor('h', 'min')).toBe(60);
    expect(conversionFactor('ms', 's')).toBeCloseTo(0.001, 15);
    expect(conversionFactor('mL', 'L')).toBeCloseTo(0.001, 15);
  });

  it('refuses conversions between dimensions, unknown units and temperatures', () => {
    expect(conversionFactor('g', 'mm')).toBeNull();
    expect(conversionFactor('g', 'furlongs')).toBeNull();
    expect(conversionFactor('°C', 'K')).toBeNull();
    expect(conversionFactor('°C', '°F')).toBeNull();
  });

  it('accepts common spellings', () => {
    expect(parseUnit('ug')!.symbol).toBe('µg');
    expect(parseUnit(' ml ')!.symbol).toBe('mL');
    expect(parseUnit('hrs')!.symbol).toBe('h');
    expect(parseUnit('KG')).toBeNull(); // case matters: no guessing
  });

  it('round trips any conversion within a dimension (property)', () => {
    const masses = compatibleUnits('g').map((u) => u.symbol);
    fc.assert(
      fc.property(fc.constantFrom(...masses), fc.constantFrom(...masses), fc.double({ min: 1e-6, max: 1e6, noNaN: true }), (a, b, v) => {
        const there = v * conversionFactor(a, b)!;
        const back = there * conversionFactor(b, a)!;
        expect(Math.abs(back - v)).toBeLessThanOrEqual(1e-12 * v);
      }),
    );
  });

  it('reads units from column names', () => {
    expect(unitFromColumnName('body_mass_g')!.symbol).toBe('g');
    expect(unitFromColumnName('rt_ms')!.symbol).toBe('ms');
    expect(unitFromColumnName('Length (mm)')!.symbol).toBe('mm');
    expect(unitFromColumnName('visits')).toBeNull();
    expect(unitFromColumnName('species')).toBeNull();
    expect(unitFromColumnName('price_usd')).toBeNull();
  });

  // In clinical and survey data sd_m is a standard deviation for males, n_s a
  // count, count_g a count by group and total_t a total. Reading the last
  // character as a unit turned each of those into an accusation that the
  // user's own unit declaration contradicted their data.
  it('does not read a unit from a one-character suffix after a statistical stem', () => {
    for (const name of ['sd_m', 'n_s', 'count_g', 'total_t', 'mean_t', 'sum_h', 'n_g', 'max_d']) {
      expect(columnNameUnitHint(name), name).toBeNull();
    }
  });

  it('keeps a one-character suffix strong when the stem names the same quantity', () => {
    // body_mass_g is the documented motivating example and must not be weakened.
    for (const [name, symbol] of [['body_mass_g', 'g'], ['duration_s', 's'], ['age_d', 'd'], ['height_m', 'm']] as const) {
      const h = columnNameUnitHint(name)!;
      expect(h.unit.symbol, name).toBe(symbol);
      expect(h.strength, name).toBe('strong');
    }
  });

  it('is weak when a short suffix follows a stem that names no quantity', () => {
    for (const name of ['male_m', 'score_m', 'size_L']) {
      const h = columnNameUnitHint(name)!;
      expect(h.strength, name).toBe('weak');
      expect(h.caution, name).toContain('abbreviation');
    }
  });

  it('treats a suffix that is usually an abbreviation as weak however long it is', () => {
    expect(columnNameUnitHint('rate_min')!.strength).toBe('weak');
    expect(columnNameUnitHint('bucket_h')!.strength).toBe('weak');
  });

  it('keeps an unmistakable suffix strong', () => {
    for (const name of ['rt_ms', 'time_ms', 'height_cm', 'mass_kg', 'weight_lb', 'Length (mm)']) {
      expect(columnNameUnitHint(name)!.strength, name).toBe('strong');
    }
  });

  it('never shows a unit that is not an exact conversion of the file unit', () => {
    expect(resolveUnits('g', 'kg')).toMatchObject({ factor: 0.001, displayUnit: 'kg' });
    expect(resolveUnits('g', undefined)).toMatchObject({ factor: 1, displayUnit: 'g' });
    expect(typeof resolveUnits('g', 'mm')).toBe('string');
    expect(typeof resolveUnits('', 'kg')).toBe('string');
    expect(typeof resolveUnits('visits', 'kg')).toBe('string');
  });
});

describe('converting values is not relabelling them', () => {
  const s = SAMPLES.find((x) => x.id === 'penguins')!;
  const { dataset } = parseCsv(s.csv, s.file);
  const grams: VariableMeta = { label: 'Body mass', unit: 'g', measurement: 'ratio', unitSource: 'documented' };
  const kilos: VariableMeta = { ...grams, displayUnit: 'kg' };
  const specG = s.spec; // axis from 3,500 g
  const specKg: ChartSpec = { ...s.spec, yMin: 3.5 }; // the same axis, converted

  const inGrams = analyze(dataset!, specG, { y: grams, xLabel: 'Species' });
  const inKilos = analyze(dataset!, specKg, { y: kilos, xLabel: 'Species' });

  it('scales every value by the exact factor', () => {
    inGrams.model.marks.forEach((m, i) => {
      const k = inKilos.model.marks[i]!;
      expect(k.value).toBeCloseTo(m.value / 1000, 12);
      expect(k.stats.ciLower!).toBeCloseTo(m.stats.ciLower! / 1000, 12);
    });
    expect(inKilos.model.yDomain[0]).toBeCloseTo(3.5, 12);
  });

  it('leaves every finding and ratio unchanged (metamorphic)', () => {
    const ids = (a: typeof inGrams) => a.findings.filter((f) => f.id !== 'unit-conversion').map((f) => `${f.id}:${f.kind}`);
    expect(ids(inKilos)).toEqual(ids(inGrams));
    const lf = (a: typeof inGrams) => a.findings.find((f) => f.id === 'bar-proportion')!.values.lieFactor as number;
    expect(lf(inKilos)).toBeCloseTo(lf(inGrams), 9);
  });

  it('speaks in the converted unit and says that it converted', () => {
    expect(inKilos.findings.find((f) => f.id === 'bar-proportion')!.title).toBe('Bars start at 3.5 kg, not zero');
    const note = inKilos.findings.find((f) => f.id === 'unit-conversion')!;
    expect(note.kind).toBe('note');
    expect(note.values).toMatchObject({ fileUnit: 'g', displayUnit: 'kg' });
    expect(inGrams.findings.some((f) => f.id === 'unit-conversion')).toBe(false);
  });

  it('refuses to show a unit it cannot reach', () => {
    expect(() => analyze(dataset!, specG, { y: { ...grams, displayUnit: 'mm' }, xLabel: 'Species' })).toThrow(/no exact conversion/);
  });

  it('flags a relabel that contradicts the column name', () => {
    const relabelled = analyze(dataset!, specG, { y: { ...grams, unit: 'kg', unitSource: 'declared' }, xLabel: 'Species' });
    const f = relabelled.findings.find((x) => x.id === 'unit-name-mismatch')!;
    expect(f.kind).toBe('consider');
    expect(f.observed).toContain('1,000 times too large');
    expect(inGrams.findings.some((x) => x.id === 'unit-name-mismatch')).toBe(false);
  });

  it('records file unit, display unit and factor in the report', () => {
    const r = buildReport({
      toolVersion: 'test',
      generatedAt: '2026-01-01T00:00:00.000Z',
      dataset: { name: s.file, source: s.source, sha256: 'aaa', rows: dataset!.rowCount, columns: [], issues: [] },
      y: kilos,
      xLabel: 'Species',
      specified: { spec: specKg, analysis: inKilos },
      alternative: { spec: { ...specKg, yMin: null }, analysis: analyze(dataset!, { ...specKg, yMin: null }, { y: kilos, xLabel: 'Species' }), label: 'Start the axis at zero' },
    });
    expect(r.units).toEqual({ file: 'g', display: 'kg', factor: 0.001, source: 'documented' });
    const md = reportToMarkdown(r);
    expect(md).toContain('Unit of the numbers in the file: g (from the dataset\'s documentation); shown in kg, every value × 0.001');
    expect(md).toContain('Axis as specified: 3.5 to 6 kg');

    // Restoring onto the same documented file keeps the conversion.
    const back = restoreFromReport(JSON.parse(JSON.stringify(r)), dataset!, 'aaa', { body_mass_g: grams });
    expect(back.ok && back.state.y).toMatchObject({ unit: 'g', displayUnit: 'kg' });
    expect(back.ok && back.state.spec.yMin).toBe(3.5);
  });

  it('does not let a report relabel a documented unit', () => {
    const r = buildReport({
      toolVersion: 'test',
      generatedAt: '2026-01-01T00:00:00.000Z',
      dataset: { name: s.file, source: s.source, sha256: 'aaa', rows: dataset!.rowCount, columns: [], issues: [] },
      y: { ...grams, unit: 'kg', unitSource: 'declared' },
      xLabel: 'Species',
      specified: { spec: specG, analysis: inGrams },
      alternative: { spec: specG, analysis: inGrams, label: 'Same' },
    });
    const back = restoreFromReport(JSON.parse(JSON.stringify(r)), dataset!, 'aaa', { body_mass_g: grams });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.state.y.unit).toBe('g');
    expect(back.state.warnings.join(' ')).toContain('g was kept; the relabelling in the report was not applied');
    // The sentence may not deny a conversion: none was applied here, and when
    // one is (a display unit in the report) it is reported separately.
    expect(back.state.warnings.join(' ')).not.toContain('no value was converted');
  });
});
