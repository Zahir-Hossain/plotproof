// Generate PlotProof's synthetic example datasets.
//
// These datasets are SYNTHETIC. They were designed to exhibit specific
// properties (missing months, a reporting spike, skewed small groups) so that
// each check has a clear worked example. They do not describe any real clinic,
// experiment or person.
//
// The output is deterministic: a seeded generator produces byte identical CSV
// files on every run. tests/core/samples.test.ts verifies this.
//
// Run from the repository root:  node scripts/generate-samples.mjs

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Mulberry32: a small, well known 32 bit seeded generator. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal by Box–Muller. */
function normal(rand) {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function clinicVisits() {
  const rand = mulberry32(20190101);
  const lines = ['month,visits'];
  const absent = new Set(['2020-04', '2020-05', '2020-06']);
  let t = 0;
  for (let year = 2019; year <= 2024; year++) {
    for (let month = 1; month <= 12; month++, t++) {
      const key = `${year}-${String(month).padStart(2, '0')}`;
      const seasonal = 70 * Math.sin((2 * Math.PI * (month - 1)) / 12 + 0.6);
      let visits = 1180 + 2.2 * t + seasonal + 22 * normal(rand);
      if (absent.has(key)) continue; // rows absent from the file: an implicit gap
      if (key === '2022-09') {
        lines.push(`${key},`); // row present, value empty: an explicit gap
        continue;
      }
      if (key === '2023-03') visits *= 1.85; // backlog entered in one month: a spike
      lines.push(`${key},${Math.round(visits)}`);
    }
  }
  return lines.join('\n') + '\n';
}

export function reactionTimes() {
  const rand = mulberry32(5150);
  const lines = ['participant,condition,rt_ms'];
  const design = [
    ['No load', 12, 405],
    ['Low load', 10, 425],
    ['Medium load', 11, 440],
    ['High load', 8, 460],
  ];
  let p = 1;
  for (const [condition, n, medianMs] of design) {
    for (let i = 0; i < n; i++, p++) {
      let rt = medianMs * Math.exp(0.18 * normal(rand));
      // One participant in this condition was interrupted during the task.
      if (condition === 'Low load' && i === 6) rt = 1380;
      lines.push(`P${String(p).padStart(2, '0')},${condition},${Math.round(rt)}`);
    }
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(root, 'data/samples/clinic-visits.csv'), clinicVisits());
  writeFileSync(join(root, 'data/samples/reaction-times.csv'), reactionTimes());
  console.log('wrote data/samples/clinic-visits.csv and data/samples/reaction-times.csv');
}
