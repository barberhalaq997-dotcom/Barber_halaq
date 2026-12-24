import { useEffect, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { BarberView } from './components/BarberView';
import { CustomerView } from './components/CustomerView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { auth, testConnection } from './lib/firebase';

function isBarberRoute(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '');
  return path === '/barber' || path.startsWith('/barber/');
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [onBarberPage, setOnBarberPage] = useState(() => isBarberRoute());

  useEffect(() => {
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    const onPopState = () => setOnBarberPage(isBarberRoute());
    window.addEventListener('popstate', onPopState);
    return () => {
      unsubscribe();
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  return (
    <ErrorBoundary>
      {onBarberPage ? (
        <BarberView authReady={authReady} user={user} />
      ) : (
        <CustomerView authReady={authReady} user={user} />
      )}
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
