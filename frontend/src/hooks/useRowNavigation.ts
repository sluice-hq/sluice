import { useEffect, type RefObject } from 'react';
import { isEditableTarget } from '@/lib/shortcuts';

/** Mark the link that opens a row with this attribute; Enter on the focused link opens it. */
export const ROW_LINK_ATTRIBUTE = 'data-row-link';

/**
 * J or Down moves focus to the next row's primary link, K or Up to the previous one. J starts at the first row
 * from anywhere on the page; the arrow keys only act once focus is already inside the table, so they keep
 * scrolling the page otherwise. Keys typed into a field, or pressed with any modifier, are left alone.
 */
export function useRowNavigation(containerRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const direction = key === 'j' || key === 'ArrowDown' ? 1 : key === 'k' || key === 'ArrowUp' ? -1 : 0;
      if (direction === 0 || isEditableTarget(event.target)) return;
      // An open dialog (shortcut help, the mobile menu) owns the keyboard; rows behind it must not take focus.
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;

      const container = containerRef.current;
      if (!container) return;
      const rows = [...container.querySelectorAll<HTMLElement>('tbody tr')]
        .filter((row) => row.querySelector(`[${ROW_LINK_ATTRIBUTE}]`));
      if (rows.length === 0) return;

      const current = rows.findIndex((row) => row.contains(document.activeElement));
      const isArrow = key.startsWith('Arrow');
      if (current === -1 && (isArrow || direction === -1)) return;

      const next = current === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, current + direction));
      // At the first or last row there is nowhere to go, so the page keeps its own scrolling.
      if (next === current) return;
      event.preventDefault();
      rows[next].querySelector<HTMLElement>(`[${ROW_LINK_ATTRIBUTE}]`)?.focus();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [containerRef]);
}
