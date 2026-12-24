import { URGENCY_LABEL } from '../../shared/intake.ts';
import type { Place } from '../../shared/scenarios.ts';
import { intakeOf, ORIGIN_LABEL, type Entry } from '../session.ts';

/** The printed page. Hidden on screen. */
export function Transcript({ entries, place }: { entries: Entry[]; place: Place }) {
  const intake = intakeOf(entries, place);
  return (
    <div className="print-only">
      <h1>SignDesk visit summary</h1>
      <p>{new Date(entries[0]?.at ?? Date.now()).toLocaleDateString()}</p>
      {intake && (
        <section>
          <h2>{intake.intent.label}</h2>
          <p>{URGENCY_LABEL[intake.urgency.level]}: {intake.urgency.reason}</p>
          <ul>{intake.details.map((d) => <li key={d.label + d.value}>{d.label}: {d.value}</li>)}</ul>
        </section>
      )}
      {entries.map((entry) => (
        <section key={entry.id}>
          <h2>{entry.from === 'signer' ? 'Customer' : 'Staff'}, {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</h2>
          <p>{entry.text}</p>
          {entry.from === 'signer' && (
            <p><small>{ORIGIN_LABEL[entry.origin]}{entry.model && `, ${entry.model}`}. Approved by the customer.</small></p>
          )}
        </section>
      ))}
      <p><small>Machine translation can be wrong. It does not replace a qualified ASL interpreter.</small></p>
    </div>
  );
}
