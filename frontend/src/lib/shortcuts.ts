// Keyboard shortcuts that exist today. The help dialog lists exactly these, and the command host listens for them.
export type ShortcutAction = 'palette' | 'help';

export interface ShortcutInfo {
  id: string;
  /** "Mod" shows as Ctrl, or the Command key on Apple platforms. */
  keys: readonly string[];
  description: string;
}

export const globalShortcuts: readonly ShortcutInfo[] = [
  { id: 'palette', keys: ['Mod', 'K'], description: 'Search or jump to a page' },
  { id: 'help', keys: ['?'], description: 'Show keyboard shortcuts' },
  { id: 'rows', keys: ['J', 'K'], description: 'Move to the next or previous row in a table' },
  { id: 'close', keys: ['Esc'], description: 'Close a dialog or menu' },
];

export const paletteShortcuts: readonly ShortcutInfo[] = [
  { id: 'move', keys: ['↑', '↓'], description: 'Move through results' },
  { id: 'open', keys: ['Enter'], description: 'Open the selected result' },
];

type KeyEventLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

export function matchShortcut(event: KeyEventLike): ShortcutAction | null {
  if (event.altKey) return null;
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'k') return 'palette';
  if (!event.ctrlKey && !event.metaKey && event.key === '?') return 'help';
  return null;
}

/** True when typing here should not trigger single-key shortcuts. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  const role = target.getAttribute('role');
  return role === 'textbox' || role === 'combobox' || role === 'searchbox';
}

export function isApplePlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
}

export function keyLabel(key: string, apple: boolean): string {
  if (key === 'Mod') return apple ? '⌘' : 'Ctrl';
  return key;
}
