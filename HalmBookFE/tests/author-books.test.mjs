import assert from 'node:assert/strict';
import { test } from 'node:test';
import axios from '../src/services/axiosClient.js';
import { authorBookRating, getAuthorBooks, weeklyRentalPrice } from '../src/features/books/authorBooks.js';

function respondWith(data) {
  const calls = [];
  axios.defaults.adapter = async config => {
    calls.push(config);
    if (data instanceof Error) throw data;
    return { status: 200, headers: {}, config, data };
  };
  return calls;
}

test('no shelf request for missing and collective authors', async () => {
  const calls = respondWith([]);
  for (const author of [null, '  ', ' NHIỀU TÁC GIẢ ', 'Nhieu tac gia']) {
    assert.deepEqual(await getAuthorBooks('A', author), []);
  }
  assert.equal(calls.length, 0);
});

test('an empty author result or an API failure never falls back to the general catalog', async () => {
  const empty = respondWith([]);
  assert.deepEqual(await getAuthorBooks('B0003', 'Nguyễn Nhật Ánh'), []);
  assert.deepEqual(empty.map(c => c.url), ['/api/home/books/B0003/author-books']);
  assert.deepEqual(empty[0].params, { limit: 8 });
  const failed = respondWith(new Error('offline'));
  await assert.rejects(getAuthorBooks('A', 'An'), /offline/);
  assert.equal(failed.length, 1);
});

test('the shelf and full list match accents but reject duplicates, current book and unrelated titles', async () => {
  const author = 'Antoine de Saint-Exupéry';
  const other = { book_id: 'B0012', author: ' Antoine de Saint-Exupery ' };
  const calls = respondWith({ content: [
    { book_id: 'B0009', author }, other, other,
    { book_id: 'C', author: 'Antoine', bookName: author },
    { book_id: 'D', author: '' }, { author },
  ] });
  assert.deepEqual(await getAuthorBooks('B0009', author), [other]);
  assert.deepEqual(await getAuthorBooks('B0009', author, { all: true }), [other]);
  assert.equal(calls[0].url, calls[1].url);
  assert.deepEqual(calls[1].params, { all: true });
});

test('eight cards on the shelf and all works on the author results page', async () => {
  respondWith(Array.from({ length: 125 }, (_, i) => ({ book_id: 'A' + i, author: 'An' })));
  assert.equal((await getAuthorBooks('Z', 'An')).length, 8);
  assert.equal((await getAuthorBooks('Z', 'An', { all: true })).length, 125);
});

test('use only an active weekly plan and a valid review average', () => {
  const plan = { key: '7', durationDays: 7, active: true, priceKhoai: 9, useBookPrice: false };
  assert.equal(weeklyRentalPrice([plan], 22), 9);
  assert.equal(weeklyRentalPrice([{ ...plan, useBookPrice: true }], 22), 22);
  assert.equal(weeklyRentalPrice([{ ...plan, active: false }], 22), null);
  assert.equal(weeklyRentalPrice(undefined, 22), null);
  assert.equal(authorBookRating(4.25), '4.3');
  for (const value of [null, undefined, 0, 8]) assert.equal(authorBookRating(value), null);
});
