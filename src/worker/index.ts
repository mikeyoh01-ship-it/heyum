import { getEnv } from '@/server/config/env';
import { processPendingNotifications } from '@/server/notification/outbox-worker';

let stopped = false;

function handleSignal(signal: string) {
  console.log(`[heyum-worker] received ${signal}, shutting down`);
  stopped = true;
}

process.on('SIGTERM', () => handleSignal('SIGTERM'));
process.on('SIGINT', () => handleSignal('SIGINT'));

async function main() {
  getEnv();
  console.log('[heyum-worker] started');
  while (!stopped) {
    try {
      const res = await processPendingNotifications(25);
      if (res.sent > 0 || res.failed > 0) {
        console.log(`[heyum-worker] notifications sent=${res.sent} failed=${res.failed}`);
      }
    } catch (err) {
      console.error('[heyum-worker] outbox poll error', err instanceof Error ? err.message : err);
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  console.log('[heyum-worker] stopped');
}

main().catch((err) => {
  console.error('[heyum-worker] fatal error', err);
  process.exit(1);
});
