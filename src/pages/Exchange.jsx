import { useEffect, useRef, useState } from 'react';
import { api, exchangePath, joinPath } from '../api.js';
import { Icon } from '../components/Icon.jsx';
import { Confetti, SealedEnvelope, Snowfall } from '../components/Festive.jsx';
import { AppLink } from '../navigation.jsx';

export function Exchange({ id, organizer, keyValue }) {
  const [exchange, setExchange] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(true);
  const path = organizer ? `${exchangePath(id)}/organizer` : exchangePath(id);
  const authorization = organizer ? { Authorization: `Bearer ${keyValue}` } : {};

  useEffect(() => {
    let active = true;
    api(path, { headers: organizer ? { Authorization: `Bearer ${keyValue}` } : {} })
      .then((data) => { if (active) setExchange(data); })
      .catch((error) => { if (active) setLoadError(error.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [path, organizer, keyValue]);

  useEffect(() => {
    if (exchange) document.title = `${exchange.name} · Secret Santa`;
  }, [exchange]);

  if (busy) return <Flow><p className="loading paper" role="status">Opening your exchange…</p></Flow>;
  if (!exchange) return <MissingExchange message={loadError} />;
  if (organizer) return <Organizer id={id} exchange={exchange} reload={() => api(path, { headers: authorization })} />;
  return <Participant id={id} exchange={exchange} setExchange={setExchange} />;
}

function Flow({ label, children }) {
  return <div className="flow">
    <div className="flow-backdrop"><Snowfall /></div>
    <div className="flow-inner shell">
      {label && <p className="flow-label"><Icon name="snow" /> {label}</p>}
      {children}
    </div>
  </div>;
}

function Medallion({ name }) {
  return <span className="medallion"><Icon name={name} /></span>;
}

export function MissingExchange({ message = 'Check the invite link you received and try again.' }) {
  return <Flow><section className="paper flow-card candy-edge">
    <Medallion name="gift" />
    <h1>This invite needs a look.</h1>
    <p>{message}</p>
    <AppLink className="button green-button" href="/">Back to Secret Santa</AppLink>
  </section></Flow>;
}

function Organizer({ id, exchange, reload }) {
  const [people, setPeople] = useState(exchange.people);
  const [copyState, setCopyState] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const input = useRef(null);
  const copiedTimeout = useRef(null);
  const opened = people.filter((person) => person.claimed).length;
  const invite = new URL(joinPath(id), location.origin).href;
  useEffect(() => () => window.clearTimeout(copiedTimeout.current), []);

  async function copy() {
    let copied = false;
    try {
      await navigator.clipboard.writeText(invite);
      copied = true;
    } catch {
      input.current?.focus();
      input.current?.select();
      try { copied = document.execCommand('copy'); } catch { /* Keep the field selected for manual copying. */ }
    }
    setCopyState(copied ? 'Invite link copied.' : 'The link is selected and ready to copy.');
    window.clearTimeout(copiedTimeout.current);
    copiedTimeout.current = window.setTimeout(() => setCopyState(''), 2600);
  }

  async function refresh() {
    setRefreshing(true);
    setError('');
    try { setPeople((await reload()).people); }
    catch (error) { setError(error.message); }
    finally { setRefreshing(false); }
  }

  return <div className="organizer shell">
    <div className="organizer-banner">
      <div><p className="ready-label"><Icon name="check" /> Exchange ready</p>
        <h1>{exchange.name}</h1>
        <p>Send the invite to everyone in the exchange.</p>
      </div>
      <div className="organizer-image"><img src="/assets/christmas-letter.webp" alt="" /><Snowfall sparse /></div>
    </div>
    <div className="organizer-grid">
      <section className="paper share-card candy-edge">
        <Medallion name="link" />
        <h2>Share the invite</h2>
        <p>Everyone uses the same link to open their own draw.</p>
        <div className="copy-row">
          <input ref={input} aria-label="Participant invite link" value={invite} readOnly />
          <button className="button green-button" type="button" onClick={copy}>
            <Icon name={copyState === 'Invite link copied.' ? 'check' : 'copy'} /> {copyState === 'Invite link copied.' ? 'Copied' : 'Copy link'}
          </button>
        </div>
        <p className="sr-only" role="status">{copyState}</p>
        <AppLink className="text-button participant-link" href={joinPath(id)} target="_blank" rel="noopener">
          <Icon name="eye" /> Open participant view
        </AppLink>
        <p className="organizer-note"><Icon name="lock" /> Bookmark this page to check who’s opened their draw.</p>
      </section>
      <section className="paper progress-card">
        <div className="progress-heading"><h2>Draw progress</h2>
          <button className="text-button" type="button" onClick={refresh} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <p id="draw-progress" aria-live="polite">{opened} of {people.length} opened</p>
        <progress max={people.length} value={opened} aria-labelledby="draw-progress" />
        <ul className="status-list">
          {people.map((person) => <li key={person.id}><span>{person.name}</span>
            <span className={`person-status ${person.claimed ? 'opened' : ''}`}>
              {person.claimed ? <><Icon name="check" /> Opened</> : 'Waiting'}
            </span>
          </li>)}
        </ul>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </div>
  </div>;
}

function Participant({ id, exchange, setExchange }) {
  const [selected, setSelected] = useState('');
  const [confirmed, setConfirmed] = useState(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [hidden, setHidden] = useState(false);
  const heading = useRef(null);
  const timer = useRef(null);
  const step = exchange.draw ? (hidden ? 'hidden' : 'draw') : confirmed ? 'confirm' : 'pick';
  const label = exchange.demo ? `Demo exchange · ${exchange.name}` : exchange.name;
  const available = exchange.people.some((person) => !person.claimed);
  const filtered = exchange.people.filter((person) => person.name.toLowerCase().includes(search.trim().toLowerCase()));

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function unwrap() {
    if (opening) return;
    setError('');
    setOpening(true);
    try {
      const { draw } = await api(`${exchangePath(id)}/reveal`, { body: { personId: confirmed.id } });
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduced) await new Promise((resolve) => { timer.current = window.setTimeout(resolve, 565); });
      setOpening(false);
      setCelebrating(!reduced);
      setExchange({ ...exchange, draw });
    } catch (error) {
      setOpening(false);
      setError(error.message);
      if (error.status === 409) {
        try {
          setExchange(await api(exchangePath(id)));
          setConfirmed(null);
          setSelected('');
        } catch { /* Let the participant retry if the refresh failed. */ }
      }
    }
  }

  return <Flow label={label}>
    <section className={`paper flow-card candy-edge ${step === 'draw' ? 'result-card' : ''}`}>
      {step === 'draw' ? <>
        <p className="result-greeting">{exchange.draw.giver}, you’re gifting to…</p>
        <div className={`gift-tag ${celebrating ? 'gift-tag-arrival' : ''}`}>
          <div className="tag-ribbon" aria-hidden="true" />
          <span className="tag-star" aria-hidden="true">✦</span>
          <h1 ref={heading} tabIndex={-1}>{exchange.draw.recipient}</h1>
          <span className="tag-star" aria-hidden="true">✦</span>
        </div>
        <p>Keep it a secret until the exchange.</p>
        <button className="button soft-button full-width" type="button" onClick={() => { setHidden(true); setCelebrating(false); }}>
          <Icon name="lock" /> Hide my draw
        </button>
        {celebrating && <Confetti />}
      </> : step === 'hidden' ? <>
        <Medallion name="lock" />
        <h1 ref={heading} tabIndex={-1}>Tucked away for now.</h1>
        <p>Open this invite in the same browser to see your draw again.</p>
        <button className="button green-button full-width" type="button" onClick={() => setHidden(false)}>
          <Icon name="gift" /> Show my draw
        </button>
      </> : step === 'confirm' ? <>
        <SealedEnvelope opening={opening} />
        <h1 ref={heading} tabIndex={-1}>Ready, {confirmed.name}?</h1>
        <p>Check that this is your name. Once opened, your draw stays with this browser.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button red-button full-width" type="button" disabled={opening} onClick={unwrap}>
          <Icon name="gift" /> {opening ? 'Unwrapping…' : 'Unwrap my draw'}
        </button>
        <button className="text-button pick-again" type="button" disabled={opening} onClick={() => { setConfirmed(null); setError(''); }}>
          Choose a different name
        </button>
      </> : <>
        <Medallion name="gift" />
        <h1 ref={heading} tabIndex={-1}>{available ? 'Find your name' : 'All draws are opened'}</h1>
        <p>{available ? (exchange.demo ? 'Pick any name to try the reveal.' : 'Pick your own name to open your Secret Santa draw.')
          : 'If you’ve already opened your draw, return using the same browser.'}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {available ? <form onSubmit={(event) => {
          event.preventDefault();
          const person = exchange.people.find((item) => item.id === selected && !item.claimed);
          if (person) { setConfirmed(person); setError(''); }
        }}>
          {exchange.people.length > 8 && <>
            <label className="sr-only" htmlFor="find-name">Search names</label>
            <input id="find-name" className="name-search" type="search" placeholder="Search names" value={search} onChange={(event) => {
              const query = event.target.value;
              setSearch(query);
              if (!exchange.people.find((person) => person.id === selected)?.name.toLowerCase().includes(query.trim().toLowerCase())) setSelected('');
            }} />
          </>}
          <fieldset>
            <legend className="sr-only">Pick your name</legend>
            <div className="name-grid">
              {filtered.map((person) => <label className="name-option" key={person.id}>
                <input type="radio" name="participant" value={person.id} disabled={Boolean(person.claimed)}
                  onChange={() => setSelected(person.id)} checked={selected === person.id} />
                <span className="name-tile"><span className="initial" aria-hidden="true">{[...person.name][0].toLocaleUpperCase()}</span>
                  <span className="tile-name">{person.name}{Boolean(person.claimed) && <small>Opened</small>}</span>
                  <Icon name="check" className="selected-mark" />
                </span>
              </label>)}
            </div>
            {!filtered.length && <p className="filter-empty" role="status">No names match your search.</p>}
          </fieldset>
          <button className="button green-button full-width" type="submit" disabled={!selected}>Continue</button>
        </form> : <AppLink className="button green-button" href="/">Back to Secret Santa</AppLink>}
      </>}
    </section>
    {exchange.demo && <AppLink className="text-button new-exchange" href="/#create"><Icon name="plus" /> Create your own exchange</AppLink>}
  </Flow>;
}
