// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useIdleReset } from '../src/useIdleReset.ts';

const MINUTE = 60_000;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const start = () => {
  const erase = vi.fn();
  return { erase, hook: renderHook(() => useIdleReset(true, erase)) };
};
const input = (name: string) => act(() => void window.dispatchEvent(new Event(name)));
/** Time passes and no timer runs, as on a sleeping tablet. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);

it.each(['pointerdown', 'keydown', 'wheel', 'touchmove'])('%s after a sleep past the limit erases the last visit', (name) => {
  const { erase, hook } = start();
  sleep(6 * MINUTE);
  input(name);
  expect(erase).toHaveBeenCalledTimes(1);
  input(name);
  expect(erase).toHaveBeenCalledTimes(1);
  expect(hook.result.current.secondsLeft).toBeNull();
});

it('the touch that erases an overdue visit presses nothing on the fresh screen, and the next one does', () => {
  const { erase } = start();
  const press = vi.fn();
  const button = document.body.appendChild(document.createElement('button'));
  button.addEventListener('click', press);
  sleep(6 * MINUTE);
  input('pointerdown');
  act(() => button.click());
  expect(press).not.toHaveBeenCalled();
  input('pointerdown');
  act(() => button.click());
  expect(press).toHaveBeenCalledTimes(1);
  // A screen reader sends only the click: it erases and stops there, and the one after it works.
  sleep(6 * MINUTE);
  act(() => button.click());
  expect(erase).toHaveBeenCalledTimes(2);
  expect(press).toHaveBeenCalledTimes(1);
  act(() => button.click());
  expect(press).toHaveBeenCalledTimes(2);
  button.remove();
});

it.each([['pointerdown', 'pointerup'], ['pointerdown', 'pointercancel'], ['keydown', 'keyup']])('the warning stays from %s until just after %s', (down, up) => {
  const { erase, hook } = start();
  act(() => void vi.advanceTimersByTime(5 * MINUTE + 30_000));
  expect(hook.result.current.secondsLeft).toBe(30);
  input(down);
  input('touchmove');
  act(() => void vi.advanceTimersByTime(5000));
  expect(hook.result.current.secondsLeft).toBe(30);
  input(up);
  act(() => void vi.advanceTimersByTime(299));
  expect(hook.result.current.secondsLeft).toBe(30);
  act(() => void vi.advanceTimersByTime(1));
  expect(hook.result.current.secondsLeft).toBeNull();
  expect(erase).not.toHaveBeenCalled();
});

it('a press that never ends does not keep the visit', () => {
  const { erase } = start();
  act(() => void vi.advanceTimersByTime(5 * MINUTE + 30_000));
  input('pointerdown');
  act(() => void vi.advanceTimersByTime(6 * MINUTE + 1000));
  expect(erase).toHaveBeenCalled();
});

it('a person who comes back in time keeps the visit for six more minutes', () => {
  const { erase, hook } = start();
  sleep(6 * MINUTE - 1);
  input('pointerdown');
  act(() => void vi.advanceTimersByTime(5 * MINUTE + 30_000));
  expect(erase).not.toHaveBeenCalled();
  expect(hook.result.current.secondsLeft).toBeLessThanOrEqual(31);
  act(() => void vi.advanceTimersByTime(31_000));
  expect(erase).toHaveBeenCalledTimes(1);
});

it('a scroll is not a person', () => {
  const { erase } = start();
  for (let i = 0; i < 6; i++) {
    act(() => void vi.advanceTimersByTime(MINUTE));
    input('scroll');
  }
  expect(erase).toHaveBeenCalledTimes(1);
});
