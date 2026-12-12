import { WELCOME_LIFT } from '../config';
import { GLIDE } from '../lib/motion';
import { useOnFirstSend } from './useOnFirstSend';

/** Lifts an element away as it fades when the first message is sent. React removes the element at once, so a copy
    of it makes the exit. */
export function useLiftAway(ref: React.RefObject<HTMLElement | null>) {
  useOnFirstSend(() => {
    const el = ref.current;
    if (!el) return;
    const { left, top, width } = el.getBoundingClientRect();
    const copy = el.cloneNode(true) as HTMLElement;
    Object.assign(copy.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, margin: '0', pointerEvents: 'none' });
    copy.inert = true;
    document.body.append(copy);
    const lift = copy.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${-WELCOME_LIFT.rise}px)` }], {
      duration: WELCOME_LIFT.ms,
      easing: GLIDE,
      fill: 'forwards',
    });
    lift.onfinish = () => copy.remove();
  });
}
