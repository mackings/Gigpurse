"use client";

import { useRef } from "react";

const DOUBLE_PRESS_MS = 400;

// Stops one intended press from acting twice. The wrapped handler ignores a
// press that lands right after the last one, while the last one's work is
// still running (when the handler returns its promise), or on a popup that is
// already closing. Cancelling the click also stops a submit button from
// submitting its form again.
export function usePressLock() {
  const lastPress = useRef(-Infinity);
  const running = useRef(false);

  return (handler) => (event) => {
    const closing = event.currentTarget.closest('[role="dialog"][data-state="closed"], [role="alertdialog"][data-state="closed"]');
    if (running.current || closing || event.timeStamp - lastPress.current < DOUBLE_PRESS_MS) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    lastPress.current = event.timeStamp;
    const result = handler?.(event);
    if (typeof result?.finally === "function") {
      running.current = true;
      return result.finally(() => {
        running.current = false;
      });
    }
    return result;
  };
}
