import { useEffect, useRef, useState } from 'react';
import { SignSpeakError } from '../../shared/signspeak.ts';
import type { useSignSpeak } from '../useSignSpeak.ts';

const KEY = /^s8k_(?:sk|pk)_[A-Za-z0-9_-]{8,200}$/;

export function KeyDialog({ api, onClose }: { api: ReturnType<typeof useSignSpeak>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);

  const submit = async () => {
    const key = value.trim();
    if (!KEY.test(key)) return setProblem('A Sign-Speak key starts with s8k_sk_ or s8k_pk_.');
    setBusy(true);
    setProblem('');
    try {
      await api.connect(key);
      onClose();
    } catch (error) {
      setProblem(error instanceof SignSpeakError ? `${error.message} (${error.code})` : 'The key could not be checked.');
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} className="key" aria-labelledby="key-title" onClose={onClose}>
      <h2 id="key-title">{api.live ? 'Live IRIS 5 is on' : 'Turn on live IRIS 5'}</h2>
      {api.backend === 'keyed' && !api.ownKey ? (
        <p>This server already has a Sign-Speak key. Samples, your camera and your uploads all go to IRIS 5.</p>
      ) : api.ownKey ? (
        <p>Your key is in this tab only. It is gone when you reload or turn it off.</p>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <p>
            Demo mode plays scripted samples. With a key, the same buttons call the real API.{' '}
            {api.direct
              ? 'On this hosted page the key goes straight from your browser to api.sign-speak.com. Use a publishable key with a quota if you can.'
              : 'The key goes to the SignDesk server with each request and is never written down there.'}
          </p>
          <label htmlFor="key">Sign-Speak API key</label>
          <input
            id="key" type="password" autoComplete="off" spellCheck={false} value={value}
            aria-describedby="key-problem" onChange={(event) => setValue(event.target.value)}
          />
          <p id="key-problem" className="problem" role="alert">{problem}</p>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Checking the key…' : 'Check and turn on'}</button>
        </form>
      )}
      <div className="row">
        {api.ownKey && <button type="button" onClick={() => { api.disconnect(); onClose(); }}>Turn off and forget my key</button>}
        <button type="button" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}
