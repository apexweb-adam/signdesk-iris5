import { expect, it } from 'vitest';
import type { SignTranslation } from '../shared/signspeak.ts';
import { SCENARIOS } from '../shared/scenarios.ts';
import { emptySession, intakeOf, linesOf, reduce, summaryText, turnOf, type Action, type Clip } from '../src/session.ts';

const clip: Clip = { kind: 'scenario', scenario: SCENARIOS[1]!, url: 'x.mp4' };
const result: SignTranslation = { id: 'slrtx_1', object: 'sign.translation', status: 'completed', model: 'iris.5.glance', created_at: 1, text: 'I have a fever.' };
const play = (...actions: Action[]) => actions.reduce(reduce, emptySession);
const translated: Action[] = [{ type: 'work', clip }, { type: 'step', step: 'queued' }, { type: 'translated', result, origin: 'live', ms: 900 }];

it('shows staff nothing until the signer approves', () => {
  const waiting = play(...translated);
  expect(waiting.stage.name).toBe('confirm');
  expect(waiting.entries).toEqual([]);
  expect(turnOf(waiting)).toBe('signer');
  const approved = reduce(waiting, { type: 'approve', id: 'a', at: 1, text: 'I have a fever.' });
  expect(approved.entries).toHaveLength(1);
  expect(turnOf(approved)).toBe('staff');
});

it('keeps the original when the signer fixes a line, and builds the card from the fixed words', () => {
  const state = play(...translated, { type: 'approve', id: 'a', at: 1, text: 'I do not have a fever.' });
  expect(state.entries[0]).toMatchObject({ before: 'I have a fever.', text: 'I do not have a fever.' });
  expect(intakeOf(state.entries, 'clinic')?.details[0]).toMatchObject({ label: 'Customer says', value: 'I do not have a fever' });
  expect(summaryText(state.entries, 'clinic')).toContain("Before the customer's fix: I have a fever.");
});

it('ignores a late result after the signer went back', () => {
  const state = play({ type: 'work', clip }, { type: 'back' }, { type: 'translated', result, origin: 'live', ms: 1 });
  expect(state.stage.name).toBe('pick');
  expect(play({ type: 'approve', id: 'a', at: 1, text: 'x' }).entries).toEqual([]);
});

it('takes turns, keeps the card through a yes or no, and attaches the ASL clip', () => {
  const state = play(
    ...translated, { type: 'approve', id: 'a', at: 1, text: 'I have a fever.' },
    { type: 'reply', id: 'b', at: 2, text: 'Does it hurt?', clip: null, making: true },
    { type: 'clip', id: 'b', clip: 'https://x/a.mp4' },
    { type: 'say', id: 'c', at: 3, text: 'Yes', origin: 'card' },
  );
  expect(state.entries[1]).toMatchObject({ clipState: 'ready', clip: 'https://x/a.mp4' });
  expect(intakeOf(state.entries, 'clinic')?.details.map((detail) => `${detail.label}: ${detail.value}`)).toEqual(['Customer says: I have a fever', 'Reply to "Does it hurt?": Yes']);
  expect(turnOf(state)).toBe('staff');
  expect(reduce(state, { type: 'clip', id: 'b', clip: null }).entries[1]).toMatchObject({ clipState: 'failed' });
});

it('adds a later answer to the same card and stops asking for it', () => {
  const state = play(
    { type: 'say', id: '1', at: 1, text: 'I need to refill my metformin, 500 mg', origin: 'typed' },
    { type: 'reply', id: '2', at: 2, text: 'What is your date of birth?', clip: null, making: false },
    { type: 'say', id: '3', at: 3, text: 'May 4, 1988.', origin: 'typed' },
  );
  const intake = intakeOf(state.entries, 'pharmacy')!;
  expect(intake.intent.id).toBe('refill');
  expect(intake.details).toContainEqual({ label: 'Date of birth', value: 'May 4, 1988', from: 1, critical: true });
  expect(intake.ask).toEqual(['What is your full name?']);
});

it.each([
  ['What is your date of birth?', 'I have 2 pills left.', ['Supply left: 2 pills left']],
  ['What is your date of birth?', 'I don\u2019t know, maybe 1988.', ['Reply to "What is your date of birth?": I don\'t know, maybe 1988']],
  ['How many milligrams is it?', 'I was born 5/4/1988.', ['Date of birth: 5/4/1988']],
  ['How many milligrams is it?', '10 mg', ['Dose: 10 mg']],
  ['What is your full name?', 'Ana Lopez', ['Reply to "What is your full name?": Ana Lopez']],
  ['What is your full name?', 'Why do you need it?', ['Reply to "What is your full name?": Why do you need it?']],
  ['What is your date of birth?', SCENARIOS[0]!.sentences.join(' '), ['Reply to "What is your date of birth?": Hi, I am Deaf', 'Medicine: lisinopril', 'Dose: 10 milligrams', 'Supply left: two pills left', 'Allergy: penicillin', 'Contact by: Text message']],
])('never files a reply as something it is not: %s %s', (question, answer, expected) => {
  const state = play(
    { type: 'say', id: '1', at: 1, text: 'Hello.', origin: 'typed' },
    { type: 'reply', id: '2', at: 2, text: question, clip: null, making: false },
    { type: 'say', id: '3', at: 3, text: answer, origin: 'typed' },
  );
  expect(intakeOf(state.entries, 'pharmacy')!.details.map((detail) => `${detail.label}: ${detail.value}`)).toEqual(expected);
});

it('shows every yes and no next to its own question', () => {
  const ask = (id: string, text: string): Action => ({ type: 'reply', id, at: 1, text, clip: null, making: false });
  const say = (id: string, text: string, origin: 'typed' | 'card'): Action => ({ type: 'say', id, at: 1, text, origin });
  const state = play(
    say('1', 'I take metformin.', 'typed'), ask('2', 'Do you still take it?'), say('3', 'No', 'card'),
    ask('4', 'Do you have chest pain?'), say('5', 'No', 'card'), ask('6', 'Please wait.'), say('7', 'Yes', 'card'),
  );
  expect(intakeOf(state.entries, 'pharmacy')!.details.map((detail) => `${detail.label}: ${detail.value}`)).toEqual([
    'Customer says: I take metformin', 'Reply to "Do you still take it?": No', 'Reply to "Do you have chest pain?": No', 'Customer says: Yes',
  ]);
  expect(intakeOf(state.entries, 'pharmacy')!.urgency.level).toBe('check');
  const yes = play(say('1', 'Hello.', 'typed'), ask('2', 'Do you have chest pain?'), say('3', 'Yes', 'card'));
  expect(intakeOf(yes.entries, 'pharmacy')!.urgency.level).toBe('emergency');
});

it('keeps each answer with its own question, whatever came before', () => {
  const ask = (text: string): Action => ({ type: 'reply', id: text, at: 1, text, clip: null, making: false });
  const say = (text: string, origin: 'typed' | 'card' = 'typed'): Action => ({ type: 'say', id: text, at: 1, text, origin });
  const read = (...actions: Action[]) => {
    const intake = intakeOf(play(...actions).entries, 'clinic')!;
    return [intake.urgency.level, ...intake.details.map((detail) => `${detail.label}: ${detail.value}`)];
  };
  const pain = 'Do you have chest pain?';
  for (const origin of ['typed', 'card'] as const) {
    expect(read(say('I need a checkup.'), ask('Please wait.'), say('Yes'), ask(pain), say('Yes', origin))).toEqual(
      ['emergency', 'Customer says: I need a checkup', 'Customer says: Yes', `Reply to "${pain}": Yes`]);
  }
  const lost = 'I do not understand. Please say it another way.';
  expect(read(say('Hi.'), ask(pain), ask('Please wait.'), say('Yes', 'card'))[0]).toBe('emergency');
  expect(read(say('Hi.'), ask(pain), say(lost, 'card'), ask('Please look at me.'), say('Yes', 'card'))[0]).toBe('emergency');
  expect(read(say('Hi.'), ask(pain), ask('What is your date of birth?'), say('Yes', 'card'))).toEqual(['emergency', `Reply to "${pain} What is your date of birth?": Yes`]);
  expect(read(say('I do not have chest pain.'), ask('Please wait.'), say('Yes', 'card'))[0]).toBe('check');
  expect(read(say('I was born on 5/4/1988.'), ask('What is your date of birth?'), say('5/5/1988'))).toEqual(
    ['routine', 'Customer says: I was born on 5/4/1988', 'Reply to "What is your date of birth?": 5/5/1988']);
  expect(read(say('Yes.'), ask(pain), say('Yes.'))).toEqual(['emergency', 'Customer says: Yes', `Reply to "${pain}": Yes`]);
  expect(read(say('Hi.'), ask(pain), say('Yes, badly.'))[0]).toBe('emergency');
  expect(read(say('Hi.'), ask(pain), say('A little.'))[0]).toBe('emergency');
  expect(read(say('Hi.'), ask(pain), say('No, thank you.'))[0]).toBe('check');
  expect(read(say('I do not have chest pain.'), ask('Are you sure?'), say('No', 'card'))[0]).toBe('emergency');
  expect(read(say('I do not have chest pain.'), ask('What is your full name?'), say('Ana Lopez'))[0]).toBe('check');
  expect(read(say('Hi.'), ask('What is your date of birth?'), say('05/04/1988'), ask('What is your full name?'), say('Ana Lopez'))).toEqual(
    ['routine', 'Date of birth: 05/04/1988', 'Reply to "What is your full name?": Ana Lopez']);
  expect(read(say('Hi.'), ask('Why are you here?'), say('I am pregnant.'))).toEqual(['routine', 'Reply to "Why are you here?": I am pregnant']);
});

const visit = (...lines: string[]) => {
  const intake = intakeOf(play(...lines.map((text, at): Action => (at % 2
    ? { type: 'reply', id: String(at), at, text, clip: null, making: false }
    : { type: 'say', id: String(at), at, text, origin: 'typed' }))).entries, 'clinic')!;
  return { level: intake.urgency.level, lines: intake.details.map((detail) => `${detail.label}: ${detail.value}`) };
};

const TAKEN_BACK: [string, string][] = [
  ['Do you still take it?', 'No, I stopped.'], ['Do you still take it?', 'Not anymore.'], ['Did you stop taking it?', 'Yes.'],
  ['Are you sure?', 'No, I meant sulfa.'], ['Are you Maria?', 'Yes.'], ['Is your name Ana Lopez?', 'No, Maria Lopez.'], ['Is it at 2:30?', 'No, 3:30.'],
  ['Only two?', 'No, twenty.'], ['Going to Albany?', 'No, Boston.'], ['Do you want an interpreter?', 'No, I brought mine.'],
  ['What is your full name?', 'Wait, that is wrong.'], ['What is your date of birth?', 'Actually I stopped it.'],
];
it.each(TAKEN_BACK)('lists no earlier fact once the visit goes: %s %s', (question, answer) => {
  for (const fact of ['I take metformin.', 'I am allergic to penicillin.', 'My name is Ana Lopez.', 'My appointment is at 2:30.', 'I have a fever.', 'I have two pills left.', 'I am going to Albany.', 'I want an ASL interpreter.', 'Please text me.', 'I was born on 5/4/1988.']) {
    for (const said of [fact, `${fact} I am pregnant.`]) {
      expect(visit(said, question, answer).lines.filter((line) => !/^(?:Customer says|Reply to)/.test(line)), said).toEqual([]);
    }
  }
});

it.each([
  ['Do you have a fever?', 'No.'], ['Do you have insurance?', 'Yes'], ['Are you sure?', 'Yes.'], ['What is your full name?', 'Ana Lopez'], ['When did it start?', 'Two days ago.'],
])('keeps earlier facts when the question names something else: %s %s', (question, answer) => {
  expect(visit('I take metformin.', question, answer).lines[0]).toBe('Medicine: metformin');
});

it.each([
  ['Are you sure?', 'No, actually it hurts.', 'emergency'], ['Did it come back?', 'Yes', 'emergency'], ['Do you have chest pain?', 'Yes, thank you.', 'emergency'],
  ['Do you have chest pain?', 'No. Wait, yes.', 'emergency'], ['Do you have chest pain?', 'No. Only when I breathe.', 'emergency'],
  ['Are you sure?', 'Yes.', 'check'], ['Do you have a fever?', 'Yes', 'check'], ['Do you have insurance?', 'No.', 'check'], ['Do you have chest pain?', 'No.', 'check'],
])('reads "I do not have chest pain" again after: %s %s', (question, answer, level) => {
  expect(visit('I do not have chest pain.', question, answer).level).toBe(level);
});

it('keeps a polite yes, and sees a question in the middle of a reply', () => {
  expect(visit('I need a refill.', 'Do you want a generic?', 'Yes, thank you.').lines).toContain('Reply to "Do you want a generic?": Yes, thank you');
  expect(visit('Hi.', 'Do you have chest pain?', 'Thank you.').lines).toEqual(['Reply to "Do you have chest pain?": Thank you']);
  for (const question of ['Do you have chest pain? Please answer.', 'Do you have chest pain', 'Chest pain']) expect(visit('Hi.', question, 'Yes').level).toBe('emergency');
  expect(visit('Hi.', 'Have a seat. We will wave to you.', 'Okay.').lines).toEqual(['Customer says: Okay']);
});

it('does not let a staff reply wipe words the customer is still checking', () => {
  const checking = play(...translated);
  expect(reduce(checking, { type: 'reply', id: 'b', at: 2, text: 'Hello', clip: null, making: false })).toBe(checking);
});

it('does not file an emergency card as the answer to a question', () => {
  const state = play(
    { type: 'say', id: '1', at: 1, text: 'I need a refill.', origin: 'typed' },
    { type: 'reply', id: '2', at: 2, text: 'What is your date of birth?', clip: null, making: false },
    { type: 'say', id: '3', at: 3, text: 'EMERGENCY. I am Deaf. Please call 911 for me now.', origin: 'card' },
  );
  const intake = intakeOf(state.entries, 'pharmacy')!;
  expect(intake.details.map((detail) => detail.label)).not.toContain('Date of birth');
  expect(intake.urgency.level).toBe('emergency');
  expect(intake.ask).toContain('What is your date of birth?');
});

it('erases everything at the end of a visit but keeps the place', () => {
  const state = play({ type: 'place', place: 'transit' }, { type: 'say', id: 'c', at: 3, text: 'Help', origin: 'typed' }, { type: 'clear' });
  expect(state).toEqual({ ...emptySession, place: 'transit' });
});

it('falls back to one line when IRIS 5 returns no segments', () => {
  expect(linesOf(result)).toEqual([{ text: 'I have a fever.' }]);
});
