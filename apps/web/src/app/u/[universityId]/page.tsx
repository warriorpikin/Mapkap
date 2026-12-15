import { Suspense } from 'react';
import { MapScreen } from '@/components/map/MapScreen';

export default async function UniversityMapPage({ params }: { params: Promise<{ universityId: string }> }) {
  const { universityId } = await params;
  return (
    <Suspense fallback={null}>
      <MapScreen universityId={universityId} />
    </Suspense>
  );
}
