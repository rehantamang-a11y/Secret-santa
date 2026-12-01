import { useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useNavigation } from '../navigation.jsx';
import { Icon } from './Icon.jsx';

const nameKey = (name) => name.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

export function ExchangeForm() {
  const { navigate } = useNavigation();
  const [name, setName] = useState('');
  const [people, setPeople] = useState([{ id: 1, name: '' }, { id: 2, name: '' }]);
  const [invalid, setInvalid] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pasteError, setPasteError] = useState('');
  const [pasted, setPasted] = useState('');
  const nextId = useRef(3);
  const focusNext = useRef(null);
  const fields = useRef(new Map());
  const group = useRef(null);
  const dialog = useRef(null);
  const filled = people.filter((person) => person.name.trim());

  useLayoutEffect(() => {
    if (focusNext.current === null) return;
    fields.current.get(focusNext.current)?.focus();
    focusNext.current = null;
  }, [people]);

  function clearError() {
    setInvalid(null);
    setError('');
  }

  function addPerson() {
    const id = nextId.current++;
    focusNext.current = id;
    clearError();
    setPeople([...people, { id, name: '' }]);
  }

  function removePerson(index) {
    focusNext.current = (people[index + 1] ?? people[index - 1]).id;
    setPeople(people.filter((_, position) => position !== index));
    clearError();
  }

  function addPastedNames(event) {
    event.preventDefault();
    const source = pasted.trim();
    const names = source.split(source.includes('\n') ? /\r?\n/ : /,/).map((value) => value.trim()).filter(Boolean);
    if (!names.length) return setPasteError('Paste at least one name.');
    if (names.some((value) => value.length > 45)) return setPasteError('Use up to 45 characters per name.');
    if (filled.length + names.length > 50) return setPasteError('You can add up to 50 people.');
    const queue = [...names];
    const updated = people.map((person) => !person.name.trim() && queue.length ? { ...person, name: queue.shift() } : person);
    updated.push(...queue.map((value) => ({ id: nextId.current++, name: value })));
    setPeople(updated);
    clearError();
    dialog.current.close();
  }

  async function create(event) {
    event.preventDefault();

    function showError(fieldId, message) {
      setInvalid(fieldId);
      setError(message);
      const field = fieldId === 'group' ? group.current : fields.current.get(fieldId);
      field?.focus();
    }

    if (!name.trim()) return showError('group', 'Give your exchange a group name.');
    if (filled.length < 2) return showError(people.find((person) => !person.name.trim()).id, 'Add at least two guests.');
    const seen = new Set();
    for (const person of filled) {
      const key = nameKey(person.name);
      if (seen.has(key)) return showError(person.id, 'Each name needs to be unique. Try adding a last initial.');
      seen.add(key);
    }

    clearError();
    setBusy(true);
    try {
      const body = { name, people: filled.map((person) => person.name) };
      const exchange = await api('/api/exchanges', { body });
      navigate(`/organizer/${exchange.id}#${exchange.organizer}`);
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  return <div className="paper setup-card candy-edge">
    <div className="setup-card-heading">
      <h2 id="setup-heading">Create your exchange</h2>
      <p>Give your group a name and add at least two guests.</p>
    </div>
    <form onSubmit={create} noValidate>
      <label className="field-label" htmlFor="group-name">Group name</label>
      <input id="group-name" ref={group} placeholder="e.g. The Mistletoe Club" value={name} maxLength={70}
        aria-invalid={invalid === 'group' || undefined} required onChange={(event) => { setName(event.target.value); clearError(); }} />
      <fieldset className="people-fields">
        <legend className="sr-only">Guest list</legend>
        <div className="fieldset-heading">
          <p className="field-label" aria-hidden="true">Guest list</p>
          <button className="text-button paste-button" type="button" onClick={() => { setPasted(''); setPasteError(''); dialog.current.showModal(); }}>
            <Icon name="list" /> Paste names
          </button>
        </div>
        <div className="guest-roster">
          {people.map((person, index) => <div className="name-row" key={person.id}>
            <span className="name-index" aria-hidden="true">{index + 1}</span>
            <input ref={(node) => { if (node) fields.current.set(person.id, node); else fields.current.delete(person.id); }}
              aria-label={`Guest ${index + 1}`} aria-invalid={invalid === person.id || undefined} value={person.name}
              maxLength={45} placeholder={['e.g. Alex', 'e.g. Jamie'][index] ?? 'Enter a name'}
              onChange={(event) => {
                setPeople(people.map((entry) => entry.id === person.id ? { ...entry, name: event.target.value } : entry));
                clearError();
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (people[index + 1]) fields.current.get(people[index + 1].id)?.focus();
                else if (person.name.trim() && people.length < 50) addPerson();
              }} />
            {people.length > 2 && <button className="icon-button remove-person" type="button"
              aria-label={person.name.trim() ? `Remove ${person.name.trim()}` : `Remove guest ${index + 1}`}
              onClick={() => removePerson(index)}><Icon name="close" /></button>}
          </div>)}
          <div className="roster-toolbar">
            <button className="text-button add-button" type="button" disabled={people.length >= 50} onClick={addPerson}>
              <Icon name="plus" /> Add a guest
            </button>
            <span className="guest-count" role="status">{filled.length} {filled.length === 1 ? 'guest' : 'guests'} added</span>
          </div>
        </div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button red-button full-width create-button" type="submit" disabled={busy}>
        <Icon name="link" /> {busy ? 'Drawing names…' : 'Create invite link'}
      </button>
    </form>

    <dialog className="paper paste-dialog" ref={dialog} aria-labelledby="paste-heading">
      <div className="dialog-header"><h2 id="paste-heading">Paste your guest list</h2>
        <button className="icon-button" type="button" aria-label="Close" onClick={() => dialog.current.close()}><Icon name="close" /></button>
      </div>
      <p id="paste-help">Enter one name per line, or separate names with commas.</p>
      <form onSubmit={addPastedNames}>
        <label className="sr-only" htmlFor="pasted-names">Guest names</label>
        <textarea id="pasted-names" value={pasted} onChange={(event) => { setPasted(event.target.value); setPasteError(''); }}
          aria-describedby="paste-help" autoFocus rows={6} maxLength={3000} placeholder={'Aditi\nSam\nJamie'} />
        {pasteError && <p className="error" role="alert">{pasteError}</p>}
        <button className="button green-button full-width" type="submit">Add names</button>
      </form>
    </dialog>
  </div>;
}
