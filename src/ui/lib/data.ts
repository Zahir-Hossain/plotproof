import { LIMITS, parseCsv } from '../../core/csv';
import type { DataIssue, Dataset, VariableMeta } from '../../core/types';
import type { Sample } from '../../app/samples';

export interface LoadedData {
  dataset: Dataset;
  fileName: string;
  sha256: string;
  provenance: 'real' | 'synthetic' | 'uploaded';
  source: string;
  license?: string;
  citation?: string;
  sampleId?: string;
  meta: Record<string, VariableMeta>;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function defaultMeta(dataset: Dataset): Record<string, VariableMeta> {
  return Object.fromEntries(
    dataset.columns.map((c) => [c.name, { label: c.name, unit: '', measurement: 'unknown' as const, unitSource: 'none' as const }]),
  );
}

export async function loadSample(sample: Sample): Promise<{ loaded: LoadedData | null; issues: DataIssue[] }> {
  const { dataset, issues } = parseCsv(sample.csv, sample.file);
  if (!dataset) return { loaded: null, issues };
  // Units in the sample metadata come from the dataset's documentation.
  const documented = Object.fromEntries(
    Object.entries(sample.columns).map(([k, v]) => [k, { ...v, unitSource: v.unit ? ('documented' as const) : ('none' as const) }]),
  );
  const meta = { ...defaultMeta(dataset), ...documented };
  return {
    loaded: {
      dataset,
      fileName: sample.file,
      sha256: await sha256Hex(new TextEncoder().encode(sample.csv)),
      provenance: sample.provenance,
      source: sample.source,
      license: sample.license,
      ...(sample.citation ? { citation: sample.citation } : {}),
      sampleId: sample.id,
      meta,
    },
    issues,
  };
}

const ACCEPTED = /\.(csv|tsv|txt)$/i;

/** Read a user's file entirely in the browser. Nothing is sent anywhere. */
export async function loadFile(file: File): Promise<{ loaded: LoadedData | null; issues: DataIssue[] }> {
  if (!ACCEPTED.test(file.name)) {
    return {
      loaded: null,
      issues: [{ level: 'error', code: 'type', message: `"${file.name}" is not a CSV file. Export your table as CSV (comma separated values) and try again.` }],
    };
  }
  if (file.size > LIMITS.maxCharacters) {
    return {
      loaded: null,
      issues: [{ level: 'error', code: 'too-large', message: `"${file.name}" is ${(file.size / 1e6).toFixed(1)} MB; the limit is ${LIMITS.maxCharacters / 1e6} MB.` }],
    };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text: string;
  const extra: DataIssue[] = [];
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Not valid UTF-8: most often a spreadsheet export in Windows-1252.
    text = new TextDecoder('windows-1252').decode(bytes);
    extra.push({ level: 'warning', code: 'encoding', message: 'The file is not UTF-8 and was read as Windows-1252. Check accented characters in names.' });
  }
  const { dataset, issues } = parseCsv(text, file.name);
  if (!dataset) return { loaded: null, issues: [...extra, ...issues] };
  dataset.issues.unshift(...extra);
  return {
    loaded: {
      dataset,
      fileName: file.name,
      sha256: await sha256Hex(bytes),
      provenance: 'uploaded',
      source: 'Uploaded by you; read in this browser only',
      meta: defaultMeta(dataset),
    },
    issues: [...extra, ...issues],
  };
}
