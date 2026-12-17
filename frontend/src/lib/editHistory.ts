/* Undo and redo for a field that draws its own text (components/Composer/EditableField.tsx), where the browser's
   own history can't follow. Each entry is the whole state after an edit. Edits of one kind in a quick run (the
   letters of a word, a run of Backspaces) make one step. */

const MERGE_MS = 1000;
const LIMIT = 200;

export class EditHistory<T> {
  private entries: T[];
  private at = 0;
  private lastKind = '';
  private lastTime = 0;

  constructor(initial: T) {
    this.entries = [initial];
  }

  /** Starts again from `entry`, with nothing to undo. */
  reset(entry: T) {
    this.entries = [entry];
    this.at = 0;
    this.lastKind = '';
  }

  /** Adds the state after an edit. Without `kind` the edit is always a step of its own. */
  record(entry: T, kind = '', now = Date.now()) {
    const merge = kind !== '' && kind === this.lastKind && now - this.lastTime < MERGE_MS && this.at > 0 && this.at === this.entries.length - 1;
    if (merge) {
      this.entries[this.at] = entry;
    } else {
      this.entries.splice(this.at + 1);
      this.entries.push(entry);
      if (this.entries.length > LIMIT) this.entries.shift();
      this.at = this.entries.length - 1;
    }
    this.lastKind = kind;
    this.lastTime = now;
  }

  /** The state before the last step, or null when there is none. */
  undo(): T | null {
    if (this.at === 0) return null;
    this.lastKind = '';
    return this.entries[--this.at];
  }

  /** The state the last undo left, or null when there is none. */
  redo(): T | null {
    if (this.at === this.entries.length - 1) return null;
    this.lastKind = '';
    return this.entries[++this.at];
  }
}
