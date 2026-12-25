import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SIGN_SPEAK_BASE, SignSpeakClient, type Exchange } from '../shared/signspeak.ts';
import { createSimulator } from '../shared/simulator.ts';
import recorded from './recorded.json';

export type Backend = 'checking' | 'none' | 'keyless' | 'keyed';

/**
 * Picks the transport:
 *   no key anywhere             -> simulator
 *   SignDesk server is running  -> its proxy (server key, or the visitor's key per request)
 *   static hosting + own key    -> straight to api.sign-speak.com, which allows any origin
 * The visitor's key is React state: gone on reload, never stored.
 */
export function useSignSpeak() {
  const [backend, setBackend] = useState<Backend>('checking');
  const [key, setKey] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  // Calls that finish after a visit was erased belong to nobody and are dropped.
  const [visit, setVisit] = useState(0);
  const currentVisit = useRef(0);

  useEffect(() => {
    let current = true;
    // On a static host this is the file public/api/config, which says there is no server.
    fetch('./api/config')
      .then((response) => response.json())
      .then((config: { app?: string; serverKey?: boolean }) =>
        config.app === 'signdesk' ? (config.serverKey ? 'keyed' : 'keyless') : 'none')
      .catch(() => 'none' as const)
      .then((found) => current && setBackend(found));
    return () => { current = false; };
  }, []);

  const live = key !== '' || backend === 'keyed';
  const direct = backend === 'none';

  const makeClient = useCallback((ownKey: string) => {
    const onExchange = (exchange: Exchange) => {
      if (currentVisit.current === visit) setExchanges((list) => [exchange, ...list].slice(0, 60));
    };
    if (!ownKey && backend !== 'keyed') {
      return new SignSpeakClient({ baseUrl: SIGN_SPEAK_BASE, fetch: createSimulator({ recorded: recorded.scenarios }), simulated: true, onExchange });
    }
    return new SignSpeakClient({
      baseUrl: direct ? SIGN_SPEAK_BASE : new URL('./api/v1', document.baseURI).href,
      fetch: (input, init) => fetch(input, init),
      headers: ownKey ? (direct ? { Authorization: `Bearer ${ownKey}` } : { 'x-signspeak-key': ownKey }) : {},
      onExchange,
    });
  }, [backend, direct, visit]);

  const client = useMemo(() => makeClient(key), [makeClient, key]);

  /** Checks the key with a free call before switching to live. */
  const connect = useCallback(async (candidate: string) => {
    await makeClient(candidate).listModels();
    setKey(candidate);
  }, [makeClient]);

  return {
    client, live, direct, backend, exchanges, ownKey: key !== '',
    connect,
    disconnect: useCallback(() => setKey(''), []),
    clearExchanges: useCallback(() => {
      currentVisit.current += 1;
      setVisit(currentVisit.current);
      setExchanges([]);
    }, []),
  };
}
