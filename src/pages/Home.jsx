import { useState } from 'react';
import { api, joinPath } from '../api.js';
import { Icon } from '../components/Icon.jsx';
import { Snowfall } from '../components/Festive.jsx';
import { ExchangeForm } from '../components/ExchangeForm.jsx';
import { useNavigation } from '../navigation.jsx';

const steps = [
  ['link', 'Send one link', 'Share the same invite with everyone in the group chat.'],
  ['gift', 'Let everyone unwrap', 'Each guest picks their name and privately sees who they’re gifting to.'],
];

export function Home() {
  const { navigate } = useNavigation();
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState('');

  async function startDemo() {
    setDemoBusy(true);
    setError('');
    try {
      const exchange = await api('/api/demo', { body: {} });
      navigate(joinPath(exchange.id));
    } catch (error) {
      setError(error.message);
      setDemoBusy(false);
    }
  }

  return <>
    <section className="hero shell" aria-labelledby="hero-heading">
      <div className="hero-copy">
        <h1 id="hero-heading">Make it merry.<br/><em>Keep it secret.</em></h1>
        <p>Bring your people together for a Christmas gift exchange. One invite link, one surprise for everyone.</p>
        <div className="hero-actions">
          <a className="button red-button" href="#create"><Icon name="gift" /> Create an exchange</a>
          <button className="text-button demo-button" type="button" disabled={demoBusy} onClick={startDemo}>
            {demoBusy ? 'Opening demo…' : 'Try the demo'}
          </button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="stamp-frame">
          <div className="stamp-picture">
            <img src="/assets/christmas-gift.webp" alt="" fetchPriority="high" />
            <Snowfall />
          </div>
        </div>
        <span className="hero-glint first-glint">✦</span>
        <span className="hero-glint second-glint">✧</span>
        <span className="stamp-seal"><Icon name="snow" /></span>
      </div>
    </section>

    <section id="create" className="setup" aria-labelledby="setup-heading">
      <Snowfall className="setup-snow" sparse />
      <div className="setup-inner shell">
        <ExchangeForm />
        <aside className="setup-guide" aria-labelledby="setup-guide-heading">
          <div className="setup-letter">
            <img src="/assets/christmas-letter.webp" alt="" width={850} height={638} loading="lazy" />
          </div>
          <div className="setup-guide-copy">
            <h3 id="setup-guide-heading">What happens next?</h3>
            <ol className="setup-steps">
              {steps.map(([icon, title, text]) => <li key={icon}>
                <span className="step-icon"><Icon name={icon} /></span>
                <div><strong>{title}</strong><p>{text}</p></div>
              </li>)}
            </ol>
          </div>
        </aside>
      </div>
    </section>
  </>;
}
