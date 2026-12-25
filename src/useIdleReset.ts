import { useCallback, useEffect, useRef, useState } from 'react';

const QUIET_MS = 5 * 60_000;
const WARNING_S = 60;
const LIMIT_MS = QUIET_MS + WARNING_S * 1000;
/** The warning stays this long after the answer, so a double tap does not reach what is under it. */
const LEAVE_MS = 300;

const TEXT_FIELD = 'textarea, input:not([type=checkbox], [type=radio], [type=file])';

/** Keys that press a button or close a dialog. In a text field, Space is a letter. */
const acts = ({ key, target }: KeyboardEvent) =>
  key === 'Enter' || key === 'Escape' || (key === ' ' && !(target instanceof Element && target.matches(TEXT_FIELD)));

/** A shared kiosk must not show one visitor's health details to the next. */
export function useIdleReset(enabled: boolean, onReset: () => void) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const last = useRef(Date.now());
  const warning = useRef(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Goes up when the warning comes or leaves and when a visit is erased. */
  const screen = useRef(0);
  /** The screen on which the finger or the mouse button last went down. */
  const pressedOn = useRef<number | null>(null);

  const show = useCallback((seconds: number | null) => {
    if (warning.current !== (seconds !== null)) screen.current++;
    warning.current = seconds !== null;
    clearTimeout(leaving.current);
    leaving.current = undefined;
    setSecondsLeft(seconds);
  }, []);

  const erase = useCallback(() => {
    screen.current++;
    last.current = Date.now();
    show(null);
    onReset();
  }, [onReset, show]);

  // A sleeping tablet runs no timers, so the touch that wakes it may be the next visitor's.
  const overdue = () => Date.now() - last.current >= LIMIT_MS;

  /** The Back gesture closed the warning. */
  const onClose = useCallback(() => {
    if (overdue()) return erase();
    last.current = Date.now();
    show(null);
  }, [erase, show]);

  useEffect(() => {
    /** Someone is here. While the warning asks, only an answer keeps the visit: the rest gives them the full minute again. */
    const present = () => {
      const asking = warning.current && leaving.current === undefined;
      last.current = Date.now() - (asking ? QUIET_MS : 0);
    };
    const answer = () => {
      last.current = Date.now();
      clearTimeout(leaving.current);
      leaving.current = setTimeout(() => show(null), LEAVE_MS);
    };
    const drop = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onPress = (event: Event) => {
      if (event.type === 'pointerdown') pressedOn.current = screen.current;
      if (!enabled) return;
      if (!overdue()) return present();
      event.stopImmediatePropagation();
      erase();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) {
        // One press, one action: a held key must not go on to the next screen, or keep an empty kiosk awake.
        if (acts(event)) drop(event);
        return;
      }
      if (!enabled) return;
      if (overdue()) {
        drop(event);
        return erase();
      }
      present();
      if (warning.current && event.key === 'Escape') {
        drop(event);
        answer();
      }
    };
    const onClick = (event: MouseEvent) => {
      // detail is 0 for a click from the keyboard, a switch or a screen reader: those have no press to compare.
      const elsewhere = event.detail > 0 && pressedOn.current !== null && pressedOn.current !== screen.current;
      pressedOn.current = null;
      if (elsewhere) return drop(event);
      if (!enabled) return;
      if (overdue()) {
        drop(event);
        return erase();
      }
      if (warning.current) answer();
      else present();
    };
    // Not 'scroll': the page also scrolls by itself, and that would keep an empty kiosk awake.
    const presses = ['pointerdown', 'wheel', 'touchmove'];
    for (const name of presses) window.addEventListener(name, onPress, { capture: true, passive: true });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('click', onClick, true);
    return () => {
      for (const name of presses) window.removeEventListener(name, onPress, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('click', onClick, true);
    };
  }, [enabled, erase, show]);

  useEffect(() => {
    if (!enabled) return;
    last.current = Date.now();
    const timer = setInterval(() => {
      const left = Math.ceil((last.current + LIMIT_MS - Date.now()) / 1000);
      if (left <= 0) erase();
      else if (left <= WARNING_S) show(left);
    }, 1000);
    return () => {
      clearInterval(timer);
      show(null);
    };
  }, [enabled, erase, show]);

  return { secondsLeft, onClose };
}
