import { useLayoutEffect, useRef } from 'react';

const focusable = 'button, input, select, textarea, a[href], summary, [tabindex]';

export function useModalDialog(open, openerRef) {
  const dialogRef = useRef(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;

    const opener = openerRef?.current ?? document.activeElement;
    dialog.showModal();
    dialog.querySelector('[data-dialog-initial-focus]')?.focus({ preventScroll: true });

    return () => {
      dialog.close();
      if (opener?.isConnected && opener.getClientRects().length > 0) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open, openerRef]);

  return dialogRef;
}

export function trapDialogTab(event) {
  if (event.key !== 'Tab') return;
  const dialog = event.currentTarget;
  const controls = Array.from(dialog.querySelectorAll(focusable)).filter((element) =>
    element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0
      && getComputedStyle(element).visibility === 'visible' && !element.closest('[inert]'),
  );
  const focused = controls.indexOf(document.activeElement);
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && focused <= 0) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && focused === controls.length - 1) {
    event.preventDefault();
    first?.focus();
  }
}
