import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudioScreen } from '@/components/studio/StudioScreen';

export const metadata: Metadata = { title: 'Map Development Studio' };

export default async function StudioPage({ params }: { params: Promise<{ universityId: string }> }) {
  const { universityId } = await params;
  return (
    <Suspense fallback={null}>
      <StudioScreen universityId={universityId} />
    </Suspense>
  );
}
