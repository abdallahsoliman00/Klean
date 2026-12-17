import { useLayoutEffect } from 'react';
import { AUTOSIZE_MS } from '../config';
import { GLIDE, motionOk } from '../lib/motion';

/** Grows a textarea with its text, up to `max` pixels (no limit when omitted). A change of height glides. When the
    textarea's width changes (a resized window, a scrollbar) its text wraps again, so it is measured again then too. */
export function useAutosize(ref: React.RefObject<HTMLTextAreaElement | null>, value: string, max = Infinity) {
  // `value` is a dependency on purpose: the height is measured again whenever the text changes
  // oxlint-disable-next-line react/exhaustive-deps
  useLayoutEffect(() => fit(ref.current, max, true), [ref, value, max]);

  useLayoutEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    let width = ta.clientWidth;
    const observer = new ResizeObserver(() => {
      if (ta.clientWidth === width) return;
      width = ta.clientWidth;
      fit(ta, max, false);
    });
    observer.observe(ta);
    return () => observer.disconnect();
  }, [ref, max]);
}

function fit(ta: HTMLTextAreaElement | null, max: number, glide: boolean) {
  if (!ta) return;
  const was = ta.offsetHeight;
  ta.style.height = 'auto';
  const now = Math.min(ta.scrollHeight, max);
  ta.style.height = now + 'px';
  if (glide && was && was !== now && motionOk()) ta.animate([{ height: was + 'px' }, { height: now + 'px' }], { duration: AUTOSIZE_MS, easing: GLIDE });
}
