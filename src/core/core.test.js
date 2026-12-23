import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCsv } from './csv.js';
import { compareBaseline } from './baseline.js';
import { fmtMins, parseMins } from './constants.js';

test('CSV quotes what it must and never starts a formula', () => {
  assert.equal(toCsv([['a,b', 'say "hi"', 'two\nlines', null, 1.5], ['=1+1', -2, 'é']]), '\uFEFF"a,b","say ""hi""","two\nlines",,1.5\r\n\'=1+1,-2,é\r\n'); // prettier-ignore
});

test('times are read the ways people write them', () => {
  const cases = {
    '1h 30m': 90,
    '1h30m': 90,
    '90m': 90,
    '1.5h': 90,
    '1,5 h': 90,
    '1:30': 90,
    '2H': 120,
    90: null,
    '': null,
    h: null,
    '0m': null,
    '1:75': null,
    soon: null,
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(parseMins(text), want, text);
  assert.deepEqual([90, 60, 5, 0].map(fmtMins), ['1h 30m', '1h', '5m', '0m']);
});

test('a baseline tells added, removed and changed tasks apart', () => {
  const t = (id, more) => ({ id, title: id, status: 'todo', assignee: null, start: null, due: '2026-12-01', ...more });
  const d = compareBaseline([t('same'), t('moved'), t('gone'), t('put-away')], [t('same', { priority: 'high' }), t('moved', { due: '2026-12-04' }), t('new'), t('put-away', { archived: true }), t('old', { archived: true })]); // prettier-ignore
  assert.deepEqual([d.added.map(x => x.id), d.removed.map(x => x.id), d.changed.map(c => [c.now.id, c.fields])], [['new'], ['gone'], [['moved', ['due']]]]);
  assert.deepEqual(d.finish, { was: '2026-12-01', now: '2026-12-04' });
});
