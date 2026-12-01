import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AppLink } from '../navigation.jsx';
import { Icon } from './Icon.jsx';

const SnowContext = createContext(true);
const motionQuery = '(prefers-reduced-motion: reduce)';
const snowKey = 'secret-santa-snow';

function initialSnow() {
  try { return localStorage.getItem(snowKey) !== 'off'; }
  catch { return true; }
}

const snowflakes = Array.from({ length: 34 }, (_, index) => ({
  '--x': `${(index * 23.71 + 2) % 100}%`,
  '--size': `${2 + index % 5}px`,
  '--delay': `${-(index * 1.39) % 19}s`,
  '--speed': `${10 + (index * 3) % 14}s`,
  '--drift': `${(index % 2 ? 1 : -1) * (16 + index % 9 * 5)}px`,
  '--opacity': `${.29 + (index % 7) * .10}`,
}));

export function Snowfall({ className = '', sparse = false }) {
  const enabled = useContext(SnowContext);
  if (!enabled) return null;
  return <div className={`snowfall ${className}`} aria-hidden="true">
    {snowflakes.slice(0, sparse ? 18 : snowflakes.length).map((style, index) => <span key={index} style={style} />)}
  </div>;
}

export function FestiveFrame({ children }) {
  const [snow, setSnow] = useState(initialSnow);
  const [reduced, setReduced] = useState(() => matchMedia(motionQuery).matches);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState('');
  const audio = useRef(null);
  const playRequest = useRef(false);
  const snowEnabled = snow && !reduced;

  useEffect(() => {
    const query = matchMedia(motionQuery);
    const onChange = (event) => setReduced(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  async function toggleMusic() {
    if (playRequest.current) return;
    setAudioError('');
    if (!audio.current.paused) return audio.current.pause();
    playRequest.current = true;
    try {
      audio.current.volume = .38;
      await audio.current.play();
    } catch {
      setAudioError('Music couldn’t play. Try again.');
    } finally {
      playRequest.current = false;
    }
  }

  function toggleSnow() {
    const next = !snow;
    setSnow(next);
    try { localStorage.setItem(snowKey, next ? 'on' : 'off'); } catch { /* Keep the in-memory setting. */ }
  }

  return <SnowContext.Provider value={snowEnabled}>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="masthead">
      <div className="masthead-inner shell">
        <AppLink className="wordmark" href="/">
          <span className="brand-mark"><Icon name="gift" /></span><span>Secret Santa</span>
        </AppLink>
        <div className="ambience" aria-label="Holiday effects">
          <button className="ambience-button" type="button" aria-label="Holiday music" aria-pressed={playing} onClick={toggleMusic}>
            <Icon name="music" /><span>Music {playing ? 'on' : 'off'}</span>
          </button>
          <button className="ambience-button snow-switch" type="button" aria-label="Snowfall" aria-pressed={snowEnabled} disabled={reduced}
            title={reduced ? 'Snow is paused by your reduced-motion setting' : undefined} onClick={toggleSnow}>
            <Icon name="snow" /><span>Snow {snowEnabled ? 'on' : 'off'}</span>
          </button>
        </div>
        <audio ref={audio} src="/assets/holiday-music.mp3" preload="none" loop
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setPlaying(false)} />
      </div>
      {audioError && <p className="effect-error" role="status">{audioError}</p>}
    </header>
    {children}
    <footer className="footer">
      <div className="shell footer-inner"><AppLink className="footer-mark" href="/"><Icon name="snow" /> Secret Santa</AppLink></div>
    </footer>
  </SnowContext.Provider>;
}

export function SealedEnvelope({ opening = false }) {
  return <div className={`envelope ${opening ? 'envelope-opening' : ''}`} aria-hidden="true">
    <div className="envelope-back" />
    <div className="envelope-letter"><Icon name="sparkle" /></div>
    <div className="envelope-folds" />
    <div className="envelope-flap"><span className="wax-seal">✦</span></div>
  </div>;
}

const confettiColors = ['#c7383e', '#eab961', '#2a6146', '#ef9c89'];
export function Confetti() {
  return <div className="confetti" aria-hidden="true">
    {Array.from({ length: 32 }, (_, index) => {
      const angle = index * Math.PI / 16;
      const reach = 100 + (index * 37) % 190;
      return <i key={index} style={{
        '--x': `${Math.cos(angle) * reach}px`,
        '--y': `${Math.sin(angle) * reach * .66 + 46}px`,
        '--spin': `${index * 49 % 560 - 280}deg`,
        '--tint': confettiColors[index % confettiColors.length],
        '--delay': `${(index * 41) % 145}ms`,
      }} />;
    })}
  </div>;
}
