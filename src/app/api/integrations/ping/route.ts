import { NextResponse } from 'next/server';
import { tokensRepo } from '@/modules/integrations/repository';

/** PRS-ARC-002: lets another HebatAI app (HR, CRM, Procurement) verify a token when the owner links the organisations. */
export async function GET(request: Request) {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
  const token = bearer ? await tokensRepo().resolve(bearer) : null;
  if (!token) return NextResponse.json({ error: 'unauthorized', message: 'Invalid or revoked integration token.' }, { status: 401 });
  return NextResponse.json({ organization: token.tenantName }, { headers: { 'cache-control': 'no-store' } });
}
