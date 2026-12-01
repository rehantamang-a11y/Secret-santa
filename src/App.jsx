import { useEffect } from 'react';
import { FestiveFrame } from './components/Festive.jsx';
import { useNavigation } from './navigation.jsx';
import { Home } from './pages/Home.jsx';
import { Exchange, MissingExchange } from './pages/Exchange.jsx';

const title = 'Secret Santa · Make it merry. Keep it secret.';

export function App() {
  const { address } = useNavigation();
  const [pathname, hash] = address.split('#');
  const route = pathname.match(/^\/(join|organizer)\/([a-zA-Z0-9_-]{16})\/?$/);

  useEffect(() => {
    document.title = title;
  }, [pathname]);

  useEffect(() => {
    if (pathname === '/' && (hash === 'create' || hash === 'main')) {
      document.getElementById(hash)?.scrollIntoView();
      return;
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, hash]);

  return <FestiveFrame>
    <main id="main" tabIndex={-1}>
      {pathname === '/' ? <Home /> : route ? <Exchange key={address} id={route[2]} organizer={route[1] === 'organizer'} keyValue={hash ?? ''} />
        : <MissingExchange />}
    </main>
  </FestiveFrame>;
}
