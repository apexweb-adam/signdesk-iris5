import { useLayoutEffect, useRef } from 'react';

/** Modal, so it also shows above a full-screen reply. Closing it gives the focus back. */
export function IdleWarning({ secondsLeft, onStay }: { secondsLeft: number; onStay: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => shown?.close();
  }, []);
  return (
    <dialog ref={dialog} className="idle" role="alertdialog" aria-labelledby="idle-title">
      <p id="idle-title">Are you still here? This visit will be erased in <strong>{secondsLeft}</strong> seconds.</p>
      <button type="button" className="primary" onClick={onStay}>I am still here</button>
    </dialog>
  );
}
