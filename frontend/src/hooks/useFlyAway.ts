import { COMPOSER_GLIDE, WELCOME_FLIGHT } from '../config';
import { useOnFirstSend } from './useOnFirstSend';

/** Sends an element off the right of the screen when the first message is sent: it draws back as the composer swells,
    then shoots away. React removes the element at once, so a copy of it makes the flight. */
export function useFlyAway(ref: React.RefObject<HTMLElement | null>) {
  useOnFirstSend(() => {
    const el = ref.current;
    if (!el) return;
    const { left, top, width } = el.getBoundingClientRect();
    const copy = el.cloneNode(true) as HTMLElement;
    Object.assign(copy.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, margin: '0', pointerEvents: 'none' });
    copy.inert = true;
    document.body.append(copy);
    const { at, swell } = COMPOSER_GLIDE;
    const { ms, drawBack, away } = WELCOME_FLIGHT;
    const flight = copy.animate(
      [
        { transform: 'translateX(0)', easing: swell },
        { transform: `translateX(${-drawBack}px)`, offset: at, easing: away },
        { transform: `translateX(${window.innerWidth - left}px)` },
      ],
      { duration: ms, fill: 'forwards' },
    );
    flight.onfinish = () => copy.remove();
  });
}
