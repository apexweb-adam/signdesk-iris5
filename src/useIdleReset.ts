import { useCallback, useEffect, useRef, useState } from 'react';

const QUIET_MS = 5 * 60_000;
const WARNING_S = 60;
const LIMIT_MS = QUIET_MS + WARNING_S * 1000;

/** A shared kiosk must not show one visitor's health details to the next. */
export function useIdleReset(enabled: boolean, onReset: () => void) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const last = useRef(Date.now());
  const stay = useCallback(() => {
    last.current = Date.now();
    setSecondsLeft(null);
  }, []);
  const erase = useCallback(() => {
    stay();
    onReset();
  }, [onReset, stay]);

  useEffect(() => {
    if (!enabled) return setSecondsLeft(null);
    stay();
    const onInput = () => {
      // A sleeping tablet runs no timers, so the touch that wakes it may be the next visitor's.
      if (Date.now() - last.current >= LIMIT_MS) return erase();
      // The next tick hides the warning. Hiding it now would let the same press land on what is under it.
      last.current = Date.now();
    };
    // Not 'scroll': the page also scrolls by itself, and that would keep an empty kiosk awake.
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    for (const name of events) window.addEventListener(name, onInput, { capture: true, passive: true });
    const timer = setInterval(() => {
      const left = Math.ceil((last.current + LIMIT_MS - Date.now()) / 1000);
      if (left > WARNING_S) return setSecondsLeft(null);
      if (left > 0) return setSecondsLeft(left);
      erase();
    }, 1000);
    return () => {
      clearInterval(timer);
      for (const name of events) window.removeEventListener(name, onInput, { capture: true });
    };
  }, [enabled, erase, stay]);

  return { secondsLeft, stay };
}
