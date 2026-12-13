import Link from 'next/link';
import { Suspense } from 'react';
import { Upload } from 'lucide-react';
import { assetListQuery, needsBrowserTimeZone } from '@/api/queries';
import { Prefetch } from '@/components/data/Prefetch';
import { ListSkeleton } from '@/components/domain/SkeletonLoader';
import { Button } from '@/components/ui/button';
import { serverFetch, toSearchParams } from '@/lib/server-api';
import { MediaView } from './MediaView';

export default async function MediaPage({ searchParams }: PageProps<'/media'>) {
  const state = toSearchParams(await searchParams);
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold">Media</h1>
        <Link href="/media/upload">
          <Button className="w-full sm:w-auto">
            <Upload aria-hidden="true" />
            Test a pipeline
          </Button>
        </Link>
      </div>
      <Suspense fallback={<ListSkeleton />}>
        {/* Day filters become instants in the browser's time zone, which the server does not know, so those load in the browser. */}
        <Prefetch queries={needsBrowserTimeZone(state) ? [] : [assetListQuery(state, serverFetch)]}>
          <MediaView />
        </Prefetch>
      </Suspense>
    </div>
  );
}
