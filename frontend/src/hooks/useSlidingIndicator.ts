import { useLayoutEffect } from 'react';

/** Puts a container's sliding highlight (its ::before, see .slider in styles/controls.css) over the child that
    matches `selector`, again whenever `key` changes or the container is resized. The highlight shows up in place
    the first time, then slides from one selection to the next. The container must be the children's offset parent. */
export function useSlidingIndicator(ref: React.RefObject<HTMLElement | null>, selector: string, key: unknown) {
  // `key` is a dependency on purpose: it is what moves the selection
  // oxlint-disable-next-line react/exhaustive-deps
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const place = () => {
      const el = box.querySelector<HTMLElement>(selector);
      if (el) {
        box.style.setProperty('--ind-x', `${el.offsetLeft}px`);
        box.style.setProperty('--ind-y', `${el.offsetTop}px`);
        box.style.setProperty('--ind-w', `${el.offsetWidth}px`);
        box.style.setProperty('--ind-h', `${el.offsetHeight}px`);
      }
      box.toggleAttribute('data-indicator', !!el);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box);
    return () => watch.disconnect();
  }, [ref, selector, key]);
}
