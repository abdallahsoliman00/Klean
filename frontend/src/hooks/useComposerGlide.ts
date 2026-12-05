import { useLayoutEffect, useRef } from 'react';
import { COMPOSER_GLIDE } from '../config';
import { useStore } from '../store';
import { emptyChat } from '../store/selectors';
import { useOnFirstSend } from './useOnFirstSend';

/** Moves the composer's box from the middle of a new chat down to the bottom when the first message is sent.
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
    const { ms, at, grow, lift, swell, settle } = COMPOSER_GLIDE;
    const end = el.getBoundingClientRect();
    // the box is anchored by its bottom edge, so that is what the offset is measured from
    const drop = start.bottom - end.bottom;
    /** Runs one part of the move: where it starts, the top of the swell, and where it ends. */
    const run = (target: Element, first: Keyframe, top: Keyframe, last: Keyframe) =>
      target.animate([{ ...first, easing: swell }, { ...top, offset: at, easing: settle }, last], ms);
    const size = (width: number, height: number) => ({ width: `${width}px`, height: `${height}px` });
    const shift = (y: number) => ({ transform: `translateY(${y}px)` });
    const glides = [
      run(el, size(start.width, start.height), size(start.width * grow.width, start.height * grow.height), size(end.width, end.height)),
      // the whole composer travels, so the hint stays under the box
      run(el.parentElement!, shift(drop), shift(drop - lift), shift(0)),
    ];
    return () => glides.forEach((g) => g.cancel());
  }, [empty, box]);
}
