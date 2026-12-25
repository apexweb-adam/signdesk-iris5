// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useIdleReset } from '../src/useIdleReset.ts';

const MINUTE = 60_000;
const press = vi.fn();
let button: HTMLButtonElement;
beforeEach(() => {
  vi.useFakeTimers();
  press.mockClear();
  button = document.body.appendChild(document.createElement('button'));
  button.addEventListener('click', press);
});
afterEach(() => {
  cleanup();
  button.remove();
  vi.useRealTimers();
});

const start = () => {
  const erase = vi.fn();
  return { erase, hook: renderHook(({ enabled }) => useIdleReset(enabled, erase), { initialProps: { enabled: true } }) };
};
const send = (event: Event) => act(() => void button.dispatchEvent(event));
const input = (name: string) => send(new Event(name, { bubbles: true }));
const key = (name: string, repeat = false) => {
  const event = new KeyboardEvent('keydown', { key: name, repeat, bubbles: true, cancelable: true });
  send(event);
  return event;
};
/** A finger or a mouse: detail counts the clicks. */
const release = () => send(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }));
/** A switch, a screen reader or a key: a click and nothing before it. */
const clickOnly = () => act(() => button.click());
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/** Time passes and no timer runs, as on a sleeping tablet. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);
const wake = { pointerdown: () => input('pointerdown'), keydown: () => key('Enter'), wheel: () => input('wheel'), touchmove: () => input('touchmove'), click: clickOnly };

it.each(Object.entries(wake))('%s after a sleep past the limit erases the last visit once, presses nothing, and locks nobody out', (_, touch) => {
  const { erase, hook } = start();
  sleep(6 * MINUTE);
  touch();
  expect(erase).toHaveBeenCalledTimes(1);
  expect(press).not.toHaveBeenCalled();
  expect(hook.result.current.secondsLeft).toBeNull();
  sleep(30_000);
  clickOnly();
  expect(press).toHaveBeenCalledTimes(1);
  expect(erase).toHaveBeenCalledTimes(1);
});

it('the touch that erases an overdue visit does not press the fresh screen, also when the start screen needs no timer', () => {
  const { erase, hook } = start();
  sleep(6 * MINUTE);
  input('pointerdown');
  hook.rerender({ enabled: false });
  release();
  expect(press).not.toHaveBeenCalled();
  input('pointerdown');
  release();
  expect(press).toHaveBeenCalledTimes(1);
  expect(erase).toHaveBeenCalledTimes(1);
});

it('Back after a sleep past the limit erases the last visit and locks nobody out', () => {
  const { erase, hook } = start();
  pass(5 * MINUTE + 30_000);
  sleep(MINUTE);
  act(() => hook.result.current.onClose());
  expect(erase).toHaveBeenCalledTimes(1);
  clickOnly();
  expect(press).toHaveBeenCalledTimes(1);
});

const answers = { 'a tap': () => { input('pointerdown'); release(); }, 'a click alone': clickOnly, Escape: () => key('Escape') };
it.each(Object.entries(answers))('%s answers the warning, which leaves a moment later and keeps the visit', (_, answer) => {
  const { erase, hook } = start();
  // A press that began on the last screen and never ended there must not matter.
  input('pointerdown');
  key('Enter');
  hook.rerender({ enabled: false });
  hook.rerender({ enabled: true });
  pass(5 * MINUTE + 30_000);
  expect(hook.result.current.secondsLeft).toBe(30);
  answer();
  pass(299);
  expect(hook.result.current.secondsLeft).not.toBeNull();
  pass(1);
  expect(hook.result.current.secondsLeft).toBeNull();
  pass(4 * MINUTE + 59_000);
  expect(hook.result.current.secondsLeft).toBeNull();
  expect(erase).not.toHaveBeenCalled();
});

it('Back answers the warning, and the next one shows again', () => {
  const { erase, hook } = start();
  pass(5 * MINUTE + 30_000);
  act(() => hook.result.current.onClose());
  expect(hook.result.current.secondsLeft).toBeNull();
  pass(5 * MINUTE + 1000);
  expect(hook.result.current.secondsLeft).toBeGreaterThan(50);
  expect(erase).not.toHaveBeenCalled();
});

it.each(['pointerdown', 'wheel', 'touchmove'])('%s without an answer gives the full minute again, and no more', (name) => {
  const { erase, hook } = start();
  pass(5 * MINUTE + 50_000);
  input(name);
  pass(1000);
  expect(hook.result.current.secondsLeft).toBeGreaterThan(58);
  pass(MINUTE);
  expect(erase).toHaveBeenCalledTimes(1);
});

it('a finger that goes down on the warning presses nothing when it comes up after the warning left', () => {
  start();
  pass(5 * MINUTE + 30_000);
  clickOnly();
  press.mockClear();
  pass(200);
  input('pointerdown');
  pass(200);
  release();
  expect(press).not.toHaveBeenCalled();
});

it('a held key acts once and does not keep the visit', () => {
  const { erase } = start();
  expect(key('Enter').defaultPrevented).toBe(false);
  for (let i = 0; i < 13; i++) {
    pass(MINUTE / 2);
    expect(key('Enter', true).defaultPrevented).toBe(true);
    expect(key('Escape', true).defaultPrevented).toBe(true);
    expect(key(' ', true).defaultPrevented).toBe(true);
    expect(key('a', true).defaultPrevented).toBe(false);
  }
  expect(erase).toHaveBeenCalledTimes(1);
});

it.each([['textarea', '', false], ['input', 'text', false], ['input', 'password', false], ['input', 'checkbox', true]])('a held Space in a %s %s: dropped is %s', (tag, type, dropped) => {
  start();
  const field = document.body.appendChild(document.createElement(tag));
  if (type) field.setAttribute('type', type);
  const event = new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true });
  act(() => void field.dispatchEvent(event));
  expect(event.defaultPrevented).toBe(dropped);
  field.remove();
});

it('a person who comes back in time keeps the visit for six more minutes', () => {
  const { erase, hook } = start();
  sleep(6 * MINUTE - 1);
  input('pointerdown');
  pass(5 * MINUTE + 30_000);
  expect(erase).not.toHaveBeenCalled();
  expect(hook.result.current.secondsLeft).toBeLessThanOrEqual(31);
  pass(31_000);
  expect(erase).toHaveBeenCalledTimes(1);
});

it('a scroll is not a person', () => {
  const { erase } = start();
  for (let i = 0; i < 6; i++) {
    pass(MINUTE);
    input('scroll');
  }
  expect(erase).toHaveBeenCalledTimes(1);
});
