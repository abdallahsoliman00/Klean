import { useLayoutEffect, useRef } from 'react';
import { COMPOSER_GLIDE_MS } from '../config';
import { GLIDE } from '../lib/motion';
import { useStore } from '../store';
import { emptyChat } from '../store/selectors';
import { useOnFirstSend } from './useOnFirstSend';

/** Moves the composer's box from the middle of a new chat down to its dock when the first message is sent.
    Any other way of leaving the empty chat, such as opening another one, puts it there at once. */
export function useComposerGlide(box: React.RefObject<HTMLElement | null>) {
  const empty = useStore(emptyChat);
  const from = useRef<DOMRect | null>(null);

  useOnFirstSend(() => {
    from.current = box.current?.getBoundingClientRect() ?? null;
  });

  useLayoutEffect(() => {
    const el = box.current;
    const start = from.current;
    from.current = null;
    if (empty || !el || !start) return;
    const end = el.getBoundingClientRect();
    const timing = { duration: COMPOSER_GLIDE_MS, easing: GLIDE };
    const glides = [
      el.animate([{ width: `${start.width}px`, height: `${start.height}px` }, { width: `${end.width}px`, height: `${end.height}px` }], timing),
      // the whole composer travels, so the hint stays under the box; the box is anchored by its bottom edge
      el.parentElement!.animate([{ transform: `translateY(${start.bottom - end.bottom}px)` }, { transform: 'none' }], timing),
    ];
    return () => glides.forEach((g) => g.cancel());
  }, [empty, box]);
}
