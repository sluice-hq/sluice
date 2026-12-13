import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from 'next/font/google';
import { themeInitScript } from '@/lib/theme';
import './globals.css';

// Variable fonts, Latin subset, served from our own origin by next/font. No size-adjusted fallback: Next has no override metrics for these two families yet.
const atkinson = Atkinson_Hyperlegible_Next({ subsets: ['latin'], display: 'swap', variable: '--font-atkinson', adjustFontFallback: false });
// IDs, hashes, keys and code only. Not preloaded, so pages that show none do not fetch it.
const atkinsonMono = Atkinson_Hyperlegible_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-atkinson-mono', preload: false, adjustFontFallback: false });

export const metadata: Metadata = {
  title: { default: 'Sluice | Media infrastructure for developers', template: '%s | Sluice' },
  description: 'Versioned, observable, policy-checked media pipelines for developer applications.',
};

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3f3f2' },
    { media: '(prefers-color-scheme: dark)', color: '#1e1f21' },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // suppressHydrationWarning: the inline script adds the `dark` class before React hydrates.
    <html lang="en" className={`${atkinson.variable} ${atkinsonMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
