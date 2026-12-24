import { useCallback, useEffect, useRef, useState } from 'react';

const QUIET_MS = 5 * 60_000;
const WARNING_S = 60;

/** A shared kiosk must not show one visitor's health details to the next. */
export function useIdleReset(enabled: boolean, onReset: () => void) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const last = useRef(Date.now());
  const stay = useCallback(() => {
    last.current = Date.now();
    setSecondsLeft(null);
  }, []);

  useEffect(() => {
    if (!enabled) return setSecondsLeft(null);
    stay();
    const events = ['pointerdown', 'keydown', 'scroll'] as const;
    for (const name of events) window.addEventListener(name, stay, { capture: true, passive: true });
    const timer = setInterval(() => {
      const left = Math.ceil((last.current + QUIET_MS + WARNING_S * 1000 - Date.now()) / 1000);
      if (left > WARNING_S) return;
      if (left > 0) return setSecondsLeft(left);
      setSecondsLeft(null);
      onReset();
    }, 1000);
    return () => {
      clearInterval(timer);
      for (const name of events) window.removeEventListener(name, stay, { capture: true });
    };
  }, [enabled, onReset, stay]);

  return { secondsLeft, stay };
}
