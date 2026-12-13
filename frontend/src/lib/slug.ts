// Pipeline slugs must match ^[a-z][a-z0-9-]{1,99}$ on the API.
const FALLBACK_SLUG = 'pipeline';

/** Turns a display name into a slug: lower case, words joined by single hyphens, starting with a letter. */
export function slugFromName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, 100)
    .replace(/-+$/, '');
  return slug.length >= 2 ? slug : FALLBACK_SLUG;
}

/** Cleans a slug the user is typing without fighting them: no capitals, spaces or stray characters. */
export function cleanSlugInput(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 100);
}

/** Returns `slug`, or `slug-2`, `slug-3` ... when it is already taken. */
export function uniqueSlug(slug: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(slug)) return slug;
  for (let n = 2; ; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${slug.slice(0, 100 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}
