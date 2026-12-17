import { TRIAL_PAGE_LIMIT } from './trialPages.js';

// This object belongs to a single login dialog on a single reader route.
export function createTrialLogin(snapshot) {
    let owner = null;
    let active = true;
    return {
        observe(next) {
            if (owner && owner !== next) active = false;
            if (next && !next.startsWith('user:')) active = false;
            if (active && next) owner = next;
            return active;
        },
        cancel() { active = false; },
        finish(currentOwner) {
            const matched = active && owner && owner === currentOwner;
            active = false;
            return matched ? { ...snapshot, owner } : null;
        },
    };
}

export function trialLoginForBook(login, owner, bookId, access) {
    if (!login || !owner || login.owner !== owner || login.bookId !== bookId ||
        !Number.isInteger(login.page) || login.page < 1 || login.page > TRIAL_PAGE_LIMIT) return null;
    // A server page of 1 is also the default for a new rental.
    if (access?.hasAccess && (Number(access.currentPage) > 1 || Number(access.readingPercentage) > 0)) return null;
    return login;
}

export function trialPdfPage(login, pageCount, preview) {
    if (login?.format !== 'PDF' || login.page > pageCount) return 1;
    if (preview) return login.page;
    // A generated two-page summary is not an excerpt of the original PDF.
    if (login.total !== pageCount) return 1;
    return login.finished && login.page < pageCount ? login.page + 1 : login.page;
}

// EPUB preview pages and full-book locations have different numbering.
export async function findTrialEpubLocation(book, anchor, cancelled) {
    if (!anchor || anchor.length < 12) return null;
    // Each non-empty spine item produces at least one preview page. Avoid searching the whole book.
    let searched = 0;
    for (const section of book.spine.spineItems) {
        if (cancelled() || searched >= TRIAL_PAGE_LIMIT) return null;
        if (/(^|\/)(nav|toc)\.x?html?$/i.test(section.href)) continue;
        try {
            const contents = await section.load(book.load.bind(book));
            if (cancelled()) return null;
            const body = contents?.querySelector?.('body');
            if (body && !body.textContent.trim()) continue;
            searched++;
            const match = section.find(anchor)[0];
            if (match) return match.cfi;
        } catch {
            // A cover or navigation item may not contain searchable text.
        }
    }
    return null;
}
