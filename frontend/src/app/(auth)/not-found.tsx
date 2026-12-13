import Link from 'next/link';
import { PublicNotice, noticeActionClass } from '@/components/layout/PublicNotice';

export default function AuthNotFound() {
  return <PublicNotice title="Page not found" action={<Link href="/login" className={noticeActionClass}>Back to sign in</Link>} />;
}
