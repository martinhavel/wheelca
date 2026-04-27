'use client';
import { useEffect } from 'react';

// Registers /sw.js once on mount. No-op when service workers aren't
// supported (older browsers, http://, some incognito modes).
export default function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') return;
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Registration can fail on file://, in private mode, or behind some
      // proxies; OfflineManager already handles 'no controller' gracefully.
    });
  }, []);
  return null;
}
