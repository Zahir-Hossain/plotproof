import { useEffect, useRef, useState } from 'react';

export interface ExportItem {
  id: string;
  label: string;
  detail: string;
  run: () => Promise<void> | void;
}

export function ExportMenu({ items }: { items: ExportItem[] }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="export" ref={ref}>
      <button type="button" className="button primary" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        Export
      </button>
      {open && (
        <ul className="export-menu" role="menu">
          {items.map((it) => (
            <li key={it.id} role="none">
              <button
                type="button"
                role="menuitem"
                data-export={it.id}
                onClick={async () => {
                  setOpen(false);
                  try {
                    await it.run();
                    setStatus(`Exported ${it.label.toLowerCase()}.`);
                  } catch (err) {
                    setStatus(`Export failed: ${(err as Error).message}`);
                  }
                }}
              >
                <span>{it.label}</span>
                <small>{it.detail}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      <span className="visually-hidden" role="status">
        {status}
      </span>
    </div>
  );
}
