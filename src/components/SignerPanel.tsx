import { useEffect, useRef, useState } from 'react';
import { IRIS_MODELS, isIrisModel, type IrisModel } from '../../shared/signspeak.ts';
import { PLACES, REAL_CLIPS, SCENARIOS, SIGNER_ANSWERS, SIGNER_CARDS } from '../../shared/scenarios.ts';
import type { Clip, Entry, Session, Step } from '../session.ts';
import { Confirm } from './Confirm.tsx';
import { Recorder } from './Recorder.tsx';

const MAX_UPLOAD = 50 * 1024 * 1024;
const STEPS: { id: Step; label: string }[] = [
  { id: 'preparing', label: 'Avatar signs the sample' },
  { id: 'sending', label: 'Sending the video' },
  { id: 'queued', label: 'Waiting for IRIS 5' },
  { id: 'in_progress', label: 'IRIS 5 is reading the signing' },
];

interface Props {
  session: Session;
  live: boolean;
  active: boolean;
  model: IrisModel;
  onModel: (model: IrisModel) => void;
  onRun: (clip: Clip) => void;
  onBack: () => void;
  onApprove: (lines: string[], share: boolean) => void;
  onNeedKey: () => void;
  onSay: (text: string, origin: 'typed' | 'card') => void;
}

export function SignerPanel(props: Props) {
  const { session, active, onBack, onApprove, onNeedKey, onRun } = props;
  const { stage, entries } = session;
  const last = entries.at(-1);
  const [answering, setAnswering] = useState(false);
  useEffect(() => setAnswering(false), [last?.id]);
  const resting = stage.name === 'pick' && last !== undefined && !answering;

  return (
    <section className={`side signer ${active ? 'active' : ''}`} aria-labelledby="signer-title">
      <div className="side-head">
        <h2 id="signer-title">Customer</h2>
        {active && <span className="turn">Your turn</span>}
      </div>

      {stage.name === 'pick' && !resting && (
        <Pick {...props} first={entries.length === 0} onReturn={last ? () => setAnswering(false) : null} />
      )}
      {resting && last.from === 'staff' && (
        <Reply key={last.id} entry={last} live={props.live} onAnswer={(text) => props.onSay(text, 'card')} onSign={() => setAnswering(true)} />
      )}
      {resting && last.from === 'signer' && (
        <div className="sent">
          <p className="note">Staff can see this now:</p>
          <p className="said">{last.text}</p>
          <p className="lead">Their answer will show here, big. You do not need to listen.</p>
          <button type="button" onClick={() => setAnswering(true)}>Sign something else</button>
        </div>
      )}

      {stage.name === 'working' && (
        <div className="work">
          <ClipVideo clip={stage.clip} />
          <ol className="steps" aria-label="Progress">
            {STEPS.filter((step) => step.id !== 'preparing' || (props.live && stage.clip.kind === 'scenario')).map((step) => {
              const at = STEPS.findIndex((item) => item.id === stage.step);
              const mine = STEPS.indexOf(step);
              return (
                <li key={step.id} className={mine < at ? 'done' : mine === at ? 'now' : ''} aria-current={mine === at ? 'step' : undefined}>
                  {step.label}
                </li>
              );
            })}
          </ol>
          <button type="button" onClick={onBack}>Cancel</button>
        </div>
      )}

      {stage.name === 'confirm' && (
        <Confirm key={stage.result.id} stage={stage} place={session.place} onApprove={onApprove} onBack={onBack} />
      )}

      {stage.name === 'failed' && (
        <div className="work">
          <ClipVideo clip={stage.clip} />
          {stage.code === 'demo_cannot_translate' ? (
            <div className="notice" role="alert">
              <h3>This clip needs live IRIS 5</h3>
              <p>{props.live ? 'Live IRIS 5 is on now. Your clip is still here.' : 'Demo mode does not invent translations. Add a Sign-Speak key to read this signing, or try a sample.'}</p>
              {stage.clip.kind === 'real' && stage.clip.clip.published && (
                <p>The signer published this English for it: <q>{stage.clip.clip.published}</q></p>
              )}
              <div className="row">
                {props.live
                  ? <button type="button" className="primary" onClick={() => onRun(stage.clip)}>Read it with IRIS 5</button>
                  : <button type="button" className="primary" onClick={onNeedKey}>Add a key</button>}
                <button type="button" onClick={onBack}>Back to samples</button>
              </div>
            </div>
          ) : (
            <div className="notice" role="alert">
              <h3>That did not work</h3>
              <p>{stage.message}</p>
              <p className="code">Code: {stage.code}</p>
              <div className="row">
                <button type="button" className="primary" onClick={() => onRun(stage.clip)}>Try again</button>
                <button type="button" onClick={onBack}>Go back</button>
              </div>
            </div>
          )}
        </div>
      )}

      <SignerCards onSay={props.onSay} />
    </section>
  );
}

type Source = 'samples' | 'camera' | 'upload';

function Pick({ session, live, model, onModel, onRun, first, onReturn }: Props & { first: boolean; onReturn: (() => void) | null }) {
  const [source, setSource] = useState<Source>('samples');
  const own = (blob: Blob, via: 'camera' | 'upload') => onRun({ kind: 'own', via, blob, url: URL.createObjectURL(blob) });
  const scenarios = [...SCENARIOS].sort((a, b) => Number(b.place === session.place) - Number(a.place === session.place));

  return (
    <div className="pick">
      {onReturn && <button type="button" className="text" onClick={onReturn}>Go back</button>}
      <p className="lead">{first ? 'Sign what you need. You check the words before staff see them.' : 'Sign your answer.'}</p>
      <div className="tabs" role="group" aria-label="How do you want to sign?">
        {([['samples', 'Try a sample'], ['camera', 'Use the camera'], ['upload', 'Upload a video']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={source === id} onClick={() => setSource(id)}>{label}</button>
        ))}
      </div>

      {source === 'samples' && (
        <>
          <ul className="samples">
            {scenarios.map((scenario, index) => (
              <li key={scenario.id}>
                <button
                  type="button"
                  className={index === 0 ? 'primary' : ''}
                  onClick={() => onRun({ kind: 'scenario', scenario, url: `samples/${scenario.id}.mp4` })}
                >
                  <span className="play" aria-hidden="true" />
                  <span><strong>{scenario.title}</strong><small>{PLACES[scenario.place].label} sample</small></span>
                </button>
              </li>
            ))}
          </ul>
          <h3>Real signers {live ? '' : '(needs a key)'}</h3>
          <ul className="samples real">
            {REAL_CLIPS.map((clip) => (
              <li key={clip.id}>
                <button type="button" onClick={() => onRun({ kind: 'real', clip, url: clip.file })}>
                  <span className="play" aria-hidden="true" />
                  <span><strong>{clip.title}</strong><small>{clip.signer}</small></span>
                </button>
                <a href={clip.source} target="_blank" rel="noreferrer">{clip.credit}, {clip.license}</a>
              </li>
            ))}
          </ul>
        </>
      )}
      {source === 'camera' && <Recorder onClip={(blob) => own(blob, 'camera')} />}
      {source === 'upload' && <Upload onClip={(blob) => own(blob, 'upload')} />}

      <label className="model">
        IRIS 5 model
        <select value={model} onChange={(event) => isIrisModel(event.target.value) && onModel(event.target.value)}>
          {IRIS_MODELS.map((item) => <option key={item.id} value={item.id}>{item.id} ({item.note})</option>)}
        </select>
      </label>
    </div>
  );
}

function Upload({ onClip }: { onClip: (blob: Blob) => void }) {
  const [problem, setProblem] = useState('');
  return (
    <div className="upload">
      <label htmlFor="file">Choose an ASL video</label>
      <p id="file-help">MP4 or WebM, up to 50 MB. Show your face, both hands and your upper body.</p>
      <input
        id="file" type="file" accept="video/mp4,video/webm,.mp4,.webm" aria-describedby="file-help file-problem"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          if (!/^video\/(mp4|webm)$/.test(file.type)) setProblem('Please choose an MP4 or WebM video.');
          else if (file.size > MAX_UPLOAD) setProblem('This video is over 50 MB. Please choose a shorter one.');
          else onClip(file);
        }}
      />
      <p id="file-problem" className="problem" role="alert">{problem}</p>
    </div>
  );
}

function ClipVideo({ clip }: { clip: Clip }) {
  return (
    <figure className="clip">
      <video key={clip.url} src={clip.url} autoPlay loop muted playsInline aria-label="The clip being translated" />
      {clip.kind === 'real' && <figcaption>{clip.clip.credit}, {clip.clip.license}</figcaption>}
    </figure>
  );
}

function Reply({ entry, live, onAnswer, onSign }: {
  entry: Extract<Entry, { from: 'staff' }>; live: boolean; onAnswer: (text: string) => void; onSign: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [flipped, setFlipped] = useState(false);
  useEffect(() => { navigator.vibrate?.([200, 100, 200]); }, []);
  return (
    <div className="reply">
      <div className="reply-card pulse" role="status">
        {entry.clip && <video src={entry.clip} autoPlay loop muted playsInline controls aria-label="The reply in ASL" />}
        <p className="giant">{entry.text}</p>
        {entry.clipState === 'making' && <p className="note">Making the ASL video…</p>}
        {entry.clipState === 'failed' && <p className="note">The ASL video is not available. The words above are the full reply.</p>}
      </div>
      <div className="answers">
        {SIGNER_ANSWERS.map((text) => <button key={text} type="button" onClick={() => onAnswer(text)}>{text.split('.')[0]}</button>)}
        <button type="button" className="primary" onClick={onSign}>Sign my answer</button>
      </div>
      <button type="button" className="text" onClick={() => dialog.current?.showModal()}>Show full screen</button>
      {!live && !entry.clip && <p className="note">With a Sign-Speak key, this reply is also signed in ASL.</p>}
      <dialog ref={dialog} className="full" aria-label="Reply, full screen">
        <div className={flipped ? 'flipped' : ''}>
          {entry.clip && <video src={entry.clip} autoPlay loop muted playsInline controls aria-label="The reply in ASL" />}
          <p className="giant">{entry.text}</p>
        </div>
        <div className="row">
          <button type="button" onClick={() => setFlipped(!flipped)}>Turn around</button>
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
        </div>
      </dialog>
    </div>
  );
}

function SignerCards({ onSay }: { onSay: Props['onSay'] }) {
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  return (
    <div className="cards">
      {SIGNER_CARDS.map((card) => (
        <button key={card.id} type="button" className={card.id} onClick={() => onSay(card.text, 'card')}>{card.label}</button>
      ))}
      <button type="button" aria-expanded={typing} onClick={() => setTyping(!typing)}>Type instead</button>
      {typing && (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          onSay(text.trim(), 'typed');
          setText('');
          setTyping(false);
        }}>
          <label htmlFor="type">Type to staff</label>
          <textarea id="type" rows={2} value={text} onChange={(event) => setText(event.target.value)} autoFocus />
          <button type="submit" className="primary">Show staff</button>
        </form>
      )}
    </div>
  );
}
