import { useMemo, useRef, useState } from 'react';
import { criticalWords } from '../../shared/intake.ts';
import type { Place } from '../../shared/scenarios.ts';
import { linesOf, ORIGIN_LABEL, type Stage } from '../session.ts';

interface Props {
  stage: Extract<Stage, { name: 'confirm' }>;
  place: Place;
  onApprove: (lines: string[], share: boolean) => void;
  onBack: () => void;
}

/** Marks the words where a small mistake matters most: medicines, numbers, names, denials. */
function Marked({ text, words }: { text: string; words: string[] }) {
  const pattern = words.filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
  const parts = text.split(new RegExp(`(\\b(?:cannot|can't|don't|not|no|never|without|stopped)\\b${pattern.length ? `|${pattern.join('|')}` : ''})`, 'i'));
  return <>{parts.map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : part))}</>;
}

export function Confirm({ stage, place, onApprove, onBack }: Props) {
  const [lines, setLines] = useState(() => linesOf(stage.result).map((line) => line.text));
  const [editing, setEditing] = useState<number | null>(null);
  const [share, setShare] = useState(false);
  const refocus = useRef<number | null>(null);
  const done = (index: number) => {
    refocus.current = index;
    setEditing(null);
  };
  const words = useMemo(
    () => criticalWords(lines.join(' '), place),
    [lines, place],
  );
  const changed = linesOf(stage.result).some((line, index) => line.text !== lines[index]);

  return (
    <div className="confirm">
      <h3>Is this what you signed?</h3>
      <p className="lead">Staff cannot see it yet. Tap a line to fix it.</p>
      <ol className="lines">
        {lines.map((line, index) => (
          <li key={index}>
            {editing === index ? (
              <input
                autoFocus aria-label={`Line ${index + 1}`} value={line}
                onChange={(event) => setLines(lines.with(index, event.target.value))}
                onBlur={() => setEditing(null)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  // Without this the same key press lands on the button that takes focus, and opens the line again.
                  event.preventDefault();
                  done(index);
                }}
              />
            ) : (
              <button
                type="button" onClick={() => setEditing(index)}
                ref={(button) => {
                  if (!button || refocus.current !== index) return;
                  refocus.current = null;
                  button.focus();
                }}
              >
                <span className="sr">Fix line {index + 1}: </span>
                {line ? <Marked text={line} words={words} /> : <em>Line removed. Tap to write it again.</em>}
              </button>
            )}
          </li>
        ))}
      </ol>
      <p className={`origin ${stage.origin}`}>
        {ORIGIN_LABEL[stage.origin]}. {stage.result.model}, {(stage.ms / 1000).toFixed(1)} s
        {typeof stage.result.confidence === 'number' && `, relative score ${stage.result.confidence.toFixed(2)}`}
      </p>
      {changed && stage.origin === 'live' && (
        <label className="check">
          <input type="checkbox" checked={share} onChange={(event) => setShare(event.target.checked)} />
          Send my fixes to Sign-Speak, so IRIS learns
        </label>
      )}
      {stage.clip.kind === 'real' && stage.clip.clip.published && (
        <p className="note">The signer published this English for the clip: <q>{stage.clip.clip.published}</q></p>
      )}
      {stage.clip.kind !== 'scenario' && (
        <details>
          <summary>Watch the clip again</summary>
          <video src={stage.clip.url} controls loop muted playsInline aria-label="The clip that was translated" />
        </details>
      )}
      <div className="row">
        <button type="button" className="primary big" disabled={!lines.some((line) => line.trim())} onClick={() => onApprove(lines, share)}>
          Yes, show staff
        </button>
        <button type="button" onClick={onBack}>No, sign again</button>
      </div>
    </div>
  );
}
