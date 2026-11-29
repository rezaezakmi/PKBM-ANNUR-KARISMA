import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { listPendingMutations, registerBackgroundSync } from './utils/offlineSyncQueue';

// Daftarkan Service Worker PWA (dengan Background Sync) agar aplikasi tetap cepat saat offline
// dan otomatis mengunggah perubahan warga belajar ke Firestore saat koneksi kembali stabil.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    let hadExistingController = Boolean(navigator.serviceWorker.controller);
    let reloadingForSwUpdate = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadExistingController) {
        hadExistingController = true;
        return;
      }
      if (!reloadingForSwUpdate) {
        reloadingForSwUpdate = true;
        window.location.reload();
      }
    });

    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          void listPendingMutations().then((pending) => {
            if (pending.length > 0) {
              void registerBackgroundSync();
            }
          });
          let lastUpdateCheck = Date.now();
          const triggerSwUpdateCheck = () => {
            const now = Date.now();
            if (now - lastUpdateCheck < 60_000) return;
            lastUpdateCheck = now;
            registration.update().catch(() => {});
          };
          window.addEventListener('focus', triggerSwUpdateCheck);
          window.addEventListener('online', triggerSwUpdateCheck);
          window.setInterval(() => {
            registration.update().catch(() => {});
          }, 15 * 60 * 1000);
        }
      },
      onRegisterError() {
        // Fallback sinkronisasi tetap berjalan via event online + IndexedDB saat SW dibatasi sandbox
      },
    });
  } catch {
    // Abaikan jika browser membatasi pendaftaran Service Worker
  }
}

createRoot(document.getElementById('root')!).render(<App />);
