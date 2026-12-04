import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePageRangeSpec, buildPageRangeText } from '../src/page-range.js';

test('50-100 on 200 pages gives 51 pages starting at 50', () => {
  const r = parsePageRangeSpec('50-100', 200);
  assert.equal(r.ok, true);
  assert.equal(r.pages.length, 51);
  assert.equal(r.pages[0], 50);
  assert.equal(r.pages[50], 100);
  assert.equal(r.clamped, false);
});

test('list with ranges: 5, 8, 12-15', () => {
  const r = parsePageRangeSpec('5, 8, 12-15', 100);
  assert.deepEqual(r.pages, [5, 8, 12, 13, 14, 15]);
});

test('dedupes and sorts: 10,3-5,4', () => {
  const r = parsePageRangeSpec('10,3-5,4', 100);
  assert.deepEqual(r.pages, [3, 4, 5, 10]);
});

test('reversed 100-50 is swapped', () => {
  const r = parsePageRangeSpec('100-50', 200);
  assert.equal(r.ok, true);
  assert.equal(r.pages.length, 51);
  assert.equal(r.pages[0], 50);
});

test('en dash, em dash and spaced dash are accepted', () => {
  assert.deepEqual(parsePageRangeSpec('50–52', 100).pages, [50, 51, 52]);
  assert.deepEqual(parsePageRangeSpec('50—52', 100).pages, [50, 51, 52]);
  assert.deepEqual(parsePageRangeSpec('50 - 52', 100).pages, [50, 51, 52]);
  assert.deepEqual(parsePageRangeSpec('1; 3', 100).pages, [1, 3]);
});

test('open-ended 90- on 100 pages runs to the last page', () => {
  const r = parsePageRangeSpec('90-', 100);
  assert.equal(r.ok, true);
  assert.equal(r.pages[0], 90);
  assert.equal(r.pages.at(-1), 100);
  assert.equal(r.pages.length, 11);
  assert.equal(r.clamped, false);
});

test('end past last page is clamped', () => {
  const r = parsePageRangeSpec('95-120', 100);
  assert.equal(r.ok, true);
  assert.deepEqual(r.pages, [95, 96, 97, 98, 99, 100]);
  assert.equal(r.clamped, true);
});

test('errors: blank, garbage, zero, start past end', () => {
  const blank = parsePageRangeSpec('   ', 100);
  assert.equal(blank.ok, false);
  assert.equal(blank.error, 'Enter pages, e.g. 50-100');

  const abc = parsePageRangeSpec('abc', 100);
  assert.equal(abc.ok, false);
  assert.equal(abc.error, 'Couldn\'t read "abc". Use 50-100 or 5, 8, 12-15.');

  assert.equal(parsePageRangeSpec('0-5', 100).ok, false);
  assert.equal(parsePageRangeSpec('0', 100).ok, false);

  const past = parsePageRangeSpec('150-160', 100);
  assert.equal(past.ok, false);
  assert.equal(past.error, 'Page 150 is past the last page (100).');

  const openPast = parsePageRangeSpec('150-', 100);
  assert.equal(openPast.ok, false);
  assert.equal(openPast.error, 'Page 150 is past the last page (100).');
});

test('buildPageRangeText preserves order with out-of-order async results', async () => {
  const getPageText = async (p) => {
    await new Promise(r => setTimeout(r, (10 - p) * 3));
    return `text ${p}`;
  };
  const r = await buildPageRangeText([1, 2, 3, 4, 5], getPageText, { batchSize: 3 });
  assert.equal(r.text, 'text 1\n\ntext 2\n\ntext 3\n\ntext 4\n\ntext 5');
  assert.equal(r.pagesWithText, 5);
  assert.deepEqual(r.emptyPages, []);
});

test('empty, whitespace, non-string and throwing pages are skipped', async () => {
  const getPageText = async (p) => {
    if (p === 2) return '   ';
    if (p === 3) throw new Error('boom');
    if (p === 4) return null;
    return `  page ${p}  `;
  };
  const r = await buildPageRangeText([1, 2, 3, 4, 5], getPageText);
  assert.equal(r.text, 'page 1\n\npage 5');
  assert.equal(r.pagesWithText, 2);
  assert.deepEqual(r.emptyPages, [2, 3, 4]);
});

test('page markers prefix each non-empty page', async () => {
  const getPageText = async (p) => (p === 2 ? '' : `body ${p}`);
  const r = await buildPageRangeText([1, 2, 3], getPageText, { pageMarkers: true });
  assert.equal(r.text, '--- Page 1 ---\nbody 1\n\n--- Page 3 ---\nbody 3');
});

test('onProgress is called after each batch', async () => {
  const calls = [];
  await buildPageRangeText([1, 2, 3, 4, 5], async p => `t${p}`, {
    batchSize: 2,
    onProgress: (d, t) => calls.push([d, t]),
  });
  assert.deepEqual(calls, [[2, 5], [4, 5], [5, 5]]);
});

test('isCancelled rejects with "cancelled"', async () => {
  let n = 0;
  await assert.rejects(
    buildPageRangeText([1, 2, 3, 4], async p => `t${p}`, {
      batchSize: 2,
      isCancelled: () => ++n > 1,
    }),
    /cancelled/
  );
});

test('isCancelled flipping during the only/final batch still rejects', async () => {
  let cancelled = false;
  await assert.rejects(
    buildPageRangeText([1, 2], async (p) => {
      if (p === 2) cancelled = true;
      return `t${p}`;
    }, {
      batchSize: 10,
      isCancelled: () => cancelled,
    }),
    /cancelled/
  );
});
