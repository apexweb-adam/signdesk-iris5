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

it('the warning goes away after any input, but not within the same press', () => {
  const { erase, hook } = start();
  act(() => void vi.advanceTimersByTime(5 * MINUTE + 30_000));
  expect(hook.result.current.secondsLeft).toBe(30);
  input('pointerdown');
  expect(hook.result.current.secondsLeft).toBe(30);
  act(() => void vi.advanceTimersByTime(1000));
  expect(hook.result.current.secondsLeft).toBeNull();
  expect(erase).not.toHaveBeenCalled();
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
