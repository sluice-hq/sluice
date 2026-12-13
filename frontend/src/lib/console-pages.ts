// Every page of the console, in navigation order. The shell's navigation and the command palette both read this list,
// so a page added here shows up in both. The old names stay as palette keywords, so a returning user still finds them.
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
  { name: 'Decisions', href: '/decisions', keywords: ['governance', 'allow', 'review', 'block', 'moderation'], navigation: true },
  { name: 'Media', href: '/media', keywords: ['assets', 'files', 'images', 'uploads'], navigation: true },
  { name: 'Runs', href: '/runs', keywords: ['jobs', 'executions', 'history'], navigation: true },
  { name: 'Policies', href: '/policies', keywords: ['pipelines', 'build', 'publish', 'steps'], navigation: true },
  { name: 'Processors', href: '/processors', keywords: ['market', 'releases', 'capabilities'], navigation: true },
  { name: 'Developers', href: '/developers', keywords: ['quick start', 'docs', 'integration', 'curl', 'sdk'], navigation: true },
  { name: 'Settings', href: '/settings', keywords: ['api keys', 'webhooks', 'project', 'account'], navigation: true },
  { name: 'Upload media', href: '/media/upload', keywords: ['add', 'new', 'file', 'test', 'asset'], navigation: false },
];
