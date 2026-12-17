import { useEffect, useReducer, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { getAuthToken, getAdminAuthToken, isTokenValid } from '../services/authToken';
import { onRealtime, startRealtime } from '../services/realtime';
import { apiUrl } from '../config/api';

export function useRealtimeSession() {
  const admin = useLocation().pathname.startsWith('/admin');
  useRealtime('WALLET PROFILE VOUCHERS PROMOTIONS ACCESS', () => {
    if (!admin) window.dispatchEvent(new Event('halm-stats-updated'));
  });
  useEffect(() => {
    let current, stop;
    const sync = () => {
      const raw = admin ? getAdminAuthToken() : getAuthToken();
      const token = raw && isTokenValid(raw) ? raw : null;
      if (token === current) return;
      stop?.();
      current = token;
      stop = startRealtime(apiUrl('/api/home/events'), token);
    };
    const events = ['storage', 'halm-auth-change', 'halm-session-updated', 'halm-auth-success', 'halm-auth-expired', 'focus'];
    events.forEach(name => window.addEventListener(name, sync));
    sync();
    const checkExpiry = setInterval(sync, 15000);
    return () => {
      stop?.();
      clearInterval(checkExpiry);
      events.forEach(name => window.removeEventListener(name, sync));
    };
  }, [admin]);
}

export function useRealtime(topics, refresh) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useEffect(() => onRealtime(topics, changes => latest.current(changes)), [topics]);
}

export function useRealtimeRevision(topics) {
  const [revision, increment] = useReducer(n => n + 1, 0);
  useRealtime(topics, increment);
  return revision;
}
