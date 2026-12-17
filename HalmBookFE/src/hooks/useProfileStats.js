import { useEffect, useState } from 'react';
import useReaderOwner from './useReaderOwner';
import axios from '../services/axiosClient';
import { getReaderOwner } from '../services/readerOwner';

const unavailable = { potatoBalance: '—', activeBooks: '—', availableVouchers: '—' };

export default function useProfileStats() {
    const owner = useReaderOwner();
    const [snapshot, setSnapshot] = useState(null);
    useEffect(() => {
        if (!owner?.startsWith('user:')) return;
        let pending;
        const refresh = async () => {
            pending?.abort();
            const request = new AbortController();
            pending = request;
            try {
                const { data } = await axios.get('/api/home/customer/sidebar', { signal: request.signal });
                if (!request.signal.aborted && getReaderOwner() === owner) {
                    setSnapshot({ owner, data });
                }
            } catch {
                if (!request.signal.aborted) setSnapshot(null);
            }
        };
        const events = ['halm-bookshelf-updated', 'halm-potato-updated', 'halm-vouchers-updated', 'halm-stats-updated', 'focus'];
        events.forEach(name => window.addEventListener(name, refresh));
        void refresh();
        return () => {
            pending?.abort();
            events.forEach(name => window.removeEventListener(name, refresh));
        };
    }, [owner]);
    return owner && snapshot?.owner === owner ? snapshot.data : unavailable;
}
