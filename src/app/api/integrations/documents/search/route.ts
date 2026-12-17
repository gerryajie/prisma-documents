import { NextResponse } from 'next/server';
import { integrationSearch } from '@/modules/integrations/repository';

/** PRS-ARC-002 C4: another HebatAI app searches documents to link, on behalf of its signed-in user (by email). */
export async function POST(request: Request) {
  const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
  let payload: unknown;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: 'invalid_payload', message: 'Body must be JSON.' }, { status: 400 }); }
  const result = await integrationSearch(bearer, payload);
  return NextResponse.json(result.body, { status: result.status, headers: { 'cache-control': 'no-store' } });
}
