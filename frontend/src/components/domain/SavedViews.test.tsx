import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let search = 'status=FAILED';
let projectId: string | undefined = 'project-a';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock('@/hooks/useSelectedProjectId', () => ({ useSelectedProjectId: () => projectId }));

import { SavedViews } from '@/components/domain/SavedViews';
import { MAX_SAVED_VIEWS, readViews } from '@/lib/saved-views';

beforeEach(() => { window.localStorage.clear(); search = 'status=FAILED'; projectId = 'project-a'; });
afterEach(cleanup);

async function save(name: string) {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save view' })); });
  fireEvent.change(screen.getByRole('textbox', { name: 'View name' }), { target: { value: name } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
}

describe('SavedViews', () => {
  it('saves the current filters under a name and shows them as a link to that query', async () => {
    render(<SavedViews page="runs" />);
    await save('Failed runs');
    const link = within(screen.getByRole('navigation', { name: 'Saved views' })).getByRole('link', { name: 'Failed runs' });
    expect(link.getAttribute('href')).toBe('/runs?status=FAILED');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(readViews(window.localStorage, 'project-a', 'runs')).toEqual([{ name: 'Failed runs', query: 'status=FAILED' }]);
  });

  it('removes a view with a button named after it', async () => {
    render(<SavedViews page="runs" />);
    await save('Failed runs');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove saved view Failed runs' })); });
    expect(screen.queryByRole('link', { name: 'Failed runs' })).toBeNull();
    expect(readViews(window.localStorage, 'project-a', 'runs')).toEqual([]);
  });

  it('cannot save without a filter', () => {
    search = 'page=2';
    render(<SavedViews page="runs" />);
    expect((screen.getByRole('button', { name: 'Save view' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says why when the page is at its limit', async () => {
    render(<SavedViews page="media" />);
    for (let index = 0; index < MAX_SAVED_VIEWS; index += 1) {
      search = `q=${index}`;
      cleanup();
      render(<SavedViews page="media" />);
      await save(`View ${index}`);
    }
    search = 'q=extra';
    cleanup();
    render(<SavedViews page="media" />);
    await save('One too many');
    expect(screen.getByRole('alert').textContent).toContain(`${MAX_SAVED_VIEWS} views`);
    expect(screen.getAllByRole('link')).toHaveLength(MAX_SAVED_VIEWS);
  });

  it('shows only the views of the selected project', async () => {
    render(<SavedViews page="runs" />);
    await save('Mine');
    cleanup();
    projectId = 'project-b';
    render(<SavedViews page="runs" />);
    expect(screen.queryByRole('link', { name: 'Mine' })).toBeNull();
  });

  it('renders nothing until the project is known', () => {
    projectId = undefined;
    const { container } = render(<SavedViews page="runs" />);
    expect(container.firstChild).toBeNull();
  });
});
