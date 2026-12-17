import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { markText } from '../../lib/composerMarks';
import { highlightBlock } from '../../lib/highlight';

export interface FieldHandle {
  readonly el: HTMLDivElement;
  /** The selection as offsets into the value. */
  selection(): [number, number];
  /** Focuses the field with the caret `at` that offset, scrolled into view. */
  setCaret(at: number): void;
}

interface Props {
  ref: React.Ref<FieldHandle>;
  value: string;
  /** A code block's language: its code is highlighted. Text leaves it out and gets its markdown marked. */
  lang?: string;
  /** An edit the user made: the new value, where the caret goes, and what kind of edit it was (for undo). */
  onEdit: (value: string, caret: number, kind: string) => void;
  onHistory: (redo: boolean) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  className: string;
  id?: string;
  label?: string;
  placeholder?: string;
  dir: string;
  spellCheck: boolean;
}

/** A plain-text field that draws its text marked up: an editable div whose text is always exactly `value`. The
    browser never edits it itself: each edit is applied to the value, and the field is drawn again from it. Only
    an IME's composition runs in the page, and its text is read back when it ends. Undo is the caller's. */
export function EditableField({ ref, value, lang, onEdit, onHistory, onKeyDown, label, placeholder, ...attrs }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const html = useMemo(() => (lang === undefined ? markText(value) : highlightBlock(value, lang)), [value, lang]);
  const shown = useRef<string | null>(null); // the HTML the field shows; null when the page changed it (an IME)
  const composing = useRef(false);
  const lastSelection = useRef<[number, number] | null>(null);
  const pointerFocus = useRef(false);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const latest = useRef({ value, onEdit, onHistory });
  useLayoutEffect(() => {
    latest.current = { value, onEdit, onHistory };
  });

  // draw the value, keeping the selection where it was
  useLayoutEffect(() => {
    const root = el.current!;
    if (composing.current || shown.current === html) return;
    const selection = document.activeElement === root ? selectionIn(root) : null;
    root.innerHTML = html + '<br>'; // the <br> gives a last empty line its height
    shown.current = html;
    if (selection) select(root, ...selection);
    revealMarks(root, selection);
  });

  const selection = (): [number, number] => selectionIn(el.current!) ?? [latest.current.value.length, latest.current.value.length];
  const edit = (start: number, end: number, data: string, kind: string) => {
    const { value: v, onEdit: changed } = latest.current;
    const next = v.slice(0, start) + data + v.slice(end);
    if (next !== v) changed(next, start + data.length, kind);
  };

  useImperativeHandle(ref, () => ({
    get el() {
      return el.current!;
    },
    selection,
    setCaret(at: number) {
      const root = el.current!;
      root.focus({ preventScroll: true });
      select(root, at, at);
      revealMarks(root, [at, at]);
      revealCaret(root);
    },
  }));

  useEffect(() => {
    const root = el.current!;
    /** Reads back what the page holds after an edit the field didn't make itself (an IME's). */
    const readBack = (kind: string) => {
      const text = textOf(root);
      shown.current = null;
      const caret = selectionIn(root)?.[1] ?? text.length;
      if (text !== latest.current.value) latest.current.onEdit(text, caret, kind);
      else redraw();
    };
    const onBeforeInput = (e: InputEvent) => {
      const type = e.inputType;
      if (type === 'historyUndo' || type === 'historyRedo') {
        e.preventDefault();
        return latest.current.onHistory(type === 'historyRedo');
      }
      if (composing.current || type === 'insertCompositionText') return; // the IME's; read back when it ends
      e.preventDefault();
      let data: string;
      if (type === 'insertText' || type === 'insertReplacementText' || type === 'insertFromPaste' || type === 'insertFromDrop' || type === 'insertFromYank') {
        data = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
      } else if (type === 'insertLineBreak' || type === 'insertParagraph') {
        data = '\n';
      } else if (type.startsWith('delete') && type !== 'deleteByDrag') {
        data = '';
      } else {
        return; // formatting (Ctrl+B), lists and the like: this field is plain text
      }
      data = data.replace(/\r\n?/g, '\n');
      let [start, end] = rangeIn(root, e.getTargetRanges()[0]) ?? selection();
      if (start === end && type.startsWith('delete')) {
        // no range from the browser: a character either side of the caret
        if (type.includes('Backward')) start = Math.max(0, start - 1);
        else end = Math.min(latest.current.value.length, end + 1);
      }
      edit(start, end, data, type === 'insertText' && /\s/.test(data) ? 'insertSpace' : type);
    };
    const onCompositionStart = () => {
      composing.current = true;
    };
    const onCompositionEnd = () => {
      composing.current = false;
      readBack('insertText');
    };
    const onInput = (e: Event) => {
      if (!composing.current && !(e as InputEvent).isComposing) readBack('insertText');
    };
    const onSelectionChange = () => {
      const s = selectionIn(root);
      if (s) lastSelection.current = s;
      revealMarks(root, document.activeElement === root ? s : null);
    };
    root.addEventListener('beforeinput', onBeforeInput);
    root.addEventListener('compositionstart', onCompositionStart);
    root.addEventListener('compositionend', onCompositionEnd);
    root.addEventListener('input', onInput);
    const onBlur = () => revealMarks(root, null);
    document.addEventListener('selectionchange', onSelectionChange);
    root.addEventListener('blur', onBlur);
    return () => {
      root.removeEventListener('blur', onBlur);
      root.removeEventListener('beforeinput', onBeforeInput);
      root.removeEventListener('compositionstart', onCompositionStart);
      root.removeEventListener('compositionend', onCompositionEnd);
      root.removeEventListener('input', onInput);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
    // the handlers read the latest props through `latest`
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);

  const copySelection = (e: React.ClipboardEvent, cut: boolean) => {
    const [start, end] = selection();
    if (start === end) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', latest.current.value.slice(start, end));
    if (cut) edit(start, end, '', 'deleteByCut');
  };

  return (
    <div
      {...attrs}
      ref={el}
      contentEditable
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-placeholder={placeholder}
      data-placeholder={placeholder}
      data-empty={value === '' || undefined}
      onKeyDown={onKeyDown}
      onMouseDown={() => {
        pointerFocus.current = true;
      }}
      onFocus={() => {
        // focus from elsewhere (focusComposer) comes back to where the caret was, or the end
        if (!pointerFocus.current) {
          const [start, end] = lastSelection.current ?? [latest.current.value.length, latest.current.value.length];
          select(el.current!, start, end);
        }
        pointerFocus.current = false;
      }}
      onPaste={(e) => {
        if (e.clipboardData.files.length) return; // files are attached by the composer
        e.preventDefault();
        const [start, end] = selection();
        edit(start, end, e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'), 'insertFromPaste');
      }}
      onCopy={(e) => copySelection(e, false)}
      onCut={(e) => copySelection(e, true)}
    />
  );
}

/** The offset into the field's text of a point in it. */
function offsetOf(root: HTMLElement, node: Node, offset: number): number {
  const r = document.createRange();
  r.selectNodeContents(root);
  r.setEnd(node, offset);
  return r.toString().length;
}

function rangeIn(root: HTMLElement, r: StaticRange | Range | undefined): [number, number] | null {
  if (!r || !root.contains(r.startContainer) || !root.contains(r.endContainer)) return null;
  return [offsetOf(root, r.startContainer, r.startOffset), offsetOf(root, r.endContainer, r.endOffset)];
}

function selectionIn(root: HTMLElement): [number, number] | null {
  const s = getSelection();
  return s?.rangeCount ? rangeIn(root, s.getRangeAt(0)) : null;
}

/** The point at an offset into the field's text. Right after a line break it is the start of the next line. */
function pointAt(root: HTMLElement, at: number): [Node, number] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (at < n.length || (at === n.length && !n.data.endsWith('\n'))) return [n, at];
    at -= n.length;
  }
  return [root, Math.max(0, root.childNodes.length - 1)]; // the end: before the closing <br>
}

function select(root: HTMLElement, start: number, end: number) {
  const r = document.createRange();
  r.setStart(...pointAt(root, start));
  r.setEnd(...pointAt(root, end));
  const s = getSelection()!;
  s.removeAllRanges();
  s.addRange(r);
}

/** Shows the markdown marks (lib/composerMarks.ts) of the spans the selection touches, and hides the rest: away from
    the caret, **bold** reads as bold. */
function revealMarks(root: HTMLElement, selection: [number, number] | null) {
  for (const m of root.querySelectorAll<HTMLElement>('.md-mark')) {
    const on = !!selection && selection[0] <= Number(m.dataset.to) && selection[1] >= Number(m.dataset.from);
    m.classList.toggle('on', on);
  }
}

/** The field's text as the page holds it (after an IME edited it). */
function textOf(root: HTMLElement): string {
  let text = '';
  const walk = (n: Node) => {
    for (const c of n.childNodes) {
      if (c instanceof Text) text += c.data;
      else if (c.nodeName === 'BR') text += c === root.lastChild ? '' : '\n';
      else walk(c);
    }
  };
  walk(root);
  return text;
}

/** Scrolls the field's scrolling container so the caret shows. */
function revealCaret(root: HTMLElement) {
  const s = getSelection();
  if (!s?.rangeCount) return;
  const rects = s.getRangeAt(0).getClientRects();
  const caret = rects.length ? rects[rects.length - 1] : (root.lastChild as Element | null)?.getBoundingClientRect();
  if (!caret) return;
  for (let p = root.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight || !/auto|scroll/.test(getComputedStyle(p).overflowY)) continue;
    const box = p.getBoundingClientRect();
    if (caret.bottom > box.bottom) p.scrollTop += caret.bottom - box.bottom + 6;
    else if (caret.top < box.top) p.scrollTop -= box.top - caret.top + 6;
    return;
  }
}
