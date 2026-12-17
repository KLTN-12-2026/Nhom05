import * as FileSystem from 'expo-file-system/legacy';
import type { UploadedBook } from './uploadBookService';

export async function persistPersonalBookFile(account: string, book: UploadedBook, uri: string): Promise<Partial<UploadedBook>> {
  if (!FileSystem.documentDirectory) throw new Error('Không thể mở bộ nhớ tài liệu.');
  const directory = `${FileSystem.documentDirectory}personal-books/${encodeURIComponent(account)}/`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const extension = /\.epub$/i.test(book.fileName) ? 'epub' : 'pdf';
  const fileUri = `${directory}${encodeURIComponent(book.id)}.${extension}`;
  await FileSystem.copyAsync({ from: uri, to: fileUri });
  return { fileUri };
}

export async function openPersonalBookFile(book: UploadedBook, _account: string) {
  return { uri: book.fileUri, release: () => {} };
}
