import { FolderTree as FolderTreeIcon } from 'lucide-react';
import { Card, CardContent, EmptyState, PageHeader } from '@/components/ui/display';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { NewFolderButton } from '@/modules/folders/components';
import { foldersRepo } from '@/modules/folders/repository';
import { FolderTree } from '@/modules/folders/tree';
import { isAdmin } from '@/modules/shared/policy';

export const generateMetadata = pageTitle('Folder');

/** DMS-FR-005: the folders the caller may see. Root folders are created by owner/admin. */
export default async function FoldersPage() {
  const ctx = await requireTenantContext();
  const t = await getT();
  const [nodes, options] = await Promise.all([foldersRepo().tree(ctx), isAdmin(ctx) ? foldersRepo().principalOptions(ctx) : null]);
  const newButton = options ? <NewFolderButton parentId={null} departments={options.departments} label={t('Folder baru')} /> : undefined;
  return (
    <>
      <PageHeader title={t('Folder')} description={t('Folder yang dapat Anda akses. Akses folder induk berlaku juga untuk subfoldernya.')} actions={newButton} />
      <Card>
        {nodes.length === 0
          ? <EmptyState icon={FolderTreeIcon} title={t('Belum ada folder')} action={newButton}
              description={options ? t('Buat folder utama per departemen atau jenis dokumen, lalu atur siapa yang boleh mengaksesnya.') : t('Belum ada folder yang dibagikan kepada Anda atau departemen Anda.')} />
          : <CardContent className="p-3"><FolderTree nodes={nodes} label={t('Daftar folder')} /></CardContent>}
      </Card>
    </>
  );
}
