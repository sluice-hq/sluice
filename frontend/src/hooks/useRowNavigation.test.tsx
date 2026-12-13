import { useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useRowNavigation } from '@/hooks/useRowNavigation';
import { globalShortcuts } from '@/lib/shortcuts';

function Table({ rows = ['one', 'two', 'three'] }: { rows?: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useRowNavigation(ref);
  return (
    <>
      <input aria-label="Search" />
      <div ref={ref}>
        <table>
          <thead><tr><th>Name</th></tr></thead>
          <tbody>
            {rows.map((name) => (
              <tr key={name}>
                <td><a href={`/media/${name}`} data-row-link>{name}</a> <a href={`/other/${name}`}>{name} other</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

afterEach(cleanup);

const press = (key: string, init: KeyboardEventInit = {}, target: Element | Document = document) =>
  fireEvent.keyDown(target, { key, ...init });

describe('useRowNavigation', () => {
  it('J starts at the first row and moves down, K moves back up', () => {
    render(<Table />);
    press('j');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'one' }));
    press('j');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'two' }));
    press('k');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'one' }));
  });

  it('the arrow keys move once focus is inside the table', () => {
    render(<Table />);
    screen.getByRole('link', { name: 'one' }).focus();
    press('ArrowDown');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'two' }));
    press('ArrowUp');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'one' }));
  });

  it('from a secondary link, moves relative to that row', () => {
    render(<Table />);
    screen.getByRole('link', { name: 'two other' }).focus();
    press('j');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'three' }));
  });

  it('stops at the first and last rows', () => {
    render(<Table />);
    press('j');
    press('k');
    press('k');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'one' }));
    press('j'); press('j'); press('j'); press('j');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'three' }));
  });

  it('leaves the arrow keys and K alone when focus is outside the table, so the page still scrolls', () => {
    render(<Table />);
    const down = fireEvent.keyDown(document, { key: 'ArrowDown' });
    const up = fireEvent.keyDown(document, { key: 'k' });
    expect(down && up).toBe(true); // not cancelled
    expect(document.activeElement).toBe(document.body);
  });

  it('cancels the key it handles, so the page does not also scroll', () => {
    render(<Table />);
    expect(fireEvent.keyDown(document, { key: 'j' })).toBe(false);
  });

  it('ignores keys typed into a field', () => {
    render(<Table />);
    const input = screen.getByLabelText('Search');
    input.focus();
    press('j', {}, input);
    press('ArrowDown', {}, input);
    expect(document.activeElement).toBe(input);
  });

  it('ignores any modifier', () => {
    render(<Table />);
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) press('j', { [modifier]: true });
    expect(document.activeElement).toBe(document.body);
  });

  it('does nothing for a table with no rows', () => {
    render(<Table rows={[]} />);
    expect(fireEvent.keyDown(document, { key: 'j' })).toBe(true);
  });

  it('stops listening once unmounted', () => {
    const { unmount } = render(<Table />);
    unmount();
    expect(fireEvent.keyDown(document, { key: 'j' })).toBe(true);
  });

  it('is listed in the shortcut help', () => {
    expect(globalShortcuts.find((shortcut) => shortcut.id === 'rows')?.keys).toEqual(['J', 'K']);
  });
});
