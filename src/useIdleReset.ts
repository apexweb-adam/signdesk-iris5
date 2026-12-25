import { useCallback, useEffect, useRef, useState } from 'react';

const QUIET_MS = 5 * 60_000;
const WARNING_S = 60;
const LIMIT_MS = QUIET_MS + WARNING_S * 1000;
const SETTLE_MS = 300;

// Not 'scroll': the page also scrolls by itself, and that would keep an empty kiosk awake.
const DOWN = ['pointerdown', 'keydown'];
const UP = ['pointerup', 'pointercancel', 'keyup'];
// A click is no end: a held Enter clicks again and again. Switch and screen reader users may send only clicks.
const INPUT = [...DOWN, ...UP, 'click', 'wheel', 'touchmove'];

/** The press that erased a visit must not also press a button on the fresh screen. */
function dropThisPress() {
  const next = new AbortController();
  const { signal } = next;
  window.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal });
  for (const name of DOWN) window.addEventListener(name, () => next.abort(), { capture: true, signal });
  for (const name of UP) window.addEventListener(name, () => setTimeout(() => next.abort(), SETTLE_MS), { capture: true, signal });
}

/** A shared kiosk must not show one visitor's health details to the next. */
export function useIdleReset(enabled: boolean, onReset: () => void) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const last = useRef(Date.now());
  const held = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);

  const restart = useCallback(() => {
    clearTimeout(settle.current);
    last.current = Date.now();
    setSecondsLeft(null);
  }, []);

  /** Someone is here. The warning leaves only when their press is over, so it cannot land on what is under it. */
  const present = useCallback((event?: { type: string; stopPropagation: () => void }) => {
    const type = event?.type ?? '';
    // A sleeping tablet runs no timers, so the touch that wakes it may be the next visitor's.
    if (Date.now() - last.current >= LIMIT_MS) {
      event?.stopPropagation();
      if (type !== 'click') dropThisPress();
      restart();
      return onReset();
    }
    last.current = Date.now();
    if (DOWN.includes(type)) held.current = true;
    if (UP.includes(type)) held.current = false;
    clearTimeout(settle.current);
    if (!held.current) settle.current = setTimeout(() => setSecondsLeft(null), SETTLE_MS);
  }, [onReset, restart]);

  useEffect(() => {
    if (!enabled) return setSecondsLeft(null);
    restart();
    for (const name of INPUT) window.addEventListener(name, present, { capture: true, passive: true });
    const timer = setInterval(() => {
      const left = Math.ceil((last.current + LIMIT_MS - Date.now()) / 1000);
      if (left > WARNING_S) return;
      if (left > 0) return setSecondsLeft(left);
      restart();
      onReset();
    }, 1000);
    return () => {
      clearInterval(timer);
      clearTimeout(settle.current);
      for (const name of INPUT) window.removeEventListener(name, present, { capture: true });
    };
  }, [enabled, onReset, present, restart]);

  return { secondsLeft, present };
}
