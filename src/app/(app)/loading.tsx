import { Card, Skeleton } from '@/components/ui/display';

/** Loading state for every app page (UI standard §4). */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Memuat">
      <Skeleton className="mb-2 h-7 w-48" />
      <Skeleton className="mb-6 h-4 w-72" />
      <Card className="p-4">
        <Skeleton className="mb-4 h-9 w-full max-w-md" />
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="mb-3 h-10 w-full" />)}
      </Card>
    </div>
  );
}
