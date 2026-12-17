import { useEffect, useState } from 'react';
import { loadReaderNotes } from '../services/readerNotesService.js';
import { getReaderOwner, readerNotesKey } from '../services/readerOwner.js';
import { TRIAL_PAGE_LIMIT } from '../features/books/trialPages.js';

const EMPTY_NOTES = [];

function readCache(key) {
    if (!key) return [];
    try {
        const data = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(data) ? data : [];
    } catch { return []; }
}

export default function useReaderNotes(owner, bookId, personal, preview = false) {
    const base = readerNotesKey(owner, bookId);
    // A restricted list must never replace the full book's cached EPUB locations.
    const key = !base || (!personal && preview == null) ? null
        : !personal && preview ? base + ':preview' : base;
    const [snapshot, setSnapshot] = useState(() => personal && key ? { key, notes: readCache(key) } : null);
    const current = key && snapshot?.key === key ? snapshot : null;
    const ready = Boolean(current && !current.failed);
    const notes = ready ? current.notes : EMPTY_NOTES;
    const [revision, setRevision] = useState(0);
    const refresh = () => setRevision(n => n + 1);

    useEffect(() => {
        if (!key || getReaderOwner() !== owner) return;
        let active = true;
        let timer;
        const valid = () => active && getReaderOwner() === owner;
        const invalidate = () => {
            if (!valid()) return;
            setSnapshot(null);
            setRevision(n => n + 1);
        };
        const load = async () => {
            if (personal) {
                await Promise.resolve();
                if (valid()) setSnapshot({ key, notes: readCache(key) });
                return;
            }
            try {
                const { data } = await loadReaderNotes(owner, bookId, preview);
                if (!valid()) return;
                if (!Array.isArray(data?.notes) || typeof data.fullAccess !== 'boolean') {
                    throw new Error('Lịch sử ghi chú không hợp lệ.');
                }
                const limited = preview || !data.fullAccess;
                const cached = readCache(key);
                const merged = data.notes.filter(note => note.bookId === bookId &&
                    (!limited || (Number.isInteger(note.pageNumber) && note.pageNumber >= 1 && note.pageNumber <= TRIAL_PAGE_LIMIT)))
                    .map(note => {
                        const old = cached.find(row => (row.noteId || row.id) === (note.noteId || note.id));
                        // A full EPUB CFI does not point at the same passage inside the excerpt.
                        const anchor = old && old.selectedText === note.selectedText && (!limited || preview)
                            ? { cfi: old.cfi, subPage: old.subPage } : {};
                        return { ...anchor, ...note };
                    });
                setSnapshot({ key, notes: merged, limited, expired: data.expired,
                    preservedCount: data.fullAccess ? 0 : data.preservedCount });
                if (!limited && data.expiresInMs != null) {
                    timer = setTimeout(invalidate, Math.min(2_147_000_000, Math.max(0, data.expiresInMs)));
                }
            } catch {
                // Never fall back to unverified catalog notes after expiry or an API error.
                if (valid()) setSnapshot({ key, failed: true });
            }
        };
        void load();
        if (!personal && typeof window !== 'undefined') {
            window.addEventListener?.('halm-bookshelf-updated', invalidate);
            window.addEventListener?.('focus', invalidate);
        }
        return () => {
            active = false;
            clearTimeout(timer);
            if (typeof window !== 'undefined') {
                window.removeEventListener?.('halm-bookshelf-updated', invalidate);
                window.removeEventListener?.('focus', invalidate);
            }
        };
    }, [key, owner, bookId, personal, preview, revision]);

    useEffect(() => {
        if (ready && getReaderOwner() === owner && (personal || preview || !current.limited)) {
            try { localStorage.setItem(key, JSON.stringify(notes)); } catch { /* Keep in memory. */ }
        }
    }, [ready, key, notes, owner, current, personal, preview]);

    const setNotes = change => {
        if (!key || getReaderOwner() !== owner) return;
        setSnapshot(previous => previous?.key === key && !previous.failed
            ? { ...previous, notes: typeof change === 'function' ? change(previous.notes) : change } : previous);
    };
    return { notes, setNotes, ready, refresh, failed: current?.failed, limited: current?.limited,
        expired: current?.expired, preservedCount: current?.preservedCount ?? 0 };
}
