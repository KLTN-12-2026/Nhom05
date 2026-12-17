import type { UploadedBook } from './uploadBookService';

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('HALM_APP_PERSONAL_FILES', 1);
    request.onupgradeneeded = () => { request.result.createObjectStore('files'); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function fileTransaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const request = run(tx.objectStore('files'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Không lưu được tệp sách.'));
    });
  } finally { db.close(); }
}

export async function persistPersonalBookFile(account: string, book: UploadedBook, uri: string): Promise<Partial<UploadedBook>> {
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Không đọc được tệp đã chọn.');
  const blob = await response.blob();
  if (!blob.size) throw new Error('Tệp sách trống.');
  const localFileKey = JSON.stringify([account, book.id]);
  await fileTransaction('readwrite', store => store.put(blob, localFileKey));
  return { localFileKey, fileUri: undefined };
}

export async function openPersonalBookFile(book: UploadedBook, account: string) {
  if (!book.localFileKey) return { uri: book.fileUri, release: () => {} };
  if (book.localFileKey !== JSON.stringify([account, book.id])) throw new Error('Tệp không thuộc tài khoản hiện tại.');
  const blob = await fileTransaction<Blob | undefined>('readonly', store => store.get(book.localFileKey!));
  if (!blob?.size) throw new Error('Không tìm thấy tệp gốc. Vui lòng tải lại sách.');
  const uri = URL.createObjectURL(blob);
  return { uri, release: () => URL.revokeObjectURL(uri) };
}
