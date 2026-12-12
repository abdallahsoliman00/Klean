// Run with `npm test` (Node strips the types from the .ts it imports).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callFailed, commandFailure, groupLabel, groupParts, newestVersions, runningLabel } from '../src/lib/toolGroups.ts';

const text = (t) => ({ type: 'text', text: t });
let n = 0;
const call = (name, more = {}) => ({ type: 'tool', id: `call_${++n}`, name, args: null, result: null, status: 'done', ...more });
const run = (more) => call('run_command', more);
const look = (more) => call('view_file', more);
/** The items as letters: P for a part as it is, G(n) for a group of n calls. */
const shape = (parts) => groupParts(parts).map((i) => (i.kind === 'group' ? `G${i.parts.length}@${i.index}` : `P@${i.index}`));

test('two or more commands and looks in a row fold into one group', () => {
  assert.deepEqual(shape([text('a'), run(), look(), run(), text('b')]), ['P@0', 'G3@1', 'P@4']);
  assert.deepEqual(shape([run(), run()]), ['G2@0']);
  assert.deepEqual(shape([look(), look()]), ['G2@0']);
});

test('a single call stays as it is', () => {
  assert.deepEqual(shape([text('a'), run(), text('b')]), ['P@0', 'P@1', 'P@2']);
  assert.deepEqual(shape([look()]), ['P@0']);
  assert.deepEqual(shape([]), []);
});

test('prose or another tool between calls splits them; blank prose does not', () => {
  assert.deepEqual(shape([run(), text('ok'), run()]), ['P@0', 'P@1', 'P@2']);
  assert.deepEqual(shape([run(), call('web_search'), run(), look()]), ['P@0', 'P@1', 'G2@2']);
  assert.deepEqual(shape([run(), text('\n\n'), look(), text(' ')]), ['G2@0', 'P@3']);
  assert.deepEqual(shape([text(''), run(), run()]), ['P@0', 'G2@1']);
});

test('the group keeps its first call, so it keeps its key as more join it', () => {
  const first = run();
  const [a] = groupParts([first, look()]);
  const [b] = groupParts([first, look(), run()]);
  assert.equal(a.parts[0].id, first.id);
  assert.equal(b.parts[0].id, first.id);
  assert.equal(b.parts.length, 3);
});

test('the label counts the finished calls, in the singular or the plural', () => {
  assert.equal(groupLabel([run(), run(), run(), run()]), 'Ran 4 commands');
  assert.equal(groupLabel([look(), look()]), 'Looked at 2 files');
  assert.equal(groupLabel([run(), look(), run(), look(), run(), run()]), 'Ran 4 commands, looked at 2 files');
  assert.equal(groupLabel([run(), look()]), 'Ran a command, looked at a file');
  assert.equal(groupLabel([run(), run({ status: undefined })]), 'Ran a command');
  assert.equal(groupLabel([run({ status: undefined }), look({ status: undefined })]), '');
});

test('a running call says what it is doing', () => {
  assert.equal(runningLabel(run({ status: undefined })), 'Writing a command…');
  assert.equal(runningLabel(run({ status: undefined, args: { command: 'ls' } })), 'Running a command…');
  assert.equal(runningLabel(look({ status: undefined, args: { path: 'a.pdf' } })), 'Looking at a.pdf…');
  assert.equal(runningLabel(look({ status: undefined })), 'Looking at a file…');
});

test('a command failed when it exited badly, timed out or was stopped', () => {
  assert.equal(commandFailure({ exitCode: 2 }), 'Exit code 2');
  assert.equal(commandFailure({ exitCode: null, timedOut: true }), 'Timed out');
  assert.equal(commandFailure({ exitCode: null, signal: 9 }), 'Stopped (signal 9)');
  assert.equal(commandFailure({ exitCode: 0 }), '');
  assert.equal(commandFailure(null), '');
  assert.ok(callFailed(run({ status: 'error' })));
  assert.ok(callFailed(look({ status: 'error' })));
  assert.ok(callFailed(run({ result: { exitCode: 1 } })));
  assert.ok(!callFailed(run({ result: { exitCode: 0 } })));
  assert.ok(!callFailed(run({ status: undefined, result: { exitCode: 1 } })));
});

test('the files a group made show once each, at their newest version', () => {
  const made = (artifactId, version) => ({ artifactId, title: artifactId, version });
  assert.deepEqual(newestVersions([made('a', 1), made('b', 1), made('a', 2)]), [made('a', 2), made('b', 1)]);
  assert.deepEqual(newestVersions([]), []);
});
