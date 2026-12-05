import { ChevronRight, Files, Folder, Lock, ShieldCheck, Upload } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@/components/ui/display';
import { DetailHeader } from '@/components/ui/page-parts';
import { getT } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { AddGrantButton, DeleteFolderButton, EditFolderButton, GrantRowActions, MoveFolderButton, NewFolderButton } from '@/modules/folders/components';
import { foldersRepo } from '@/modules/folders/repository';
import { documentsRepo } from '@/modules/documents/repository';
import { CONFIDENTIALITY_LABEL, STATUS_LABEL, type DocumentStatus } from '@/modules/documents/schema';
import { categoryLabel } from '@/modules/org/defaults';
import { Button } from '@/components/ui/button';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { LEVEL_LABEL, MAX_DEPTH } from '@/modules/folders/schema';
import { FolderTree } from '@/modules/folders/tree';
import { NotFoundError } from '@/modules/shared/policy';
import type { Level } from '@/modules/access/policy';

const LEVEL_TONE: Record<Level, 'neutral' | 'cyan' | 'brand'> = { view: 'neutral', contribute: 'cyan', manage: 'brand' };
const DOC_TONE: Record<DocumentStatus, 'neutral' | 'cyan' | 'success' | 'warning'> = { draft: 'neutral', in_review: 'cyan', effective: 'success', rejected: 'warning' };

async function load(id: string) {
  const ctx = await requireTenantContext();
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try { return { ctx, folder: await foldersRepo().get(ctx, id) }; } catch (err) { if (err instanceof NotFoundError) notFound(); throw err; }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { folder } = await load((await params).id);
  return { title: folder.name };
}

/** DMS-FR-005/012: one folder with its subfolders, documents (D3) and access rules. */
export default async function FolderPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, folder } = await load((await params).id);
  const t = await getT();
  const repo = foldersRepo();
  const manage = folder.level === 'manage';
  const [nodes, grants, options, docs] = await Promise.all([repo.tree(ctx), manage ? repo.grants(ctx, folder.id) : null, manage ? repo.principalOptions(ctx) : null,
    documentsRepo().listInFolder(ctx, folder.id)]);
  const canUpload = folder.level !== 'view';
  const date = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });

  // Department choices: owner/admin pick any department; a manager only their own (DMS-D-010).
  const departments = options ? (folder.canChangeDepartment ? options.departments : options.departments.filter((d) => d.id === folder.myDepartmentId)) : [];
  // Move destinations: managed folders outside this folder's subtree, labelled with their visible path.
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pathOf = (id: string): string[] => { const out: string[] = []; for (let n = byId.get(id); n; n = n.parentId ? byId.get(n.parentId) : undefined) out.unshift(n.name); return out; };
  const inSubtree = (id: string) => { for (let n = byId.get(id); n; n = n.parentId ? byId.get(n.parentId) : undefined) if (n.id === folder.id) return true; return false; };
  const destinations = nodes.filter((n) => n.level === 'manage' && !inSubtree(n.id)).map((n) => ({ id: n.id, label: pathOf(n.id).join(' / ') }))
    .sort((a, b) => a.label.localeCompare(b.label, 'id'));
  const back = folder.crumbs.at(-1);

  return (
    <>
      {folder.crumbs.length > 1 && (
        <nav aria-label={t('Lokasi folder')} className="mb-2 flex flex-wrap items-center gap-1 text-sm text-muted">
          <Link href="/folders" className="hover:text-foreground">{t('Folder')}</Link>
          {folder.crumbs.map((c) => <span key={c.id} className="flex items-center gap-1"><ChevronRight className="size-3.5" aria-hidden="true" /><Link href={`/folders/${c.id}`} className="hover:text-foreground">{c.name}</Link></span>)}
        </nav>
      )}
      <DetailHeader backHref={back ? `/folders/${back.id}` : '/folders'} backLabel={back ? back.name : t('Semua folder')} title={folder.name}
        subtitle={folder.owningDepartment ? t('Departemen pemilik: {name}', { name: folder.owningDepartment }) : t('Tanpa departemen pemilik')}
        badges={<Badge tone={LEVEL_TONE[folder.level]} data-testid="folder-level">{t('Akses Anda: {level}', { level: t(LEVEL_LABEL[folder.level]) })}</Badge>}
        actions={manage ? <>
          {folder.depth < MAX_DEPTH && <NewFolderButton parentId={folder.id} departments={departments} label={t('Subfolder baru')} />}
          <EditFolderButton id={folder.id} initial={{ name: folder.name, departmentId: folder.departmentId }} departments={folder.canChangeDepartment ? departments : null} />
          {(folder.parentId ? destinations.some((d) => d.id !== folder.parentId) || folder.canMoveToRoot : folder.canMoveToRoot && destinations.length > 0) && (
            <MoveFolderButton id={folder.id} name={folder.name} destinations={destinations} canRoot={folder.canMoveToRoot} currentParentId={folder.parentId} />
          )}
          {(folder.parentId || folder.canCreateRoot) && <DeleteFolderButton id={folder.id} name={folder.name} />}
        </> : undefined} />

      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <Card className="hidden self-start lg:block"><CardContent className="p-3"><FolderTree nodes={nodes} current={folder.id} label={t('Daftar folder')} /></CardContent></Card>
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader><CardTitle>{t('Subfolder')}</CardTitle></CardHeader>
            {folder.children.length === 0 ? <EmptyState icon={Folder} title={t('Belum ada subfolder')} /> : (
              <ul className="divide-y border-t" data-testid="subfolders">
                {folder.children.map((c) => (
                  <li key={c.id}><Link href={`/folders/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-muted">
                    <Folder className="size-4 text-muted" aria-hidden="true" /><span className="flex-1 font-medium">{c.name}</span>
                    {c.departmentName && <span className="hidden text-sm text-muted sm:inline">{c.departmentName}</span>}
                    <Badge tone={LEVEL_TONE[c.level]}>{t(LEVEL_LABEL[c.level])}</Badge>
                  </Link></li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4"><CardTitle>{t('Dokumen')}</CardTitle>
              {canUpload && <Button asChild><Link href={`/documents/new?folder=${folder.id}`}><Upload /> {t('Unggah dokumen')}</Link></Button>}</CardHeader>
            {docs.length === 0 ? <EmptyState icon={Files} title={t('Belum ada dokumen di folder ini')} /> : (
              <Table>
                <THead><tr><TH>{t('Dokumen')}</TH><TH className="hidden md:table-cell">{t('Kategori')}</TH><TH>{t('Status')}</TH><TH className="hidden lg:table-cell">{t('Diperbarui')}</TH></tr></THead>
                <TBody>
                  {docs.map((d) => (
                    <TR key={d.id} data-testid="document-row">
                      <TD><Link href={`/documents/${d.id}`} className="font-medium hover:text-primary">{d.title}</Link>
                        <p className="text-xs text-muted">{d.number}{d.confidentiality !== 'internal' ? ` · ${t(CONFIDENTIALITY_LABEL[d.confidentiality])}` : ''}</p></TD>
                      <TD className="hidden text-muted md:table-cell">{categoryLabel(t, d.categoryName)}</TD>
                      <TD><Badge tone={DOC_TONE[d.status]}>{t(STATUS_LABEL[d.status])}</Badge></TD>
                      <TD className="hidden whitespace-nowrap text-muted lg:table-cell">{date.format(d.updatedAt)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
          {grants && options && (
            <Card data-testid="folder-access">
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div><CardTitle>{t('Hak akses')}</CardTitle>
                  <p className="mt-1 text-sm text-muted">{t('Pemilik dan Admin selalu punya akses penuh. Dokumen Rahasia hanya untuk yang ditunjuk langsung.')}</p></div>
                <AddGrantButton folderId={folder.id} departments={options.departments} users={options.users} />
              </CardHeader>
              <ul className="divide-y border-t">
                {folder.owningDepartment && (
                  <li className="flex items-center gap-3 px-5 py-3 text-sm"><ShieldCheck className="size-4 text-muted" aria-hidden="true" />
                    <span className="flex-1"><span className="font-medium">{folder.owningDepartment}</span> <span className="text-muted">{t('(departemen pemilik: anggota Kontribusi, manajer Kelola)')}</span></span></li>
                )}
                {grants.direct.map((g) => (
                  <li key={g.id} className="flex items-center gap-3 px-5 py-3 text-sm" data-testid="grant-row">
                    <ShieldCheck className="size-4 text-muted" aria-hidden="true" />
                    <span className="flex-1"><span className="font-medium">{g.name}</span> <span className="text-muted">{g.kind === 'department' ? t('(departemen)') : t('(pengguna)')}</span></span>
                    <Badge tone={LEVEL_TONE[g.level]}>{t(LEVEL_LABEL[g.level])}</Badge>
                    <GrantRowActions folderId={folder.id} grant={g} />
                  </li>
                ))}
                {grants.inherited.map((g) => (
                  <li key={g.id} className="flex items-center gap-3 px-5 py-3 text-sm text-muted">
                    <Lock className="size-4" aria-hidden="true" />
                    <span className="flex-1"><span className="font-medium text-foreground">{g.name}</span> {t('diwariskan dari {folder}', { folder: g.folderName })}</span>
                    <Badge tone={LEVEL_TONE[g.level]}>{t(LEVEL_LABEL[g.level])}</Badge>
                  </li>
                ))}
                {!folder.owningDepartment && grants.direct.length === 0 && grants.inherited.length === 0 && (
                  <li className="px-5 py-3 text-sm text-muted">{t('Belum ada akses khusus: hanya Pemilik dan Admin yang melihat folder ini.')}</li>
                )}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
