// Every page of the console, in navigation order. The shell's navigation and the command palette both read this list,
// so a page added here shows up in both. Names are today's page names; PR 1.2 renames them.
export interface ConsolePage {
  name: string;
  href: string;
  /** Extra words the palette matches besides the name. */
  keywords: readonly string[];
  /** Listed in the navigation. The palette also offers pages that are not in the navigation. */
  navigation: boolean;
}

export const consolePages: readonly ConsolePage[] = [
  { name: 'Overview', href: '/app', keywords: ['home', 'dashboard', 'platform'], navigation: true },
  { name: 'Assets', href: '/assets', keywords: ['media', 'files', 'images', 'uploads'], navigation: true },
  { name: 'Runs', href: '/jobs', keywords: ['jobs', 'executions', 'history'], navigation: true },
  { name: 'Pipelines', href: '/pipelines', keywords: ['build', 'publish', 'steps', 'policy'], navigation: true },
  { name: 'Processor Market', href: '/processors', keywords: ['processors', 'releases', 'capabilities'], navigation: true },
  { name: 'Governance', href: '/governance', keywords: ['decisions', 'allow', 'review', 'block', 'moderation'], navigation: true },
  { name: 'API Quick Start', href: '/quick-start', keywords: ['developers', 'docs', 'integration', 'curl', 'sdk'], navigation: true },
  { name: 'Settings', href: '/settings', keywords: ['api keys', 'webhooks', 'project', 'account'], navigation: true },
  { name: 'Upload an asset', href: '/assets/upload', keywords: ['add', 'new', 'file', 'test'], navigation: false },
];
