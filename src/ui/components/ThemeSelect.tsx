import { useId } from 'react';
import type { ThemePreference } from '../lib/appearance';

export function ThemeSelect({ value, onChange }: { value: ThemePreference; onChange: (v: ThemePreference) => void }) {
  const id = useId();
  return (
    <span className="theme-select">
      <label htmlFor={id}>Theme</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as ThemePreference)}>
        <option value="system">Match the system</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </span>
  );
}
