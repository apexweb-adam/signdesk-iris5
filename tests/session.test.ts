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
  expect(intakeOf(state.entries, 'clinic')?.sentences).toEqual(['I have a fever.']);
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
