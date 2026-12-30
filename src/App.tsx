import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { DEFAULT_MODEL, SignSpeakError, type IrisModel } from '../shared/signspeak.ts';
import { PLACES, type Place } from '../shared/scenarios.ts';
import { SCENARIO_URL_PREFIX } from '../shared/simulator.ts';
import recorded from './recorded.json';
import { emptySession, isBusy, linesOf, reduce, turnOf, type Clip } from './session.ts';
import { useSignSpeak } from './useSignSpeak.ts';
import { IdleWarning } from './components/IdleWarning.tsx';
import { useIdleReset } from './useIdleReset.ts';
import { publish } from './components/SecondScreen.tsx';
import { SignerPanel } from './components/SignerPanel.tsx';
import { StaffPanel } from './components/StaffPanel.tsx';
import { Inspector } from './components/Inspector.tsx';
import { KeyDialog } from './components/KeyDialog.tsx';
import { Transcript } from './components/Transcript.tsx';

const recordedReplies: Record<string, { file: string }> = recorded.replies;
const recordedScenarios: Record<string, unknown> = recorded.scenarios;

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new SignSpeakError('unreadable_file', 'This file could not be read.'));
    reader.readAsDataURL(blob);
  });

export function App() {
  const [session, dispatch] = useReducer(reduce, emptySession);
  const [model, setModel] = useState<IrisModel>(DEFAULT_MODEL);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [signReplies, setSignReplies] = useState(true);
  const api = useSignSpeak();
  const running = useRef<AbortController | null>(null);
  const visit = useRef(new AbortController());
  const [visitNumber, setVisitNumber] = useState(0);
  const [typed, setTyped] = useState(false);
  const inspectorButton = useRef<HTMLButtonElement>(null);
  const { client, live } = api;
  // The first click can land before ./api/config answers. Wait for it, so a live server is never mistaken for demo mode.
  const latest = useRef({ client, live, backend: api.backend });
  latest.current = { client, live, backend: api.backend };

  const run = useCallback(async (clip: Clip) => {
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const started = performance.now();
    dispatch({ type: 'work', clip });
    while (latest.current.backend === 'checking' && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, 20));
    if (signal.aborted) return;
    const { client, live } = latest.current;
    const onStatus = (status: string) => {
      if (!signal.aborted && (status === 'queued' || status === 'in_progress')) dispatch({ type: 'step', step: status });
    };
    try {
      const place = clip.kind === 'scenario' ? clip.scenario.place : session.place;
      let input;
      if (clip.kind === 'scenario' && !live) {
        input = { url: SCENARIO_URL_PREFIX + clip.scenario.id };
      } else if (clip.kind === 'scenario' && !recordedScenarios[clip.scenario.id]) {
        // With a key, the sample becomes real signing: the avatar signs the script, then IRIS 5 reads it back.
        dispatch({ type: 'step', step: 'preparing' });
        const made = await client.generate({ text: clip.scenario.sentences.join(' ') }, { signal });
        if (!made.output) throw new SignSpeakError('no_output', 'The avatar video is missing.');
        dispatch({ type: 'step', step: 'sending', url: made.output.url });
        input = { url: made.output.url };
      } else {
        const blob = clip.kind === 'own' ? clip.blob : await (await fetch(clip.url, { signal })).blob();
        input = { data: await toBase64(blob), mime_type: blob.type.split(';')[0] || 'video/mp4' };
      }
      const result = await client.translate({ model, input, hint: PLACES[place].hint }, { signal, onStatus });
      if (signal.aborted) return;
      if (!result.text?.trim()) throw new SignSpeakError('no_signing', 'IRIS 5 found no signing in this clip.');
      const origin = live ? 'live' : clip.kind === 'scenario' && recordedScenarios[clip.scenario.id] ? 'recorded' : 'simulated';
      dispatch({ type: 'translated', result, origin, ms: Math.round(performance.now() - started) });
    } catch (error) {
      if (signal.aborted) return;
      const known = error instanceof SignSpeakError ? error : new SignSpeakError('unknown', 'Something went wrong. Please try again.');
      dispatch({ type: 'failed', code: known.code, message: known.message });
    }
  }, [client, live, model, session.place]);

  const back = useCallback(() => {
    running.current?.abort();
    dispatch({ type: 'back' });
  }, []);

  const approve = (lines: string[], share: boolean) => {
    if (session.stage.name !== 'confirm') return;
    const original = linesOf(session.stage.result);
    dispatch({ type: 'approve', id: crypto.randomUUID(), at: Date.now(), text: lines.map((line) => line.trim()).filter(Boolean).join(' ') });
    if (!share || session.stage.origin !== 'live') return;
    original.forEach((segment, index) => {
      const fixed = lines[index]?.trim();
      if (segment.id && fixed && fixed !== segment.text) {
        // Best effort: the visit must not wait on feedback.
        client.feedback({ segment_id: segment.id, rating: 'bad', correction: fixed }).catch(() => undefined);
      }
    });
  };

  const reply = async (text: string, replyId?: string) => {
    if (isBusy(session.stage)) return;
    const { signal } = visit.current;
    const id = crypto.randomUUID();
    const saved = replyId ? recordedReplies[replyId]?.file : undefined;
    const making = !saved && live && signReplies;
    dispatch({ type: 'reply', id, at: Date.now(), text, clip: saved ?? null, making });
    if (!making) return;
    const made = await client.generate({ text }, { signal }).catch(() => null);
    if (!signal.aborted) dispatch({ type: 'clip', id, clip: made?.output?.url ?? null });
  };

  const say = (text: string, origin: 'typed' | 'card') => {
    running.current?.abort();
    dispatch({ type: 'say', id: crypto.randomUUID(), at: Date.now(), text, origin });
  };

  const clear = useCallback(() => {
    api.clearExchanges();
    running.current?.abort();
    visit.current.abort();
    visit.current = new AbortController();
    dispatch({ type: 'clear' });
    setTyped(false);
    setVisitNumber((number) => number + 1);
  }, [api.clearExchanges]);

  useEffect(() => publish(session.entries), [session.entries]);
  const idle = useIdleReset(session.stage.name !== 'working' && (session.entries.length > 0 || session.stage.name !== 'pick' || typed || api.exchanges.length > 0), clear);
  const turn = turnOf(session);
  useEffect(() => {
    // Whoever's turn it is starts at the top of their own side.
    if (session.entries.length === 0) return;
    const side = document.querySelector(`.${turn}.side`);
    if (side) side.scrollTop = 0;
    if (matchMedia('(max-width: 860px)').matches) side?.scrollIntoView({ block: 'start' });
  }, [turn, session.entries.length]);

  const closeInspector = () => {
    setInspectorOpen(false);
    inspectorButton.current?.focus();
  };

  // A recording lives only as long as it is on screen.
  const ownUrl = session.stage.name !== 'pick' && session.stage.clip.kind === 'own' ? session.stage.clip.url : null;
  useEffect(() => (ownUrl ? () => URL.revokeObjectURL(ownUrl) : undefined), [ownUrl]);

  return (
    <>
      <div className="screen-only app">
        <header className="bar">
          <h1><img src="./icon.svg" alt="" width="32" height="32" /><span className="brand">SignDesk</span></h1>
          <fieldset className="places">
            <legend className="sr">Where are you?</legend>
            {(Object.keys(PLACES) as Place[]).map((place) => (
              <label key={place}>
                <input type="radio" name="place" checked={session.place === place} onChange={() => dispatch({ type: 'place', place })} />
                <span>{PLACES[place].label}</span>
              </label>
            ))}
          </fieldset>
          <div className="bar-end">
            <button type="button" className={`mode ${live ? 'mode-live' : ''}`} onClick={() => setKeyOpen(true)}>
              {live ? 'Live IRIS 5' : 'Demo: add a key'}
            </button>
            <button ref={inspectorButton} type="button" aria-expanded={inspectorOpen} aria-controls="inspector" onClick={() => setInspectorOpen(!inspectorOpen)}>
              API inspector
            </button>
          </div>
        </header>

        <main className="counter" key={visitNumber} onInput={() => setTyped(true)}>
          <SignerPanel
            session={session} live={live} active={turn === 'signer'} model={model} onModel={setModel}
            onRun={run} onBack={back} onApprove={approve} onNeedKey={() => setKeyOpen(true)}
            onSay={say}
          />
          <StaffPanel
            session={session} live={live} active={turn === 'staff'}
            signReplies={signReplies} onSignReplies={setSignReplies} onReply={reply} onClear={clear}
          />
        </main>
        <Inspector open={inspectorOpen} onClose={closeInspector} exchanges={api.exchanges} live={live} direct={api.direct} />
        {keyOpen && <KeyDialog api={api} onClose={() => setKeyOpen(false)} />}
        {idle.secondsLeft !== null && <IdleWarning secondsLeft={idle.secondsLeft} onClose={idle.onClose} />}
      </div>
      <Transcript entries={session.entries} place={session.place} />
    </>
  );
}
