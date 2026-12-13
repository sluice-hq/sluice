import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Reads the tokens out of globals.css and checks every text and background pair the design relies on is 4.5:1 or
// better, in both themes. Edit a colour there and this fails if a pair drops below AA.
const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\r\n/g, '\n');

function tokens(header: string): Record<string, string> {
  const start = css.indexOf(`${header} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]));
}

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

const light = tokens(':root,\n.light');
const dark = tokens('.dark');

// [text token, background token]
const surfaces = ['background', 'card', 'popover'];
const pairs: Array<[string, string]> = [
  ...surfaces.flatMap((bg): Array<[string, string]> => [['foreground', bg], ['muted-foreground', bg], ['link', bg], ['allow', bg], ['review', bg], ['block', bg]]),
  ['foreground', 'stage'], ['muted-foreground', 'stage'], ['link', 'stage'],
  ['foreground', 'muted'], ['muted-foreground', 'muted'], ['link', 'muted'],
  ['foreground', 'sidebar'], ['sidebar-foreground', 'sidebar'], ['sidebar-foreground', 'sidebar-accent'], ['sidebar-accent-foreground', 'sidebar-accent'],
  ['sidebar-primary-foreground', 'sidebar-primary'], ['sidebar-foreground', 'sidebar-primary'],
  ['primary-foreground', 'primary'], ['primary-foreground', 'primary-hover'],
  ['allow', 'allow-subtle'], ['review', 'review-subtle'], ['block', 'block-subtle'],
  ['allow-foreground', 'allow'], ['review-foreground', 'review'], ['block-foreground', 'block'],
  ['link-hover', 'background'], ['link-hover', 'card'],
];
// Decision-coloured text is not placed on the light stage or hover surfaces (see the comment in globals.css).
const lightExceptions = new Set(['allow/stage', 'review/stage', 'block/stage']);

describe.each([['light', light], ['dark', dark]] as const)('%s theme tokens', (name, theme) => {
  it('defines every token the pairs use', () => {
    for (const [fg, bg] of pairs) {
      expect(theme[fg], `${name} --${fg}`).toBeDefined();
      expect(theme[bg], `${name} --${bg}`).toBeDefined();
    }
  });

  it.each(pairs)('--%s on --%s is at least 4.5:1', (fg, bg) => {
    if (name === 'light' && lightExceptions.has(`${fg}/${bg}`)) return;
    expect(contrast(theme[fg], theme[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps form control borders at 3:1 or better against the surface they sit on', () => {
    expect(contrast(theme.input, theme.card)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme.input, theme.background)).toBeGreaterThanOrEqual(3);
  });
});

it('uses the approved brand and decision colours', () => {
  expect([dark.background, dark.stage, dark.foreground, dark['muted-foreground'], dark.allow, dark.review, dark.block, dark.primary, dark.link])
    .toEqual(['#1e1f21', '#2b2c2e', '#ececea', '#a3a4a6', '#3fa77a', '#e0a43a', '#ef6b7e', '#0670d4', '#5aaeff']);
  expect([light.background, light.stage, light.foreground, light['muted-foreground'], light.allow, light.review, light.block, light.primary])
    .toEqual(['#f3f3f2', '#e4e4e2', '#1a1b1d', '#5f6064', '#1f7550', '#8f5a08', '#c23047', '#0565c0']);
});
