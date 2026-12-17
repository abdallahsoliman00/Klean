// Run with `npm test` (Node strips the types from the .ts it imports).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markText } from '../src/lib/composerMarks.ts';
import { EditHistory } from '../src/lib/editHistory.ts';

const textOf = (html) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('the marked HTML holds exactly the text typed', () => {
  for (const t of ['plain', '**a *b** c*', 'x <y> & `a <b>` **`c`**', '* one\n- two\n  * three\n+ no', 'snake_case_name _it_', '2 * 3 * 4', '', '\n\n']) {
    assert.equal(textOf(markText(t)), t);
  }
});

test('markdown is marked, marks and all', () => {
  assert.equal(markText('`npm ci`'), '<code class="md-code"><span class="md-mark">`</span>npm ci<span class="md-mark">`</span></code>');
  assert.equal(markText('**b**'), '<span class="md-strong md-mark">**</span><span class="md-strong">b</span><span class="md-strong md-mark">**</span>');
  assert.equal(markText('a _i_'), 'a <span class="md-em md-mark">_</span><span class="md-em">i</span><span class="md-em md-mark">_</span>');
  assert.equal(markText('- item'), '<span class="md-bullet">-</span> item');
  assert.equal(markText('snake_case_name and 2 * 3 * 4'), 'snake_case_name and 2 * 3 * 4');
});

test('quick edits of one kind make one undo step', () => {
  const h = new EditHistory('');
  h.record('h', 'insertText', 0);
  h.record('hi', 'insertText', 100);
  h.record('hi ', 'insertSpace', 200);
  h.record('hi y', 'insertText', 300);
  h.record('hi yo', 'insertText', 5000); // a pause starts a new step
  assert.equal(h.undo(), 'hi y');
  assert.equal(h.undo(), 'hi ');
  assert.equal(h.undo(), 'hi');
  assert.equal(h.undo(), '');
  assert.equal(h.undo(), null);
  assert.equal(h.redo(), 'hi');
  h.record('hi!', 'insertText', 6000); // an edit after undo drops what could be redone
  assert.equal(h.redo(), null);
  assert.equal(h.undo(), 'hi');
});
