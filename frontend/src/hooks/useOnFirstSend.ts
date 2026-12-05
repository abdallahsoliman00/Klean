import { useEffect, useEffectEvent } from 'react';
import { useStore } from '../store';
import { emptyChat } from '../store/selectors';

/** Calls `leaving` when the first message of a new chat is sent, if motion is welcome. The store tells of the change
    before React redraws, so whatever is on screen can still be measured or copied where it is. */
export function useOnFirstSend(leaving: () => void) {
  const onSend = useEffectEvent(leaving);
  useEffect(
    () =>
      useStore.subscribe((now, before) => {
        if (!emptyChat(before) || emptyChat(now)) return;
        const sent = !!now.enterKey && !!now.chat?.messages.some((m) => m.key === now.enterKey);
        if (sent && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) onSend();
      }),
    [],
  );
}
