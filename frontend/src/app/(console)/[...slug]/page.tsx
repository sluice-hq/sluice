import { notFound } from 'next/navigation';

// Any console-side URL that matches no page ends here, so the 404 renders inside the console shell.
export default function UnknownConsolePage() {
  notFound();
}
