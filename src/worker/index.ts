import { getEnv } from '@/server/config/env';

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
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  console.log('[heyum-worker] stopped');
}

main().catch((err) => {
  console.error('[heyum-worker] fatal error', err);
  process.exit(1);
});
