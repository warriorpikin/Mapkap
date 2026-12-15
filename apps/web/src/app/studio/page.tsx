import type { Metadata } from 'next';
import { Directory } from '@/components/directory/Directory';

export const metadata: Metadata = { title: 'Map Development Studio' };

export default function StudioIndexPage() {
  return <Directory mode="studio" />;
}
