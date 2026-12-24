import { useState } from 'react';
import { checkReply, URGENCY_LABEL, type Intake } from '../../shared/intake.ts';
import { PLACES, QUICK_REPLIES } from '../../shared/scenarios.ts';
import { intakeOf, isBusy, ORIGIN_LABEL, summaryText, type Session, type SignerEntry } from '../session.ts';
import { customerScreenUrl } from './SecondScreen.tsx';

interface Props {
  session: Session;
  live: boolean;
  active: boolean;
  signReplies: boolean;
  onSignReplies: (on: boolean) => void;
  onReply: (text: string, replyId?: string) => void;
  onClear: () => void;
}

export function StaffPanel({ session, live, active, signReplies, onSignReplies, onReply, onClear }: Props) {
  const { entries, stage, place } = session;
  const intake = intakeOf(entries, place);
  const lastSigned = entries.findLast((entry): entry is SignerEntry => entry.from === 'signer');

  return (
    <section className={`side staff ${active ? 'active' : ''}`} aria-labelledby="staff-title">
      <div className="side-head">
        <h2 id="staff-title">{PLACES[place].staff}</h2>
        {active && <span className="turn">Your turn</span>}
      </div>

      {!lastSigned && (
        <div className="empty">
          <p className="lead">
            {stage.name === 'pick'
              ? 'The customer signs on their side. Their request appears here once they approve it.'
              : 'The customer is signing. Please wait.'}
          </p>
          <h3>Working with a Deaf customer</h3>
          <ul>
            <li>Look at the customer, not at the screen.</li>
            <li>Wave to get attention. Calling out does not work.</li>
            <li>Keep replies short. English may be their second language.</li>
            <li>If they ask for an interpreter, get one.</li>
          </ul>
        </div>
      )}

      {lastSigned && (
        <div className="message" key={lastSigned.id} role="status">
          <p className="said">{lastSigned.text}</p>
          <p className={`origin ${lastSigned.origin}`}>{ORIGIN_LABEL[lastSigned.origin]}. Approved by the customer.</p>
        </div>
      )}

      {intake && <IntakeCard intake={intake} />}
      {lastSigned && isBusy(stage) && <p className="lead" role="status">The customer is signing. You can reply when they are done.</p>}
      {lastSigned && (
        <Composer
          busy={isBusy(stage)}
          key={place} place={place} ask={intake?.ask ?? []} live={live}
          signReplies={signReplies} onSignReplies={onSignReplies} onReply={onReply}
        />
      )}

      {entries.length > 0 && (
        <div className="visit">
          <details>
            <summary>Conversation ({entries.length})</summary>
            <ol className="log">
              {entries.map((entry) => (
                <li key={entry.id} className={entry.from}>
                  <strong>{entry.from === 'signer' ? 'Customer' : 'Staff'}</strong> {entry.text}
                </li>
              ))}
            </ol>
          </details>
          <div className="row">
            <button type="button" onClick={() => window.print()}>Print summary</button>
            <button type="button" onClick={() => download(summaryText(entries, place))}>Save as text</button>
            <a className="button" href={customerScreenUrl()} target="_blank" rel="noreferrer">Open customer screen</a>
            <button type="button" onClick={onClear}>End visit and erase</button>
          </div>
          <p className="note">The conversation stays in this tab. It is erased when you end the visit, close the tab or leave it idle.</p>
        </div>
      )}
    </section>
  );
}

function download(text: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  link.download = 'signdesk-visit.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function IntakeCard({ intake }: { intake: Intake }) {
  return (
    <article className={`intake ${intake.urgency.level}`} aria-label="Request card">
      <header>
        <h3>{intake.intent.label}</h3>
        <p className="urgency"><strong>{URGENCY_LABEL[intake.urgency.level]}</strong> {intake.urgency.reason}</p>
      </header>
      {intake.details.length > 0 && (
        <dl>
          {intake.details.map((detail) => (
            <div key={detail.label + detail.value} className={detail.value.length > 30 || detail.label === 'Customer says' ? 'said-so' : ''}>
              <dt>{detail.label}</dt>
              <dd title={`From: ${intake.sentences[detail.from] ?? ''}`}>{detail.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <h4>Do next</h4>
      <ul className="todo">
        {intake.checklist.map((item) => <li key={item}><label><input type="checkbox" />{item}</label></li>)}
      </ul>
    </article>
  );
}

function Composer({ busy, place, ask, live, signReplies, onSignReplies, onReply }: {
  busy: boolean; place: Session['place']; ask: string[]; live: boolean;
} & Pick<Props, 'signReplies' | 'onSignReplies' | 'onReply'>) {
  const [text, setText] = useState('');
  const quick = QUICK_REPLIES[place];
  const questions = ask.filter((question) => !quick.some((reply) => reply.text === question));
  const notes = checkReply(text);
  return (
    <form className="composer" onSubmit={(event) => {
      event.preventDefault();
      if (!text.trim()) return;
      onReply(text.trim());
      setText('');
    }}>
      <h3>Reply</h3>
      <fieldset disabled={busy}>
      <div className="quick">
        {questions.map((question) => <button key={question} type="button" onClick={() => onReply(question)}>{question}</button>)}
        {quick.map((reply) => <button key={reply.id} type="button" onClick={() => onReply(reply.text, reply.id)}>{reply.text}</button>)}
      </div>
      <label htmlFor="reply">Or type a short reply</label>
      <textarea id="reply" rows={2} maxLength={400} value={text} aria-describedby="reply-notes" onChange={(event) => setText(event.target.value)} />
      <ul id="reply-notes" className="notes" role="status">{notes.map((note) => <li key={note}>{note}</li>)}</ul>
      <div className="row">
        <button type="submit" className="primary" disabled={!text.trim()}>Show the customer</button>
        {live && (
          <label className="check">
            <input type="checkbox" checked={signReplies} onChange={(event) => onSignReplies(event.target.checked)} />
            Also sign it in ASL
          </label>
        )}
      </div>
      </fieldset>
    </form>
  );
}
