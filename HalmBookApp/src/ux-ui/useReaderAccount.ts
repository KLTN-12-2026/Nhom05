import { useEffect, useState } from 'react';
import { getAuthenticatedReaderAccount } from './readerAccount';

export function useReaderAccount(isLoggedIn: boolean) {
  const [account, setAccount] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let checking = false;
    const refresh = async () => {
      if (checking) return;
      checking = true;
      try {
        const next = isLoggedIn ? await getAuthenticatedReaderAccount() : null;
        if (active) setAccount(next);
      } catch { if (active) setAccount(null); }
      finally { checking = false; }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 1000);
    return () => { active = false; clearInterval(timer); };
  }, [isLoggedIn]);
  return isLoggedIn ? account : null;
}
