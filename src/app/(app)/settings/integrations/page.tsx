import { KeyRound, ShieldAlert } from 'lucide-react';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/display';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { getT, pageTitle } from '@/i18n/server';
import { requireTenantContext } from '@/modules/auth/context';
import { NewTokenButton, RevokeTokenButton } from '@/modules/integrations/components';
import { tokensRepo } from '@/modules/integrations/repository';

export const generateMetadata = pageTitle('Integrasi');

/** PRS-ARC-002 A4/C4: tokens that let other HebatAI apps link documents and send departments (owner only). */
export default async function IntegrationsPage() {
  const ctx = await requireTenantContext();
  const t = await getT();
  if (ctx.role !== 'owner') {
    return <><PageHeader title={t('Integrasi')} /><Card><EmptyState icon={ShieldAlert} title={t('Akses terbatas')} description={t('Hanya Pemilik yang dapat mengelola integrasi.')} /></Card></>;
  }
  const tokens = await tokensRepo().list(ctx);
  const dateTime = new Intl.DateTimeFormat(t.intl, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
  return (
    <>
      <PageHeader title={t('Integrasi')} description={t('Aplikasi HebatAI lain terhubung ke sini dengan token: HebatAI CRM, Procurement, dan HR dapat menautkan dokumen dari sini (pengguna hanya menemukan dokumen yang boleh mereka lihat di HebatAI Documents), dan HebatAI HR mengirim departemen.')} actions={<NewTokenButton />} />
      <Card>
        {tokens.length === 0 ? <EmptyState icon={KeyRound} title={t('Belum ada token integrasi')} description={t('Buat token, lalu tempelkan di aplikasi HebatAI lain.')} action={<NewTokenButton />} /> : (
          <Table>
            <THead><tr><TH>{t('Nama')}</TH><TH className="hidden md:table-cell">{t('Dibuat')}</TH><TH className="hidden sm:table-cell">{t('Terakhir dipakai')}</TH><TH className="text-right">{t('Status')}</TH></tr></THead>
            <TBody>
              {tokens.map((k) => (
                <TR key={k.id} className={k.revokedAt ? 'opacity-60' : undefined}>
                  <TD><p className="font-medium">{k.name}</p><p className="font-mono text-[12px] text-muted">{k.tokenPrefix}…</p></TD>
                  <TD className="hidden text-muted md:table-cell">{dateTime.format(k.createdAt)}<p className="text-[12px]">{k.creatorName}</p></TD>
                  <TD className="hidden text-muted sm:table-cell">{k.lastUsedAt ? dateTime.format(k.lastUsedAt) : t('Belum pernah')}</TD>
                  <TD className="text-right">{k.revokedAt ? <Badge tone="neutral">{t('Dicabut')}</Badge> : <div className="flex items-center justify-end gap-2"><Badge tone="success">{t('Aktif')}</Badge><RevokeTokenButton id={k.id} name={k.name} /></div>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
