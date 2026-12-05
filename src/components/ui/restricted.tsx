import { ShieldAlert } from 'lucide-react';
import { Card, EmptyState, PageHeader } from '@/components/ui/display';

/** Page body for roles without access (the server check is in the repository; this only explains it). */
export function Restricted({ title, heading, description }: { title: string; heading: string; description: string }) {
  return (
    <>
      <PageHeader title={title} />
      <Card><EmptyState icon={ShieldAlert} title={heading} description={description} /></Card>
    </>
  );
}
