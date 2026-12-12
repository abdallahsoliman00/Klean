import { useRef } from 'react';
import { useSlidingIndicator } from '../../hooks/useSlidingIndicator';

/** A segmented control whose highlight slides to the chosen button (the one with class "on").
    `selected` is the chosen value, so the highlight moves when it changes. */
export function Seg({ selected, className = '', ...props }: React.ComponentProps<'div'> & { selected: unknown }) {
  const ref = useRef<HTMLDivElement>(null);
  useSlidingIndicator(ref, '.on', selected);
  return <div {...props} ref={ref} className={`seg slider ${className}`.trim()} />;
}
