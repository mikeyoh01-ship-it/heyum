import { NextResponse } from 'next/server';
import { getPool } from '@/server/db/client';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const checks: { db: 'ok' | 'skipped' | 'error' } = { db: 'skipped' };

  if (process.env.DATABASE_URL && process.env.HEALTH_CHECK_DB === 'true') {
    try {
      await getPool().query('SELECT 1');
      checks.db = 'ok';
    } catch {
      checks.db = 'error';
      return NextResponse.json(
        { status: 'degraded', timestamp: new Date().toISOString(), checks },
        { status: 503 },
      );
    }
  }

  return NextResponse.json(
    {
      status: 'ok',
      timestamp: new Date().toISOString(),
      checks,
    },
    { status: 200 },
  );
}
