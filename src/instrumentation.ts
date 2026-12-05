import { getEnv } from '@/server/config/env';

export function register(): void {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  if (process.env.NEXT_RUNTIME === 'nodejs' || !process.env.NEXT_RUNTIME) {
    getEnv();
  }
}
