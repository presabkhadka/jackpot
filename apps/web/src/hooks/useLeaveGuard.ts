'use client';

import { useEffect } from 'react';

/**
 * While `active`, closing or reloading the tab asks for confirmation first
 * (the browser's own "Leave site?" / "Reload site?" dialog; its text can't be customised).
 */
export function useLeaveGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers need returnValue set to show the dialog.
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [active]);
}
