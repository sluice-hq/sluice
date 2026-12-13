import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { render, screen } from '@testing-library/react';
import { formatLocalTime, LocalTime } from './local-time';

describe('LocalTime', () => {
  it('renders UTC on the server so hydration matches', () => {
    const html = renderToString(<LocalTime value="2026-12-11T15:39:12Z" />);
    expect(html).toContain('Dec 11, 2026, 3:39 PM UTC');
  });

  it('switches to local time in the browser', () => {
    render(<LocalTime value="2026-12-11T15:39:12Z" />);
    expect(screen.getByText(formatLocalTime('2026-12-11T15:39:12Z', 'date-time')).getAttribute('datetime')).toBe('2026-12-11T15:39:12Z');
  });

  it('says when there is no timestamp', () => {
    render(<LocalTime value={null} />);
    expect(screen.getByText('Not available')).toBeTruthy();
  });

  it('survives an unparseable value', () => {
    expect(formatLocalTime('garbage', 'date')).toBe('Not available');
  });
});
