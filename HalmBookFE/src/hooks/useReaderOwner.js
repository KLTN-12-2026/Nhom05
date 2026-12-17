import { useSyncExternalStore } from 'react';
import { getReaderOwner } from '../services/readerOwner.js';

function subscribe(listener) {
    const events = ['storage', 'halm-auth-change', 'halm-auth-success', 'halm-auth-expired', 'halm-open-auth-modal'];
    events.forEach(event => window.addEventListener(event, listener));
    // Also detect token expiry and callers that update storage without emitting an auth event.
    const timer = window.setInterval(listener, 1000);
    return () => {
        events.forEach(event => window.removeEventListener(event, listener));
        window.clearInterval(timer);
    };
}

export default function useReaderOwner() {
    return useSyncExternalStore(subscribe, getReaderOwner, () => null);
}
