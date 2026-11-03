import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';

const KEY = 'plotproof.theme';

function readStored(): ThemePreference {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/**
 * The viewer's theme choice (remembered in this browser if storage is
 * available), the theme actually shown, and whether the page is printing.
 * Printing always uses the light theme.
 */
export function useAppearance(): {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  mode: 'light' | 'dark';
  printing: boolean;
} {
  const [preference, setPref] = useState<ThemePreference>(readStored);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    const before = () => setPrinting(true);
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  const mode: 'light' | 'dark' = printing ? 'light' : preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;

  useEffect(() => {
    const root = document.documentElement;
    if (printing || preference !== 'system') root.dataset.theme = mode;
    else delete root.dataset.theme;
  }, [mode, preference, printing]);

  const setPreference = (p: ThemePreference) => {
    setPref(p);
    try {
      if (p === 'system') window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, p);
    } catch {
      // Storage can be unavailable (private windows, sandboxed previews); the choice still applies now.
    }
  };

  return { preference, setPreference, mode, printing };
}
