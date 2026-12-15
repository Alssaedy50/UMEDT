import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Inside native Capacitor Android APK, unregister stale PWA Service Workers so APK updates always render immediately
if (typeof window !== 'undefined') {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  const isNative = Boolean(cap?.isNativePlatform?.() || window.location.protocol === 'capacitor:');
  if (isNative && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => void reg.unregister());
    }).catch(() => {});
    if ('caches' in window) {
      void window.caches.keys().then((keys) => {
        keys
          .filter((k) => k.startsWith('workbox-precache'))
          .forEach((k) => void window.caches.delete(k));
      }).catch(() => {});
    }
  }
}

createRoot(document.getElementById('root')!).render(<App />);
