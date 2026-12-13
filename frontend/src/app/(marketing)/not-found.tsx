import Link from 'next/link';
import { PublicNotice, noticeActionClass } from '@/components/layout/PublicNotice';

export default function MarketingNotFound() {
  return <PublicNotice title="Page not found" action={<Link href="/" className={noticeActionClass}>Back to home</Link>} />;
}
