import { useLayoutEffect, useRef } from 'react';

/** Modal, so it also shows above a full-screen reply. Closing it gives the focus back. */
export function IdleWarning({ secondsLeft, onClose }: { secondsLeft: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => shown?.close();
  }, []);
  return (
    <dialog ref={dialog} className="idle" role="alertdialog" aria-labelledby="idle-title" onClose={onClose}>
      <p id="idle-title">Are you still here? This visit will be erased in <strong>{secondsLeft}</strong> seconds.</p>
      {/* No handler: useIdleReset takes any click as the answer. */}
      <button type="button" className="primary">I am still here</button>
    </dialog>
  );
}
