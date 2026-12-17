import { useEffect, useMemo, useState } from 'react';
import { type BookData, useAppNavigation } from '../navigation';
import { readReaderShelf } from '../personalLibrary';
import { useReaderAccount } from '../useReaderAccount';
import { HomeBookItem, recommendHomeBooks } from './homeData';

export function useRecommendedBooks(books: HomeBookItem[], limit: number, refreshKey = 0) {
  const { isLoggedIn } = useAppNavigation();
  const account = useReaderAccount(isLoggedIn);
  const [recent, setRecent] = useState<{ account: string; history: BookData[] }>();
  useEffect(() => {
    if (!account) return;
    let active = true;
    void readReaderShelf(account).then(({ history }) => {
      if (active) setRecent({ account, history });
    }).catch(() => { if (active) setRecent(undefined); });
    return () => { active = false; };
  }, [account, refreshKey]);
  return useMemo(() => recommendHomeBooks(books, recent?.account === account ? recent.history : [], limit),
    [books, account, recent, limit]);
}
