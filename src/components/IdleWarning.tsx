import { useLayoutEffect, useRef } from 'react';

/** Modal, so it also shows above a full-screen reply. Closing it gives the focus back. */
export function IdleWarning({ secondsLeft, onPresent }: { secondsLeft: number; onPresent: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => shown?.close();
  }, []);
  return (
    <dialog
      ref={dialog} className="idle" role="alertdialog" aria-labelledby="idle-title" onClose={onPresent}
      // Escape or the Back gesture is an answer too, but a held Escape must not go on to close the reply below.
      onCancel={(event) => { event.preventDefault(); onPresent(); }}
    >
      <p id="idle-title">Are you still here? This visit will be erased in <strong>{secondsLeft}</strong> seconds.</p>
      {/* No handler: useIdleReset counts any press, and waits for its end. */}
      <button type="button" className="primary">I am still here</button>
    </dialog>
  );
}
