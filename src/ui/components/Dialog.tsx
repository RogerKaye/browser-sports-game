import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/** `onClose` adds closing with Escape; leave it out where the user has to choose. */
export function Dialog({ label, wide, onClose, children }: { label: string; wide?: boolean; onClose?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  opener.current ??= document.activeElement;
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    // A child with autoFocus has already taken the focus by now.
    const before = opener.current;
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') close.current?.(); };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-app/80 px-3"
      style={{ paddingTop: 'calc(0.75rem + env(safe-area-inset-top))', paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
    >
      <div
        ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
        className={`max-h-full w-full overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-4 outline-none ${wide ? 'max-w-3xl' : 'max-w-sm'}`}
      >
        {children}
      </div>
    </div>
  );
}
