import { expect, it } from 'vitest';
import type { SignTranslation } from '../shared/signspeak.ts';
import { SCENARIOS } from '../shared/scenarios.ts';
import { emptySession, latestIntake, linesOf, reduce, summaryText, turnOf, type Action, type Clip } from '../src/session.ts';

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
  expect(latestIntake(state.entries)?.intake?.details[0]).toMatchObject({ label: 'Says no to', value: 'fever' });
  expect(summaryText(state.entries)).toContain("Before the customer's fix: I have a fever.");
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
    { type: 'say', id: 'c', at: 3, text: 'Yes', origin: 'card', intake: false },
  );
  expect(state.entries[1]).toMatchObject({ clipState: 'ready', clip: 'https://x/a.mp4' });
  expect(latestIntake(state.entries)?.id).toBe('a');
  expect(turnOf(state)).toBe('staff');
  expect(reduce(state, { type: 'clip', id: 'b', clip: null }).entries[1]).toMatchObject({ clipState: 'failed' });
});

it('erases everything at the end of a visit but keeps the place', () => {
  const state = play({ type: 'place', place: 'transit' }, { type: 'say', id: 'c', at: 3, text: 'Help', origin: 'typed', intake: true }, { type: 'clear' });
  expect(state).toEqual({ ...emptySession, place: 'transit' });
});

it('falls back to one line when IRIS 5 returns no segments', () => {
  expect(linesOf(result)).toEqual([{ text: 'I have a fever.' }]);
});
