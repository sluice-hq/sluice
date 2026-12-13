import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Asset, Job } from '@/api/types';
import { StatusBadge } from '@/components/domain/StatusBadge';
import { LocalTime } from '@/components/ui/local-time';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ROW_LINK_ATTRIBUTE } from '@/hooks/useRowNavigation';
import { formatBytes } from '@/lib/utils';

const ROW_LIMIT = 5;
const rowLink = { [ROW_LINK_ATTRIBUTE]: '' };
const linkClass = 'text-link hover:text-link-hover hover:underline';

function Panel({ title, href, children }: { title: string; href: string; children: ReactNode }) {
  const id = `panel-${title.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <section aria-labelledby={id} className="min-w-0 overflow-hidden rounded-container border border-border bg-card">
      <header className="flex h-12 items-center justify-between border-b border-border px-4">
        <h2 id={id} className="text-base font-semibold">{title}</h2>
        <Link href={href} className="text-sm font-semibold text-link hover:text-link-hover hover:underline">View all</Link>
      </header>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="px-4 py-8 text-sm text-muted-foreground">{children}</p>;
}

export function RecentMedia({ media }: { media: Asset[] }) {
  return (
    <Panel title="Recent media" href="/media">
      {media.length === 0 ? <Empty>No media yet</Empty> : (
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-4">Filename</TableHead>
              <TableHead className="w-24">Size</TableHead>
              <TableHead className="w-44 pr-4">Uploaded</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {media.slice(0, ROW_LIMIT).map((asset) => (
              <TableRow key={asset.id} className="h-11 focus-within:bg-muted">
                <TableCell className="px-4">
                  <Link href={`/media/${asset.id}`} title={asset.filename} className={`block truncate ${linkClass}`} {...rowLink}>{asset.filename}</Link>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatBytes(asset.size)}</TableCell>
                <TableCell className="pr-4 whitespace-nowrap text-muted-foreground"><LocalTime value={asset.createdAt} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

export function RecentRuns({ runs }: { runs: Job[] }) {
  return (
    <Panel title="Recent runs" href="/runs">
      {runs.length === 0 ? <Empty>No runs yet</Empty> : (
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-28 px-4">Run</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-44 pr-4">Started</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.slice(0, ROW_LIMIT).map((run) => (
              <TableRow key={run.id} className="h-11 focus-within:bg-muted">
                <TableCell className="px-4 font-mono text-xs">
                  <Link href={`/runs/${run.id}`} title={run.id} className={linkClass} {...rowLink}>{run.id.slice(0, 8)}</Link>
                </TableCell>
                <TableCell><StatusBadge status={run.status} /></TableCell>
                <TableCell className="pr-4 whitespace-nowrap text-muted-foreground"><LocalTime value={run.createdAt} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
