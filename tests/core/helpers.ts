import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../../src/core/csv';
import { DEFAULT_SPEC } from '../../src/core/spec';
import type { ChartSpec, Dataset, VariableMeta } from '../../src/core/types';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export function loadSample(file: string): Dataset {
  const text = readFileSync(join(ROOT, 'data', 'samples', file), 'utf8');
  const { dataset, issues } = parseCsv(text, file);
  if (!dataset) throw new Error(issues.map((i) => i.message).join('; '));
  return dataset;
}

export function dataset(text: string): Dataset {
  const { dataset: d, issues } = parseCsv(text, 'test.csv');
  if (!d) throw new Error(issues.map((i) => i.message).join('; '));
  return d;
}

export function spec(partial: Partial<ChartSpec> & Pick<ChartSpec, 'x' | 'y'>): ChartSpec {
  return { ...DEFAULT_SPEC, ...partial };
}

export const meta = (label = 'value', unit = '', measurement: VariableMeta['measurement'] = 'ratio'): VariableMeta => ({
  label,
  unit,
  measurement,
});

/** CSV text from group/value pairs. */
export function groupsCsv(groups: Record<string, number[]>): string {
  const lines = ['g,v'];
  for (const [g, vs] of Object.entries(groups)) for (const v of vs) lines.push(`${g},${v}`);
  return lines.join('\n') + '\n';
}
