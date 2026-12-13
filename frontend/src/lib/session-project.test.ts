import { describe, expect, it } from 'vitest';
import { projectCookieRepaired } from '@/lib/session-project';

describe('projectCookieRepaired', () => {
  it('is false when the cookie already names the selected project', () => {
    expect(projectCookieRepaired('p1', 'p1')).toBe(false);
  });

  it('is true when the cookie is absent or names another project', () => {
    expect(projectCookieRepaired('p1', undefined)).toBe(true);
    expect(projectCookieRepaired('p1', 'gone')).toBe(true);
  });

  it('is false when there is no project to select', () => {
    expect(projectCookieRepaired(undefined, 'gone')).toBe(false);
  });
});
