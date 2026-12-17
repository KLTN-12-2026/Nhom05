import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrialLogin, trialLoginForBook, trialPdfPage, findTrialEpubLocation } from '../src/features/books/trialLogin.js';

const snapshot = { bookId: 'B1', page: 3, format: 'PDF', total: 100, finished: true };
const alice = 'user:alice';
const bob = 'user:bob';

test('reader login can hand off just once to the same signed-in reader and book', () => {
    const login = createTrialLogin(snapshot);
    login.observe(null);
    login.observe(alice);
    login.observe(alice);
    const handoff = login.finish(alice);
    assert.equal(trialLoginForBook(handoff, alice, 'B1', { hasAccess: false }).page, 3);
    assert.equal(login.finish(alice), null);
    assert.equal(trialLoginForBook(handoff, bob, 'B1', {}), null);
    assert.equal(trialLoginForBook(handoff, alice, 'B2', {}), null);
    assert.equal(trialLoginForBook(null, alice, 'B1', {}), null);
    assert.equal(trialLoginForBook({ ...handoff, page: 4 }, alice, 'B1', {}), null);
});

test('cancelling, logout, another account or an admin invalidate a pending login', () => {
    for (const changed of [null, bob, 'admin:alice']) {
        const login = createTrialLogin(snapshot);
        login.observe(alice);
        assert.equal(login.observe(changed), false);
        login.observe(alice);
        assert.equal(login.finish(alice), null);
    }
    const cancelled = createTrialLogin(snapshot);
    cancelled.cancel();
    cancelled.observe(alice);
    assert.equal(cancelled.finish(alice), null);
    const delayed = createTrialLogin(snapshot);
    delayed.observe(alice);
    assert.equal(delayed.finish(bob), null);
    assert.equal(delayed.finish(alice), null);
});

test('personal progress takes priority even on page one. Only an active full PDF can use page four', () => {
    const handoff = { ...snapshot, owner: alice };
    const resolve = access => trialLoginForBook(handoff, alice, 'B1', access);
    assert.equal(resolve({ hasAccess: true, currentPage: 25 }), null);
    assert.equal(resolve({ hasAccess: true, currentPage: 1, readingPercentage: 0.1 }), null);
    const fresh = resolve({ hasAccess: true, currentPage: 1, readingPercentage: 0 });
    assert.equal(trialPdfPage(fresh, 100, false), 4);
    assert.equal(trialPdfPage(fresh, 3, true), 3);
    assert.equal(trialPdfPage({ ...fresh, page: 2, finished: false }, 100, false), 2);
    assert.equal(trialPdfPage({ ...fresh, total: 2, page: 2 }, 100, false), 1);
    assert.equal(trialPdfPage(null, 100, false), 1);
});

test('EPUB anchors resolve by text and ignore cancelled searches', async () => {
    const anchor = 'a distinct reading location';
    const book = { load() {}, spine: { spineItems: [
        { load: async () => {}, find: () => [] },
        { load: async () => {}, find: value => value === anchor ? [{ cfi: 'cfi-2' }] : [] }
    ] } };
    assert.equal(await findTrialEpubLocation(book, anchor, () => false), 'cfi-2');
    assert.equal(await findTrialEpubLocation(book, anchor, () => true), null);
    assert.equal(await findTrialEpubLocation(book, 'no matching location', () => false), null);
    let loads = 0;
    book.spine.spineItems = Array.from({ length: 20 }, () => ({
        load: async () => { loads++; }, find: () => [],
    }));
    assert.equal(await findTrialEpubLocation(book, anchor, () => false), null);
    assert.equal(loads, 3);
});
