import test from 'node:test';
import assert from 'node:assert/strict';
import { trialPageCount } from '../src/features/books/trialPages.js';

test('trial mode never accepts more than three pages, even with stale metadata', () => {
    assert.equal(trialPageCount(120, '10'), 3);
    assert.equal(trialPageCount(undefined, 0), 3);
    assert.equal(trialPageCount('broken', 8), 3);
});

test('short previews use the lower of the file length and the server limit', () => {
    assert.equal(trialPageCount(1, '3'), 1);
    assert.equal(trialPageCount(10, '2'), 2);
    assert.equal(trialPageCount(2, undefined), 2);
});
