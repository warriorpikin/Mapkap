import type { Metadata } from 'next';
import { Connect } from '@/components/directory/Connect';

export const metadata: Metadata = { title: 'Connect', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function ConnectPage() {
  return <Connect />;
}
