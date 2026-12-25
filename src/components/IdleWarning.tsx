import { useLayoutEffect, useRef } from 'react';

/** Modal, so it also shows above a full-screen reply. Closing it gives the focus back. */
export function IdleWarning({ secondsLeft, onPresent }: { secondsLeft: number; onPresent: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    // A held Escape repeats: it would close this, then the reply below. The key itself already counts as presence.
    const keepOpen = (event: KeyboardEvent) => { if (event.key === 'Escape') event.preventDefault(); };
    window.addEventListener('keydown', keepOpen, true);
    return () => {
      window.removeEventListener('keydown', keepOpen, true);
      shown?.close();
    };
  }, []);
  return (
    // The Back gesture closes it without a key, and is an answer too.
    <dialog ref={dialog} className="idle" role="alertdialog" aria-labelledby="idle-title" onClose={onPresent}>
      <p id="idle-title">Are you still here? This visit will be erased in <strong>{secondsLeft}</strong> seconds.</p>
      {/* No handler: useIdleReset counts any press, and waits for its end. */}
      <button type="button" className="primary">I am still here</button>
    </dialog>
  );
}
