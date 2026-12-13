import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import { CommandHost } from '@/components/command/CommandHost';

// jsdom has no layout, so it has no scrollIntoView.
beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });

afterEach(() => {
  cleanup();
  document.documentElement.className = '';
});

describe('CommandHost', () => {
  it('renders only the trigger until something opens the palette', () => {
    render(<CommandHost />);
    expect(screen.getByRole('button', { name: 'Search or jump to' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the palette with Ctrl+K, filters pages as you type and opens the chosen one', async () => {
    render(<CommandHost />);
    await act(async () => { fireEvent.keyDown(window, { key: 'k', ctrlKey: true }); });

    const dialog = await screen.findByRole('dialog', { name: 'Search or jump to' });
    const input = await screen.findByRole('combobox', { name: 'Search or jump to' });
    expect(dialog).toBeTruthy();
    expect(screen.getAllByRole('option').length).toBeGreaterThan(8);

    fireEvent.change(input, { target: { value: 'gov' } });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain('Governance');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id);

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/governance');
  });

  it('says so when nothing matches', async () => {
    render(<CommandHost />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Search or jump to' })); });
    const input = await screen.findByRole('combobox', { name: 'Search or jump to' });
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No matches')).toBeTruthy();
  });

  it('lists the shortcuts that exist when ? is pressed outside a field', async () => {
    render(<CommandHost />);
    await act(async () => { fireEvent.keyDown(document.body, { key: '?', shiftKey: true }); });
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(dialog.textContent).toContain('Search or jump to a page');
    expect(dialog.textContent).toContain('Show keyboard shortcuts');
    expect(dialog.textContent).toContain('Close a dialog or menu');
  });

  it('ignores ? while typing in a field', async () => {
    render(<><input aria-label="Name" /><CommandHost /></>);
    await act(async () => { fireEvent.keyDown(screen.getByLabelText('Name'), { key: '?', shiftKey: true }); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
