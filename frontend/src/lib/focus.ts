/* Elements other parts of the UI hand focus to. */
import { createRef } from 'react';

/** The composer's first field: where focus goes back to by default. */
export const composerInput = createRef<HTMLElement>();
/** The artifact switcher in the panel header, focused when a card opens the panel. */
export const artifactSwitch = createRef<HTMLButtonElement>();
/** The system prompt field, focused when the chat settings panel opens. */
export const systemPromptInput = createRef<HTMLTextAreaElement>();

/** Focuses the composer, unless the caret is in it already (in any of its blocks). */
export const focusComposer = () => {
  const el = composerInput.current;
  if (el && !el.parentElement?.contains(document.activeElement)) el.focus();
};
