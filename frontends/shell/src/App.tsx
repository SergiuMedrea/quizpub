import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import './shell.css';

/**
 * The shell owns only the page frame and the navigation. The two screens are separate
 * micro frontends, loaded at runtime with Module Federation (see vite.config.ts):
 *
 *   #/host  -> quizHost/App    (frontends/host,   served from /mfe/host/)
 *   #/play  -> quizPlayer/App  (frontends/player, served from /mfe/player/)
 */
const HostApp = lazy(() => import('quizHost/App'));
const PlayerApp = lazy(() => import('quizPlayer/App'));

type Route = 'host' | 'play';
const readRoute = (): Route => (window.location.hash === '#/host' ? 'host' : 'play');

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return (
    <div className="page">
      <header>
        <strong>QuizPub</strong>
        <nav>
          <a href="#/play" className={route === 'play' ? 'active' : ''}>
            Play
          </a>
          <a href="#/host" className={route === 'host' ? 'active' : ''}>
            Host a quiz
          </a>
        </nav>
      </header>
      <main>
        {/* One boundary per remote: if a micro frontend is down, the rest of the page still works. */}
        <RemoteBoundary key={route} name={route === 'host' ? 'host' : 'player'}>
          <Suspense fallback={<p>Loading...</p>}>{route === 'host' ? <HostApp /> : <PlayerApp />}</Suspense>
        </RemoteBoundary>
      </main>
    </div>
  );
}

class RemoteBoundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="error">The {this.props.name} micro frontend is not available right now. Try again in a moment.</p>
    ) : (
      this.props.children
    );
  }
}
