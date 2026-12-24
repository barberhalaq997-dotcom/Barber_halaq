import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const registration of registrations) {
        const scriptUrl =
          registration.active?.scriptURL ??
          registration.waiting?.scriptURL ??
          registration.installing?.scriptURL ??
          '';
        if (scriptUrl.includes('dev-sw.js')) {
          void registration.unregister();
        }
      }
    })
    .catch(() => {
      // Ignore restricted iframe environments
    });
}

createRoot(document.getElementById('root')!).render(<App />);
