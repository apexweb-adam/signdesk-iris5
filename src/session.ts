import type { Segment, SignTranslation } from '../shared/signspeak.ts';
import { buildIntake, namesDanger, splitSentences, URGENCY_LABEL, type Intake, type Turn } from '../shared/intake.ts';
import { QUICK_REPLIES, SIGNER_ANSWERS, type Place, type RealClip, type Scenario } from '../shared/scenarios.ts';

export type Clip =
  | { kind: 'scenario'; scenario: Scenario; url: string }
  | { kind: 'real'; clip: RealClip; url: string }
  | { kind: 'own'; via: 'camera' | 'upload'; blob: Blob; url: string };

export type Step = 'preparing' | 'sending' | 'queued' | 'in_progress';
export type Origin = 'live' | 'simulated' | 'recorded' | 'typed' | 'card';

export type Stage =
  | { name: 'pick' }
  | { name: 'working'; clip: Clip; step: Step }
  | { name: 'confirm'; clip: Clip; result: SignTranslation; origin: Origin; ms: number }
  | { name: 'failed'; clip: Clip; code: string; message: string };

export type Entry =
  | {
      from: 'signer';
      id: string;
      at: number;
      text: string;
      /** What IRIS 5 wrote, when the signer changed it before approving. */
      before: string | null;
      origin: Origin;
      model: string | null;
      jobId: string | null;
    }
  | { from: 'staff'; id: string; at: number; text: string; clip: string | null; clipState: 'none' | 'making' | 'ready' | 'failed' };

export type SignerEntry = Extract<Entry, { from: 'signer' }>;

export interface Session {
  place: Place;
  stage: Stage;
  entries: Entry[];
}

export type Action =
  | { type: 'place'; place: Place }
  | { type: 'work'; clip: Clip }
  | { type: 'step'; step: Step; url?: string }
  | { type: 'translated'; result: SignTranslation; origin: Origin; ms: number }
  | { type: 'failed'; code: string; message: string }
  | { type: 'back' }
  | { type: 'approve'; id: string; at: number; text: string }
  | { type: 'say'; id: string; at: number; text: string; origin: 'typed' | 'card' }
  | { type: 'reply'; id: string; at: number; text: string; clip: string | null; making: boolean }
  | { type: 'clip'; id: string; clip: string | null }
  | { type: 'clear' };

export const emptySession: Session = { place: 'pharmacy', stage: { name: 'pick' }, entries: [] };

export function reduce(state: Session, action: Action): Session {
  const { stage } = state;
  switch (action.type) {
    case 'place':
      return { ...state, place: action.place };
    case 'work':
      return {
        ...state,
        place: action.clip.kind === 'scenario' ? action.clip.scenario.place : state.place,
        stage: { name: 'working', clip: action.clip, step: 'sending' },
      };
    case 'step':
      if (stage.name !== 'working') return state;
      return { ...state, stage: { ...stage, step: action.step, clip: action.url ? { ...stage.clip, url: action.url } : stage.clip } };
    case 'translated':
      if (stage.name !== 'working') return state;
      return { ...state, stage: { name: 'confirm', clip: stage.clip, result: action.result, origin: action.origin, ms: action.ms } };
    case 'failed':
      if (stage.name !== 'working') return state;
      return { ...state, stage: { name: 'failed', clip: stage.clip, code: action.code, message: action.message } };
    case 'back':
      return { ...state, stage: { name: 'pick' } };
    case 'approve': {
      if (stage.name !== 'confirm') return state;
      const signed = stage.result.text ?? '';
      return withEntry(state, {
        from: 'signer', id: action.id, at: action.at, text: action.text,
        before: action.text === signed ? null : signed,
        origin: stage.origin, model: stage.result.model, jobId: stage.result.id,
      });
    }
    case 'say':
      return withEntry(state, {
        from: 'signer', id: action.id, at: action.at, text: action.text, before: null, origin: action.origin,
        model: null, jobId: null,
      });
    case 'reply':
      // A reply must never wipe the words a customer is still checking.
      if (isBusy(stage)) return state;
      return withEntry(state, {
        from: 'staff', id: action.id, at: action.at, text: action.text, clip: action.clip,
        clipState: action.clip ? 'ready' : action.making ? 'making' : 'none',
      });
    case 'clip':
      return {
        ...state,
        entries: state.entries.map((entry) =>
          entry.from === 'staff' && entry.id === action.id
            ? { ...entry, clip: action.clip, clipState: action.clip ? 'ready' : 'failed' }
            : entry),
      };
    case 'clear':
      return { ...emptySession, place: state.place };
  }
}

function withEntry(state: Session, entry: Entry): Session {
  return { ...state, stage: { name: 'pick' }, entries: [...state.entries, entry] };
}

/** The customer is sending a clip or checking the words. Staff wait. */
export const isBusy = (stage: Stage): boolean => stage.name === 'working' || stage.name === 'confirm';

/** Whose move it is. Turn-taking in ASL is visual, so the screen shows it too. */
export function turnOf({ stage, entries }: Session): 'signer' | 'staff' {
  if (stage.name !== 'pick') return 'signer';
  return entries.at(-1)?.from === 'signer' ? 'staff' : 'signer';
}

/** "Do you have chest pain? Please answer." asks something, and so does any mention of a danger, with or without a mark. */
const isQuestion = (sentence: string) =>
  sentence.endsWith('?') || namesDanger(sentence) || /^(?:(?:do|does|did|are|is|have|has|was|were|can|could|will|would) (?:you|your|it|he|she|they|the|this|that)|(?:what|when|where|which|who|how) (?:is|are|do|does|did|many|much|long|often))\b/i.test(sentence);

/** "Please wait. I will be right back." asks nothing, so a "Yes" after it does not reopen anything. */
const OWN_REPLIES = new Set(Object.values(QUICK_REPLIES).flat().map((reply) => reply.text));

/**
 * One card for the whole visit. Each approved message adds to it, so a birth
 * date sent as a reply lands next to the refill it belongs to.
 */
export function intakeOf(entries: Entry[], place: Place): Intake | null {
  const unclear = SIGNER_ANSWERS[2];
  const turns: Turn[] = [];
  /** What staff said since the customer last answered. "I do not understand" answers nothing. */
  let staff: string[] = [];
  let questions: string[] = [];
  let told: string[] = [];
  for (const entry of entries) {
    const words = staff.join(' ') || null;
    if (entry.from === 'staff') {
      const sentences = splitSentences(entry.text);
      staff.push(entry.text);
      questions.push(...sentences.filter(isQuestion));
      if (!OWN_REPLIES.has(entry.text)) told.push(...sentences.filter((sentence) => !isQuestion(sentence)));
    } else if (entry.origin === 'card' && entry.text === unclear) {
      turns.push({ text: entry.text, staff: words });
    } else if (entry.origin === 'card' && !(SIGNER_ANSWERS as readonly string[]).includes(entry.text)) {
      turns.push({ text: entry.text }); // The emergency and interpreter cards never answer a question.
    } else {
      turns.push({ text: entry.text, staff: words, question: questions.join(' ') || null, told: told.join(' ') || null });
      staff = [];
      questions = [];
      told = [];
    }
  }
  return turns.length === 0 ? null : buildIntake(turns, place);
}

/** The lines a signer checks: IRIS 5's segments, or the whole text when there are none. */
export function linesOf(result: SignTranslation): (Partial<Segment> & { text: string })[] {
  return result.segments?.length ? result.segments : [{ text: result.text ?? '' }];
}

export const ORIGIN_LABEL: Record<Origin, string> = {
  live: 'Translated by IRIS 5',
  simulated: 'Simulated demo, not IRIS 5 output',
  recorded: 'Recorded IRIS 5 run',
  typed: 'Typed by the customer',
  card: 'Picked by the customer',
};

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Plain-text summary for export. Mirrors the printed page. */
export function summaryText(entries: Entry[], place: Place): string {
  const lines = ['SignDesk visit summary', new Date(entries[0]?.at ?? Date.now()).toLocaleDateString(), ''];
  const intake = intakeOf(entries, place);
  if (intake) {
    lines.push(`Topic: ${intake.intent.label}. ${URGENCY_LABEL[intake.urgency.level]}: ${intake.urgency.reason}`);
    for (const detail of intake.details) lines.push(`- ${detail.label}: "${detail.value}"`);
    lines.push('');
  }
  for (const entry of entries) {
    lines.push(`[${time(entry.at)}] ${entry.from === 'signer' ? 'Customer' : 'Staff'}: ${entry.text}`);
    if (entry.from === 'staff') continue;
    lines.push(`  (${ORIGIN_LABEL[entry.origin]}${entry.model ? `, ${entry.model}` : ''}. Approved by the customer.)`);
    if (entry.before) lines.push(`  Before the customer's fix: ${entry.before}`);
  }
  lines.push('', 'Machine translation can be wrong. It does not replace a qualified ASL interpreter.');
  return lines.join('\n');
}
