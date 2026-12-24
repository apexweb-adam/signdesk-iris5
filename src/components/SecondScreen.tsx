import { useEffect, useState } from 'react';
import type { Entry } from '../session.ts';

/**
 * A customer-facing display in a second window. It gets the latest staff reply
 * and nothing else, over a BroadcastChannel whose name only the desk's own link
 * carries. Nothing is stored. Closing or ending the desk clears it.
 */
type Shown = { id: string; text: string; clip: string | null } | null;
type Message = { type: 'show'; reply: Shown } | { type: 'hello' };

const BLANK_AFTER_MS = 10 * 60_000;
const desk = crypto.randomUUID();
const channelName = (id: string) => `signdesk-${id}`;
export const customerScreenUrl = () => `?screen=customer&desk=${desk}`;

let channel: BroadcastChannel | null = null;
let latest: Shown = null;

export function publish(entries: Entry[]): void {
  const reply = entries.findLast((entry) => entry.from === 'staff');
  latest = reply?.from === 'staff' ? { id: reply.id, text: reply.text, clip: reply.clip } : null;
  if (!channel) {
    channel = new BroadcastChannel(channelName(desk));
    channel.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data.type === 'hello') channel?.postMessage({ type: 'show', reply: latest } satisfies Message);
    };
    addEventListener('pagehide', () => channel?.postMessage({ type: 'show', reply: null } satisfies Message));
    addEventListener('pageshow', () => channel?.postMessage({ type: 'show', reply: latest } satisfies Message));
  }
  channel.postMessage({ type: 'show', reply: latest } satisfies Message);
}

export function SecondScreen() {
  const [reply, setReply] = useState<Shown>(null);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('desk');
    if (!id) return;
    const listener = new BroadcastChannel(channelName(id));
    listener.onmessage = ({ data }: MessageEvent<Message>) => data.type === 'show' && setReply(data.reply);
    listener.postMessage({ type: 'hello' } satisfies Message);
    return () => listener.close();
  }, []);
  useEffect(() => {
    // If the desk crashes it cannot send "clear", so an old reply also expires here.
    if (!reply) return;
    const timer = setTimeout(() => setReply(null), BLANK_AFTER_MS);
    return () => clearTimeout(timer);
  }, [reply]);
  return (
    <main className="second" aria-live="polite">
      {reply ? (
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
