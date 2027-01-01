// Run with `npm test` (Node strips the types from the .ts it imports).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continueList, markerBefore, markText } from '../src/lib/composerMarks.ts';
import { EditHistory } from '../src/lib/editHistory.ts';

const textOf = (html) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('the marked HTML holds exactly the text typed', () => {
  for (const t of ['plain', '**a *b** c*', 'x <y> & `a <b>` **`c`**', '* one\n- two\n  * three\n+ no', 'snake_case_name _it_', '2 * 3 * 4', '', '\n\n']) {
    assert.equal(textOf(markText(t)), t);
  }
});

test('markdown is marked, each mark with its span', () => {
  assert.equal(
    markText('`npm ci`'),
    '<code class="md-code"><span class="md-mark" data-from="0" data-to="8">`</span>npm ci<span class="md-mark" data-from="0" data-to="8">`</span></code>',
  );
  assert.equal(
    markText('x **b**'),
    'x <span class="md-strong md-mark" data-from="2" data-to="7">**</span><span class="md-strong">b</span><span class="md-strong md-mark" data-from="2" data-to="7">**</span>',
  );
  assert.equal(
    markText('a\n- _i_'),
    'a\n<span class="md-item"><span class="md-bullet">-</span> <span class="md-em md-mark" data-from="4" data-to="7">_</span><span class="md-em">i</span><span class="md-em md-mark" data-from="4" data-to="7">_</span></span>',
  );
  assert.equal(markText('- a\nb'), '<span class="md-item"><span class="md-bullet">-</span> a</span>\nb');
  assert.equal(markText('  10. a'), '<span class="md-item" style="--md-spaces:2;--md-digits:2">  <span class="md-number">10.</span> a</span>');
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

test('a new line after a bullet is a bullet; on an empty bullet it ends the list', () => {
  assert.deepEqual(continueList('a\n- one\n', 8), ['a\n- one\n- ', 10]);
  assert.deepEqual(continueList('  * o\nn', 6), ['  * o\n  * n', 10]);
  assert.deepEqual(continueList('- a\n- \n', 7), ['- a\n', 4]);
  assert.equal(continueList('plain\n', 6), null);
  assert.equal(markerBefore('x\n  - ', 6), 2);
  assert.equal(markerBefore('- a', 3), null);
});

test('a new line after a numbered item is the next number; on an empty one it ends the list', () => {
  assert.deepEqual(continueList('1. one\n', 7), ['1. one\n2. ', 10]);
  assert.deepEqual(continueList(' 9. o\nn', 6), [' 9. o\n 10. n', 11]);
  assert.deepEqual(continueList('1. a\n2. \n', 9), ['1. a\n', 5]);
  assert.equal(continueList('1.5 kg\n', 7), null);
  assert.equal(markerBefore('x\n12. ', 6), 2);
  assert.equal(textOf(markText('1. *a*')), '1. *a*');
});
