import axiosClient from '../../services/axiosClient.js';
export { weeklyRentalPrice } from '../../services/commercePolicyService.js';

const SHELF_LIMIT = 8;

// The database also matches spelling variants such as Exupéry / Exupery.
export function authorKey(author) {
  const key = String(author ?? '').trim().toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/\s+/g, ' ');
  return key === 'nhieu tac gia' ? '' : key;
}

export async function getAuthorBooks(bookId, author, { all = false, signal } = {}) {
  const key = authorKey(author);
  if (!bookId || !key) return [];

  const { data } = await axiosClient.get(
    '/api/home/books/' + encodeURIComponent(bookId) + '/author-books',
    { params: all ? { all: true } : { limit: SHELF_LIMIT }, signal },
  );
  const rows = Array.isArray(data) ? data : data?.content;
  if (!Array.isArray(rows)) throw new Error('Danh sách sách cùng tác giả không hợp lệ.');

  const seen = new Set([String(bookId)]);
  const books = [];
  for (const book of rows) {
    const id = book?.book_id || book?.id;
    if (!id || seen.has(String(id)) || authorKey(book.author) !== key) continue;
    seen.add(String(id));
    books.push(book);
    if (!all && books.length === SHELF_LIMIT) break;
  }
  return books;
}

export function authorBookRating(value) {
  const stars = Number(value);
  return stars >= 1 && stars <= 5 ? stars.toFixed(1) : null;
}
