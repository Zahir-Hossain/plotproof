import type { ChartSpec, DataIssue, Measurement } from '../core/types';
import type { LoadedData } from './lib/data';

export type Editing = 'specified' | 'alternative';

export interface AppState {
  screen: 'landing' | 'workspace';
  data: LoadedData | null;
  spec: ChartSpec | null;
  /** The alternative is the specified chart plus this patch. */
  altPatch: Partial<ChartSpec>;
  altLabel: string;
  /** 'auto' follows the top finding; 'chosen' keeps what the user picked. */
  altMode: 'auto' | 'chosen';
  focus: string | null;
  editing: Editing;
  annotations: boolean;
  loadIssues: DataIssue[];
  busy: boolean;
}

export const initialState: AppState = {
  screen: 'landing',
  data: null,
  spec: null,
  altPatch: {},
  altLabel: '',
  altMode: 'auto',
  focus: null,
  editing: 'specified',
  annotations: true,
  loadIssues: [],
  busy: false,
};

export type Action =
  | { type: 'busy' }
  | { type: 'loaded'; data: LoadedData; spec: ChartSpec; issues: DataIssue[] }
  | { type: 'load-failed'; issues: DataIssue[] }
  | { type: 'edit'; patch: Partial<ChartSpec> }
  | { type: 'auto-alternative'; patch: Partial<ChartSpec>; label: string }
  | { type: 'choose-alternative'; patch: Partial<ChartSpec>; label: string; focus?: string }
  | { type: 'focus'; id: string | null }
  | { type: 'editing'; editing: Editing }
  | { type: 'annotations'; on: boolean }
  | { type: 'measurement'; column: string; measurement: Measurement }
  | { type: 'home' };

/** Remove patch keys that the specified chart already has, so the ledger shows real differences only. */
function prune(spec: ChartSpec, patch: Partial<ChartSpec>): Partial<ChartSpec> {
  const out: Partial<ChartSpec> = {};
  for (const [k, v] of Object.entries(patch) as [keyof ChartSpec, ChartSpec[keyof ChartSpec]][]) {
    if (spec[k] !== v) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'busy':
      return { ...state, busy: true, loadIssues: [] };
    case 'loaded':
      return {
        ...state,
        screen: 'workspace',
        data: action.data,
        spec: action.spec,
        altPatch: {},
        altLabel: '',
        altMode: 'auto',
        focus: null,
        editing: 'specified',
        loadIssues: action.issues,
        busy: false,
      };
    case 'load-failed':
      return { ...state, busy: false, loadIssues: action.issues };
    case 'edit': {
      if (!state.spec) return state;
      if (state.editing === 'alternative') {
        const next = prune(state.spec, { ...state.altPatch, ...action.patch });
        return { ...state, altPatch: next, altMode: 'chosen', altLabel: 'Your alternative' };
      }
      const spec = { ...state.spec, ...action.patch };
      return { ...state, spec, altPatch: prune(spec, state.altPatch) };
    }
    case 'auto-alternative':
      if (state.altMode !== 'auto' || !state.spec) return state;
      return { ...state, altPatch: prune(state.spec, action.patch), altLabel: action.label };
    case 'choose-alternative':
      if (!state.spec) return state;
      return {
        ...state,
        altPatch: prune(state.spec, action.patch),
        altLabel: action.label,
        altMode: 'chosen',
        focus: action.focus ?? state.focus,
      };
    case 'focus':
      return { ...state, focus: action.id };
    case 'editing':
      return { ...state, editing: action.editing };
    case 'annotations':
      return { ...state, annotations: action.on };
    case 'measurement': {
      if (!state.data) return state;
      const meta = { ...state.data.meta };
      meta[action.column] = { ...meta[action.column]!, measurement: action.measurement };
      return { ...state, data: { ...state.data, meta } };
    }
    case 'home':
      return { ...state, screen: 'landing', loadIssues: [] };
  }
}
