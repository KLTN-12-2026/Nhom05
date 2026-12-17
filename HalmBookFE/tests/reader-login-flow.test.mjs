import test from 'node:test';
import { pdfOptions } from '../src/features/books/pdfRuntime.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { trialPageCount, TRIAL_PAGE_LIMIT } from '../src/features/books/trialPages.js';
import { trialLoginForBook, trialPdfPage, createTrialLogin } from '../src/features/books/trialLogin.js';

// Run the reader's loading effect against an isolated PDF and a fake account.
const source = readFileSync(new URL('../src/components/user/DocSach.jsx', import.meta.url), 'utf8');
const start = source.lastIndexOf('useEffect(() => {', source.indexOf('let resumePageNumber'));
const effect = source.slice(start, source.indexOf('}, [bookId, applyEpubStyling', start)) + '});';
const noop = () => {};
const tick = () => new Promise(resolve => setImmediate(resolve));

async function readAfterLogin({ access, keep = true, switchOwner = false, viaReader = true }) {
    const ownerId = 'user:alice';
    const bookId = 'B1';
    let current = ownerId;
    const flow = createTrialLogin({ bookId, page: 3, total: 100, finished: true, format: 'PDF' });
    flow.observe(ownerId);
    let transfer = viaReader ? flow.finish(ownerId) : null;
    const state = { prompts: 0, pages: [], loaded: false };
    const requests = [];
    const context = {
        ownerId, bookId, book: { book_id: bookId }, getReaderOwner: () => current,
        takeTransfer: () => { const pending = transfer; transfer = null; return pending; },
        TRIAL_PAGE_LIMIT, trialPageCount, trialPdfPage, trialLoginForBook, useEffect: fn => fn(),
        isTokenValid: () => true, isAdminLoggedIn: false, getBookAccessDetail: async () => access,
        confirmDialog: async () => { state.prompts++; if (switchOwner) current = 'user:bob'; return keep; },
        AbortController, CustomEvent, ArrayBuffer, Uint8Array, console,
        window: { dispatchEvent: noop },
        pdfOptions,
        loadPdfLibrary: async () => ({
            getDocument: options => {
                assert.equal(options.isEvalSupported, false);
                return { promise: Promise.resolve({ numPages: access.hasAccess ? 100 : 3, getOutline: async () => [] }) };
            },
        }),
        localStorage: { setItem: noop, getItem: () => assert.fail('no guest progress in storage') },
        axiosInstance: { get: async url => {
            requests.push(url);
            if (url.endsWith('/read-url')) return { data: { readUrl: '/full.pdf', contentVersion: 'v1' } };
            return { data: Uint8Array.from([37, 80, 68, 70]).buffer, headers: { 'x-trial-pages': '3', 'x-total-pages': '100' } };
        } },
        setReadingSession: noop, setNumPages: noop, setFullPageCount: noop, setPageOutline: noop,
        setCurrentPage: page => state.pages.push(page), setIsLoading: value => { state.loaded = !value; },
        setErrorMessage: value => { if (value) state.error = value; },
        setIsTrialMode: noop, setIsTrialModalOpen: value => { state.paywall = value; },
        setBookFormat: noop, setReadMode: noop, setPdfDoc: noop, showToast: noop, setToastMessage: noop,
    };
    vm.runInNewContext(effect, context);
    await tick();
    assert.equal(state.error, undefined);
    assert.equal(transfer, null);
    return { ...state, requests, page: state.pages.at(-1) };
}

test('guest to reader login stays on page 3 for a non-renter, or returns to 1 by choice', async () => {
    for (const keep of [true, false]) {
        const result = await readAfterLogin({ access: {hasAccess:false}, keep });
        assert.equal(result.prompts, 1);
        assert.equal(result.page, keep ? 3 : 1);
        assert.equal(!!result.paywall, keep);
        assert.deepEqual(result.requests, ['/api/home/books/B1/trial-content']);
    }
});

test('a valid rental restores its own page first and otherwise asks before opening page 4', async () => {
    for (const [currentPage, keep, expected] of [[25,true,25],[1,true,4],[1,false,1]]) {
        const result = await readAfterLogin({ access: {hasAccess:true, currentPage}, keep });
        assert.equal(result.prompts, currentPage === 25 ? 0 : 1);
        assert.equal(result.page, expected);
        assert.equal(result.loaded, true);
    }
});

test('no stale guest position after unrelated login, cancellation or account change during the prompt', async () => {
    const ordinary = await readAfterLogin({ access: {hasAccess:false}, viaReader:false });
    assert.equal(ordinary.prompts, 0);
    assert.equal(ordinary.page, 1);
    const changed = await readAfterLogin({ access: {hasAccess:true}, switchOwner:true });
    assert.equal(changed.loaded, false);
    assert.equal(changed.requests.length, 0);
});
