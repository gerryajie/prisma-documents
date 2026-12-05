import { Folder, FolderOpen } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { FolderTreeNode } from './repository';

/** Nested folder list (server component). `current` is highlighted and its ancestors are open by construction. */
export function FolderTree({ nodes, current, label }: { nodes: FolderTreeNode[]; current?: string; label: string }) {
  const children = new Map<string | null, FolderTreeNode[]>();
  for (const n of nodes) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);
  const branch = (parent: string | null, depth: number): React.ReactNode => {
    const list = children.get(parent);
    if (!list?.length) return null;
    return (
      <ul className={cn(depth > 0 && 'ml-3 border-l pl-2')}>
        {list.map((n) => (
          <li key={n.id}>
            <Link href={`/folders/${n.id}`} aria-current={n.id === current ? 'page' : undefined}
              className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-muted', n.id === current && 'bg-primary/10 font-medium text-primary')}>
              {n.id === current ? <FolderOpen className="size-4 shrink-0" aria-hidden="true" /> : <Folder className="size-4 shrink-0 text-muted" aria-hidden="true" />}
              <span className="truncate">{n.name}</span>
            </Link>
            {branch(n.id, depth + 1)}
          </li>
        ))}
      </ul>
    );
  };
  return <nav aria-label={label} data-testid="folder-tree">{branch(null, 0)}</nav>;
}
