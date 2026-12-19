import { useLayoutEffect, useRef, useState } from 'react';
import { type Block, joinText, parseBlocks, serializeBlocks, splitAtFence } from '../../lib/composerBlocks';
import { bulletBefore, continueBullet } from '../../lib/composerMarks';
import { EditHistory } from '../../lib/editHistory';
import { composerInput } from '../../lib/focus';
import { EditableField, type FieldHandle } from './EditableField';

interface Props {
  text: string;
  setText: (text: string) => void;
  placeholder: string;
  onSend: () => void;
}

/** Which block has the caret, and where in it. */
type Caret = [number, number];
interface Snapshot {
  blocks: Block[];
  caret: Caret | null;
}

/** The composer's text as blocks: text with its markdown marked as it is typed, and code blocks in a monospace box
    with highlighting. Typing ```lang and a new line opens a code block (its closing fence comes with it); in it Enter
    adds lines, and a bare ``` then Enter (or the arrow keys) leaves it. Undo and redo cover the whole message. */
export function MessageInput({ text, setText, placeholder, onSend }: Props) {
  // the blocks follow the store's text; they are parsed again only when it changes from elsewhere
  const [state, setState] = useState(() => ({ text, blocks: parseBlocks(text) }));
  const [history] = useState(() => new EditHistory<Snapshot>({ blocks: state.blocks, caret: null }));
  let blocks = state.blocks;
  if (state.text !== text) {
    blocks = parseBlocks(text);
    setState({ text, blocks });
    history.reset({ blocks, caret: null }); // a sent message, another chat: nothing to undo
  }
  const fields = useRef<(FieldHandle | null)[]>([]);
  const pendingCaret = useRef<Caret | null>(null);

  const focus = (i: number, caret: number) => fields.current[i]?.setCaret(caret);
  useLayoutEffect(() => {
    if (!pendingCaret.current) return;
    focus(...pendingCaret.current);
    pendingCaret.current = null;
  });

  /** The space under the text is part of the field: a click there lands at the end of it. */
  const focusEnd = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    e.preventDefault();
    focus(blocks.length - 1, blocks[blocks.length - 1].value.length);
  };

  const show = (next: Block[], caret: Caret | null) => {
    const t = serializeBlocks(next);
    setState({ text: t, blocks: next });
    setText(t);
    pendingCaret.current = caret;
  };
  /** Changes the blocks as an edit: a step to undo, or part of the last one when `kind` repeats it. */
  const update = (next: Block[], caret: Caret, kind?: string) => {
    history.record({ blocks: next, caret }, kind);
    show(next, caret);
  };
  const travel = (redo: boolean) => {
    const to = redo ? history.redo() : history.undo();
    if (!to) return;
    const last = to.blocks.length - 1;
    show(to.blocks, to.caret ?? [last, to.blocks[last].value.length]);
  };
  const replace = (i: number, ...with_: Block[]) => [...blocks.slice(0, i), ...with_, ...blocks.slice(i + 1)];

  const onKeyDown = (i: number, e: React.KeyboardEvent<HTMLDivElement>) => {
    const b = blocks[i];
    const [caret, selectionEnd] = fields.current[i]!.selection();
    const collapsed = caret === selectionEnd;
    const last = blocks.length - 1;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && !e.altKey && (key === 'z' || key === 'y')) {
      e.preventDefault();
      return travel(key === 'y' || e.shiftKey);
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      if (mod) {
        e.preventDefault();
        return onSend();
      }
      const fence = collapsed ? splitAtFence(b.value, caret) : null;
      if (!b.code) {
        if (!fence) {
          e.preventDefault();
          onSend();
          if (i > 0) focus(0, 0); // this block goes with the message; the caret stays in the composer
        }
        return; // after a fence the new line goes in, and onChange opens the block
      }
      if (fence && !fence.lang) {
        // a bare ``` closes the block; what followed it moves to the text below
        e.preventDefault();
        const after = blocks[i + 1];
        return update(replace(i, { ...b, value: fence.before }, { ...after, value: joinText(fence.after, after.value) }).toSpliced(i + 2, 1), [i + 1, 0]);
      }
      return; // a new line in the code
    }
    if (b.code && e.key === 'Backspace' && b.value === '') {
      // removing an empty code block joins the text around it
      e.preventDefault();
      const [before, after] = [blocks[i - 1], blocks[i + 1]];
      return update([...blocks.slice(0, i - 1), { ...before, value: joinText(before.value, after.value) }, ...blocks.slice(i + 2)], [i - 1, before.value.length]);
    }
    if (!collapsed) return;
    const bullet = !b.code && e.key === 'Backspace' ? bulletBefore(b.value, caret) : null;
    if (bullet !== null) {
      // the bullet goes in one keystroke, as it shows as one dot
      e.preventDefault();
      return update(replace(i, { ...b, value: b.value.slice(0, bullet) + b.value.slice(caret) }), [i, bullet]);
    }
    if ((e.key === 'ArrowUp' || (!b.code && e.key === 'Backspace')) && caret === 0 && i > 0) {
      e.preventDefault();
      focus(i - 1, blocks[i - 1].value.length);
    } else if (e.key === 'ArrowDown' && caret === b.value.length && i < last) {
      e.preventDefault();
      focus(i + 1, 0);
    }
  };

  const onChange = (i: number, value: string, caret: number, kind: string) => {
    // a new line straight after an opening fence (```cpp) opens a code block, closing fence and all
    const fence = !blocks[i].code && value[caret - 1] === '\n' ? splitAtFence(value, caret - 1) : null;
    if (fence) {
      const code = { code: true, lang: fence.lang, value: '' };
      return update(replace(i, { ...blocks[i], value: fence.before }, code, { ...blocks[i], value: fence.after }), [i + 1, 0]);
    }
    const pasted = blocks[i].code ? null : parseBlocks(value);
    if (pasted && pasted.length > 1) {
      // text with whole fenced blocks in it (a paste) becomes those blocks
      const end = i + pasted.length - 1;
      return update(replace(i, ...pasted), [end, pasted[pasted.length - 1].value.length]);
    }
    const bullet = !blocks[i].code && (kind === 'insertLineBreak' || kind === 'insertParagraph') ? continueBullet(value, caret) : null;
    if (bullet) [value, caret] = bullet;
    update(replace(i, { ...blocks[i], value }), [i, caret], kind);
  };

  return (
    <div className="input-blocks" onMouseDown={focusEnd}>
      {blocks.map((b, i) => {
        const props = {
          ref: (h: FieldHandle | null) => {
            fields.current[i] = h;
            if (i === 0) composerInput.current = h?.el ?? null;
          },
          id: i === 0 ? 'input' : undefined,
          value: b.value,
          onEdit: (value: string, caret: number, kind: string) => onChange(i, value, caret, kind),
          onHistory: travel,
          onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => onKeyDown(i, e),
        };
        if (!b.code) {
          const hint = i === 0 && blocks.length === 1 ? placeholder : undefined;
          return <EditableField key={i} {...props} className="input-field text-field" dir="auto" spellCheck label={i === 0 ? 'Message' : undefined} placeholder={hint} />;
        }
        return (
          <div key={i} className="code-input">
            <div className="code-input-lang">{b.lang || 'code'}</div>
            <EditableField {...props} className="input-field code-field" lang={b.lang} dir="ltr" spellCheck={false} label={`${b.lang || 'Code'} block`} />
          </div>
        );
      })}
    </div>
  );
}
