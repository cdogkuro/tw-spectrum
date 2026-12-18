import { useEffect, useState } from 'react';

/**
 * Tracks whether the document root currently has the Tailwind `.dark` class enabled.
 * Allows interactive chart components to synchronize SVG/Recharts/Canvas axis and grid
 * palettes immediately when the user toggles Light/Dark mode.
 */
export function useIsDarkMode(explicitIsDark?: boolean): boolean {
  const [domDark, setDomDark] = useState<boolean>(() => {
    if (typeof explicitIsDark === 'boolean') return explicitIsDark;
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  useEffect(() => {
    if (typeof explicitIsDark === 'boolean') {
      setDomDark(explicitIsDark);
      return;
    }
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const sync = () => setDomDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [explicitIsDark]);

  return typeof explicitIsDark === 'boolean' ? explicitIsDark : domDark;
}
