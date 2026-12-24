import { useEffect, useState } from 'react';
import type { Entry } from '../session.ts';

/**
 * A customer-facing display in a second window. State travels over a
 * BroadcastChannel, so nothing is stored and closing the desk ends it.
 */
const NAME = 'signdesk-visit';
type Message = { type: 'entries'; entries: Entry[] } | { type: 'hello' };

let channel: BroadcastChannel | null = null;
let latest: Entry[] = [];

export function publish(entries: Entry[]): void {
  latest = entries;
  if (!channel) {
    channel = new BroadcastChannel(NAME);
    channel.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data.type === 'hello') channel?.postMessage({ type: 'entries', entries: latest } satisfies Message);
    };
  }
  channel.postMessage({ type: 'entries', entries } satisfies Message);
}

export function SecondScreen() {
  const [entries, setEntries] = useState<Entry[]>([]);
  useEffect(() => {
    const listener = new BroadcastChannel(NAME);
    listener.onmessage = ({ data }: MessageEvent<Message>) => data.type === 'entries' && setEntries(data.entries);
    listener.postMessage({ type: 'hello' } satisfies Message);
    return () => listener.close();
  }, []);
  const reply = entries.findLast((entry) => entry.from === 'staff');
  return (
    <main className="second" aria-live="polite">
      {reply?.from === 'staff' ? (
        <div key={reply.id} className="reply-card pulse">
          {reply.clip && <video src={reply.clip} autoPlay loop muted playsInline aria-label="The reply in ASL" />}
          <h1 className="giant">{reply.text}</h1>
        </div>
      ) : (
        <h1 className="giant">Welcome. You can sign here.</h1>
      )}
    </main>
  );
}
