import { decodeJwtPayload, getValidAuthToken, getAdminAuthToken, isTokenExpired } from './authToken.js';

// JWT subject identifies the authenticated account. Never use a cached profile or a shared guest key.
export function getReaderOwner() {
    const reader = getValidAuthToken();
    const admin = getAdminAuthToken();
    const token = reader || (admin && !isTokenExpired(admin) ? admin : null);
    if (!token) return null;
    const subject = decodeJwtPayload(token)?.sub;
    return typeof subject === 'string' && subject.trim() ? `${reader ? 'user' : 'admin'}:${subject}` : null;
}

export function readerProgressKey(owner, bookId) {
    return owner && bookId ? `halm-reading-progress-v2:${encodeURIComponent(owner)}:${encodeURIComponent(bookId)}` : null;
}

export function readerNotesKey(owner, bookId) {
    return owner && bookId ? `halm-book-notes-v2:${encodeURIComponent(owner)}:${encodeURIComponent(bookId)}` : null;
}
