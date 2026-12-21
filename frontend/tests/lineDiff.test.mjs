// Run with `npm test` (Node strips the types from the .ts it imports).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffLines, foldUnchanged } from '../src/lib/lineDiff.ts';

const shape = (lines) => lines.map((l) => (l.kind === 'skip' ? `~${l.count}` : { same: ' ', add: '+', del: '-' }[l.kind] + l.text)).join('|');

test('finds added, removed and changed lines', () => {
  assert.equal(shape(diffLines('a\nb\nc', 'a\nb\nc')), ' a| b| c');
  assert.equal(shape(diffLines('a\nc', 'a\nb\nc')), ' a|+b| c');
  assert.equal(shape(diffLines('a\nb\nc', 'a\nc')), ' a|-b| c');
  assert.equal(shape(diffLines('a\nb\nc', 'a\nB\nc')), ' a|-b|+B| c');
  assert.equal(shape(diffLines('x\na\ny', 'a\nz')), '-x| a|-y|+z');
  assert.equal(shape(diffLines('', 'new')), '-|+new');
});

test('folds long unchanged stretches, keeping context around changes', () => {
  const before = ['1', '2', '3', '4', '5', '6', '7', '8'].join('\n');
  const after = before.replace('5', 'five');
  assert.equal(shape(foldUnchanged(diffLines(before, after), 1)), '~3| 4|-5|+five| 6|~2');
  assert.equal(shape(foldUnchanged(diffLines(before, before), 1)), '~8');
});
