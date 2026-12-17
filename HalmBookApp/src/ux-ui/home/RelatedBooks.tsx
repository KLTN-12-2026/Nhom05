import { useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchApiWithFallback } from '../apiService';
import { useAppNavigation } from '../navigation';
import HomeBookCover from './HomeBookCover';
import { HomeBookItem, readHomePage } from './homeData';

type Props = { authorBookId: string; cartIds?: never } | { cartIds: string[]; authorBookId?: never };

export default function RelatedBooks({ authorBookId, cartIds }: Props) {
  const { navigate, isDarkMode } = useAppNavigation();
  const [books, setBooks] = useState<HomeBookItem[]>([]);
  const [all, setAll] = useState(false);
  const key = JSON.stringify(cartIds ?? []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const ids: string[] = JSON.parse(key);
      const skip = new Set(authorBookId ? [authorBookId] : ids);
      const path = authorBookId
        ? '/api/home/books/' + encodeURIComponent(authorBookId) + '/author-books?all=true'
        : '/api/home/books/recommendations?limit=12&cartBookIds=' + ids.map(encodeURIComponent).join(',');
      const res = await fetchApiWithFallback(path, { signal });
      if (!authorBookId) {
        const token = await AsyncStorage.getItem('userToken');
        if (!token || signal.aborted) return;
        const shelf = await fetchApiWithFallback<any[]>('/api/home/bookshelf', {
          signal, headers: { Authorization: 'Bearer ' + token },
        });
        for (const row of shelf.data) {
          if ((row.forever || row.isForever || row.remainingDays > 1000) && (!row.status || row.status === 'ACTIVE'))
            skip.add(String(row.bookId ?? row.book_id));
        }
      }
      const rows = readHomePage(res.data, res.baseUrl).books.filter(book => {
        if (skip.has(book.id)) return false;
        skip.add(book.id);
        return true;
      });
      if (!signal.aborted) setBooks(authorBookId ? rows : rows.slice(0, 6));
    }
    void load().catch(() => { if (!signal.aborted) setBooks([]); });
    return () => controller.abort();
  }, [authorBookId, key]);
  if (!books.length) return null;
  const color = isDarkMode ? '#F7F5F0' : '#242321';
  return <View style={{ paddingVertical: 14 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
      <Text style={{ fontSize: 16, fontWeight: '700', color }}>{authorBookId ? 'Sách cùng tác giả' : 'Có thể bạn thích'}</Text>
      {books.length > 8 && <Text onPress={() => setAll(value => !value)} style={{ color }}>{all ? 'Thu gọn' : 'Xem thêm ›'}</Text>}
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
      {(all ? books : books.slice(0, 8)).map(book =>
        <TouchableOpacity key={book.id} style={{ width: 104 }} activeOpacity={0.8}
          accessibilityRole="button" onPress={() => navigate('bookDetail', book)}>
          <View style={{ height: 144 }}><HomeBookCover book={book} /></View>
          <Text numberOfLines={2} style={{ color, fontSize: 13, fontWeight: '600', marginTop: 6 }}>{book.title}</Text>
        </TouchableOpacity>)}
    </ScrollView>
  </View>;
}
