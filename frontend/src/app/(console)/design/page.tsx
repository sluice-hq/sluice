import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = { title: 'Design system', robots: { index: false, follow: false } };

// Development only. The condition is replaced at build time, so in a production build the dynamic import below is
// removed as dead code and the gallery never reaches the bundle.
export default async function DesignPage() {
  if (process.env.NODE_ENV !== 'production') {
    const { DesignGallery } = await import('./gallery');
    return <DesignGallery />;
  }
  notFound();
}
