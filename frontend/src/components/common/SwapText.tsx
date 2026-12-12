import { useState } from 'react';

/** Text that settles in with a small rise each time it changes (.swap-in in common.css), but not when it first shows. */
export function SwapText({ text, className = '' }: { text: string; className?: string }) {
  const [initial, setInitial] = useState<string | null>(text);
  if (initial !== null && initial !== text) setInitial(null);
  return (
    <span key={text} className={(className + (initial === null ? ' swap-in' : '')).trim()}>
      {text}
    </span>
  );
}
