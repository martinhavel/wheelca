'use client';
import { useEffect, useRef } from 'react';

/**
 * a11y hook for modal dialogs:
 *   - traps Tab inside the dialog
 *   - closes on Escape
 *   - moves focus to the first focusable element on mount
 *   - restores focus to the previously focused element on unmount
 *
 * Usage:
 *   const ref = useDialog(onClose);
 *   <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="title-id">...</div>
 */
export function useDialog(onClose) {
  const ref = useRef(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const previouslyFocused = typeof document !== 'undefined' ? document.activeElement : null;

    const focusableSelector =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const focusables = () => Array.from(node.querySelectorAll(focusableSelector))
      .filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);

    // Initial focus
    const first = focusables()[0];
    if (first) first.focus();
    else node.focus();

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = focusables();
      if (list.length === 0) return;
      const firstEl = list[0];
      const lastEl = list[list.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && active === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };

    node.addEventListener('keydown', onKeyDown);
    return () => {
      node.removeEventListener('keydown', onKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [onClose]);

  return ref;
}
