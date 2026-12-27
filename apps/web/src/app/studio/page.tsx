import type { Metadata } from 'next';
import { Directory } from '@/components/directory/Directory';

export const metadata: Metadata = { title: 'Edit a campus map' };

export default function StudioIndexPage() {
  return <Directory mode="studio" />;
}
