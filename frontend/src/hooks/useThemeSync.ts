import { useEffect, useRef } from 'react';
import { DARK_QUERY } from '../config';
import { applyCodeAndFonts, applyTheme, crossFadeTheme } from '../lib/theme';
import { useStore } from '../store';

/** Keeps <html>'s mode, scheme and code-colour attributes, its font variables (and the tab icon) in step with the store and the OS.
    After the first paint, a change of mode or scheme cross-fades. */
export function useThemeSync() {
  const pref = useStore((s) => s.themePref);
  const scheme = useStore((s) => s.scheme);
  const fonts = useStore((s) => s.fonts);
  const codeScheme = useStore((s) => s.codeScheme);
  const painted = useRef(false);
  useEffect(() => applyCodeAndFonts(fonts, codeScheme), [fonts, codeScheme]);
  useEffect(() => {
    (painted.current ? crossFadeTheme : applyTheme)(pref, scheme);
    painted.current = true;
    const mq = matchMedia(DARK_QUERY);
    const onChange = () => crossFadeTheme(pref, scheme);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [pref, scheme]);
}
