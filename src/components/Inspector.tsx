import { useEffect, useRef, useState } from 'react';
import { toCurl, type Exchange } from '../../shared/signspeak.ts';

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function Inspector({ open, onClose, exchanges, live, direct }: {
  open: boolean; onClose: () => void; exchanges: Exchange[]; live: boolean; direct: boolean;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { if (open) panel.current?.focus(); }, [open]);
  if (!open) return <div id="inspector" hidden />;
  return (
    <aside
      ref={panel} id="inspector" className="inspector" aria-label="API inspector" tabIndex={-1}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
    >
      <header>
        <h2>API inspector</h2>
        <button type="button" onClick={onClose}>Close</button>
      </header>
      <p>
        {live
          ? `These are real calls to api.sign-speak.com, sent ${direct ? 'straight from this browser' : 'through the SignDesk server'}. Look up any request-id with Sign-Speak.`
          : 'Demo mode: a simulator inside this page answers these calls with the saved results of earlier IRIS 5 runs. Nothing reached Sign-Speak just now. Live IRIS 5 uses the same client code.'}
      </p>
      <p>Keys, video bytes and URL signatures are removed before anything is shown here.</p>
      {exchanges.length === 0 && <p><strong>No calls yet.</strong> Run a sample to see them.</p>}
      <ol>{exchanges.map((exchange) => <Item key={exchange.id} exchange={exchange} />)}</ol>
    </aside>
  );
}

function Item({ exchange }: { exchange: Exchange }) {
  const [copied, setCopied] = useState(false);
  const ok = exchange.status !== null && exchange.status < 400;
  const requestId = exchange.responseHeaders['request-id'];
  return (
    <li>
      <details>
        <summary>
          <span className={`tag ${exchange.simulated ? 'sim' : 'live'}`}>{exchange.simulated ? 'Simulated' : 'Live'}</span>
          <strong>{exchange.method} {new URL(exchange.url).pathname}</strong>
          <span className={ok ? 'ok' : 'bad'}>{exchange.status ?? 'No answer'}</span>
          <span>{exchange.ms} ms</span>
          {requestId && <code>{requestId}</code>}
        </summary>
        <h3>Request</h3>
        <pre tabIndex={0}>{json({ headers: exchange.requestHeaders, body: exchange.requestBody })}</pre>
        <h3>Response</h3>
        <pre tabIndex={0}>{json({ headers: exchange.responseHeaders, body: exchange.responseBody })}</pre>
        <button type="button" onClick={() => void navigator.clipboard.writeText(toCurl(exchange)).then(() => setCopied(true), () => undefined)}>
          {copied ? 'Copied' : 'Copy as curl'}
        </button>
      </details>
    </li>
  );
}
