import axios from './axiosClient.js';
import { getReaderOwner } from './readerOwner.js';

// Check again at dispatch: an account may change while Axios is scheduling a request.
function config(owner) {
    if (!owner || getReaderOwner() !== owner) throw new Error('Vui lòng đăng nhập lại để lưu ghi chú.');
    return {
        authScope: owner.startsWith('admin:') ? 'admin' : 'user',
        transformRequest: [...axios.defaults.transformRequest, function (data) {
            if (getReaderOwner() !== owner) throw new Error('Tài khoản đã thay đổi.');
            return data;
        }],
    };
}

export const loadReaderNotes = (owner, bookId, preview = false) =>
    axios.get(`/api/home/books/${encodeURIComponent(bookId)}/bookmarks`, {
        ...config(owner), params: { summary: true, preview },
    });
export const createReaderNote = (owner, bookId, note) => axios.post(`/api/home/books/${encodeURIComponent(bookId)}/bookmarks`, {
    pageNumber: note.pageNumber, selectedText: note.selectedText, personalNote: note.personalNote,
}, config(owner));
export const deleteReaderNote = (owner, noteId) => axios.delete(`/api/home/books/bookmarks/${encodeURIComponent(noteId)}`, config(owner));
