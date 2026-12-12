import { useLayoutEffect, useRef } from 'react';
import { REORDER_GLIDE_MS } from '../config';
import { GLIDE, motionOk } from '../lib/motion';

/** When `trigger` changes, the container's rows (marked with data-flip="<id>") glide from where they were to where
    they are now; rows that were not there before fade in. Any other redraw moves them at once. */
export function useReorderGlide(ref: React.RefObject<HTMLElement | null>, trigger: string) {
  const last = useRef<{ trigger: string; tops: Map<string, number> } | null>(null);
  // runs after every redraw, so the positions it compares against are always the latest
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const rows = [...box.querySelectorAll<HTMLElement>('[data-flip]')];
    const tops = new Map(rows.map((r) => [r.dataset.flip!, r.offsetTop]));
    const before = last.current;
    last.current = { trigger, tops };
    if (!before || before.trigger === trigger || !motionOk()) return;
    const timing = { duration: REORDER_GLIDE_MS, easing: GLIDE };
    for (const r of rows) {
      const was = before.tops.get(r.dataset.flip!);
      const shift = was === undefined ? 0 : was - tops.get(r.dataset.flip!)!;
      if (was === undefined) r.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      else if (shift) r.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], timing);
    }
  });
}
