import { describe, expect, it } from 'vitest';
import { cleanSlugInput, slugFromName, uniqueSlug } from '@/lib/slug';

const VALID = /^[a-z][a-z0-9-]{1,99}$/;

describe('slugFromName', () => {
  it('derives the slug of the default name, so a fresh form keeps "my-pipeline"', () => {
    expect(slugFromName('My pipeline')).toBe('my-pipeline');
  });

  it('lower-cases and joins words with single hyphens', () => {
    expect(slugFromName('  Product   Images -- v2 ')).toBe('product-images-v2');
    expect(slugFromName('Form pipeline 1730000000000')).toBe('form-pipeline-1730000000000');
  });

  it('strips accents and symbols', () => {
    expect(slugFromName('Café & Crème!')).toBe('cafe-creme');
  });

  it('starts with a letter, since the API rejects other starts', () => {
    expect(slugFromName('2024 images')).toBe('images');
    expect(slugFromName('-- thumbs')).toBe('thumbs');
  });

  it('falls back to "pipeline" when nothing usable is left', () => {
    for (const name of ['', '   ', '!!!', '123', '日本語', 'a']) expect(slugFromName(name)).toBe('pipeline');
  });

  it('never exceeds 100 characters or ends on a hyphen', () => {
    const slug = slugFromName(`${'word '.repeat(60)}`);
    expect(slug.length).toBeLessThanOrEqual(100);
    expect(slug.endsWith('-')).toBe(false);
  });

  it('always produces a slug the API accepts', () => {
    for (const name of ['My pipeline', 'x', '   ', 'A'.repeat(300), '9 lives', 'Ünïcödé', 'a-b_c d']) {
      expect(slugFromName(name)).toMatch(VALID);
    }
  });
});

describe('cleanSlugInput', () => {
  it('keeps lower-case letters, digits and hyphens', () => {
    expect(cleanSlugInput('My Slug_1')).toBe('my-slug-1');
  });

  it('drops leading digits and hyphens and caps the length', () => {
    expect(cleanSlugInput('9-lives')).toBe('lives');
    expect(cleanSlugInput('a'.repeat(150))).toHaveLength(100);
  });

  it('allows a trailing hyphen while the user is still typing', () => {
    expect(cleanSlugInput('my-')).toBe('my-');
  });
});

describe('uniqueSlug', () => {
  it('keeps a free slug', () => {
    expect(uniqueSlug('my-pipeline', ['other'])).toBe('my-pipeline');
  });

  it('numbers a slug that is taken, so a second pipeline does not clash', () => {
    expect(uniqueSlug('my-pipeline', ['my-pipeline'])).toBe('my-pipeline-2');
    expect(uniqueSlug('my-pipeline', ['my-pipeline', 'my-pipeline-2', 'my-pipeline-3'])).toBe('my-pipeline-4');
  });

  it('stays within 100 characters', () => {
    const long = 'a'.repeat(100);
    const result = uniqueSlug(long, [long]);
    expect(result).toHaveLength(100);
    expect(result.endsWith('-2')).toBe(true);
    expect(result).toMatch(/^[a-z][a-z0-9-]{1,99}$/);
  });
});
