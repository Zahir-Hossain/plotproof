import { useCallback, useEffect, useReducer } from 'react';
import { suggestSpec } from '../core/spec';
import { sampleById } from '../app/samples';
import { loadFile, loadSample } from './lib/data';
import { initialState, reducer } from './state';
import { Landing } from './components/Landing';
import { Workspace } from './components/Workspace';

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState);

  const openSample = useCallback(async (id: string) => {
    const sample = sampleById(id);
    if (!sample) return;
    dispatch({ type: 'busy' });
    const { loaded, issues } = await loadSample(sample);
    if (loaded) dispatch({ type: 'loaded', data: loaded, spec: sample.spec, issues });
    else dispatch({ type: 'load-failed', issues });
  }, []);

  const openFile = useCallback(async (file: File) => {
    dispatch({ type: 'busy' });
    const { loaded, issues } = await loadFile(file);
    if (loaded) dispatch({ type: 'loaded', data: loaded, spec: suggestSpec(loaded.dataset), issues });
    else dispatch({ type: 'load-failed', issues });
  }, []);

  useEffect(() => {
    document.title = state.screen === 'workspace' && state.data ? `${state.data.fileName} | PlotProof` : 'PlotProof: check a chart against its data';
    window.scrollTo({ top: 0 });
  }, [state.screen, state.data]);

  // Allow ?example=penguins links to open straight into the workspace.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('example');
    if (id) void openSample(id);
  }, [openSample]);

  if (state.screen === 'workspace' && state.data && state.spec) {
    return <Workspace state={state} dispatch={dispatch} />;
  }
  return <Landing onSample={openSample} onFile={openFile} issues={state.loadIssues} busy={state.busy} />;
}
