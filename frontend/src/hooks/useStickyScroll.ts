import { useCallback, useEffect, useRef, useState } from 'react';
import { SCROLL_GLIDE_MAX_MS, STICK_TO_BOTTOM_PX } from '../config';
import { motionOk } from '../lib/motion';

/** Follows the bottom of a scroller while the user is there; scrolling up stops following and
    offers "Latest". While a smooth scroll to the bottom is on its way, following keeps it smooth. */
export function useStickyScroll(scroller: React.RefObject<HTMLElement | null>) {
  const stick = useRef(true);
  /** A smooth scroll to the bottom is under way: the scroll events it fires don't mean the user left the bottom. */
  const gliding = useRef(false);
  const glideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [awayFromBottom, setAway] = useState(false);

  const toBottom = useCallback(
    (smooth = false) => {
      const el = scroller.current;
      if (!el) return;
      const glide = smooth && motionOk();
      if (glide) {
        gliding.current = true;
        // scrollend ends the glide; this is for browsers without it
        clearTimeout(glideTimer.current);
        glideTimer.current = setTimeout(() => (gliding.current = false), SCROLL_GLIDE_MAX_MS);
      }
      el.scrollTo({ top: el.scrollHeight, behavior: glide ? 'smooth' : 'auto' });
    },
    [scroller],
  );

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      if (gliding.current) return;
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_TO_BOTTOM_PX;
      setAway(!stick.current);
    };
    const onScrollEnd = () => {
      gliding.current = false;
      onScroll();
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', onScrollEnd);
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', onScrollEnd);
      clearTimeout(glideTimer.current);
    };
  }, [scroller]);

  /** Scrolls to the bottom only if the user hasn't scrolled away; smoothly while a glide there is under way. */
  const follow = useCallback(() => {
    if (stick.current) toBottom(gliding.current);
  }, [toBottom]);

  /** Scrolls to the bottom and starts following again. */
  const jump = useCallback(
    (smooth = false) => {
      stick.current = true;
      setAway(false);
      toBottom(smooth);
    },
    [toBottom],
  );

  return { awayFromBottom, follow, jump };
}
