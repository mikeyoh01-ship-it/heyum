import { createConnection } from 'node:net';

const local = '127.0.0.1';
async function checkHttp(port, path) {
  const response = await fetch(`http://${local}:${port}${path}`, { signal: AbortSignal.timeout(3500) });
  if (!response.ok) throw new Error(`Service on port ${port} returned ${response.status}`);
}

await Promise.all([
  checkHttp(8080, '/api/v1/health'),
  checkHttp(8025, '/livez'),
  checkHttp(9000, '/health/live'),
  new Promise((resolve, reject) => {
    const socket = createConnection(3310, local, () => socket.write('zPING\0'));
    socket.setTimeout(3500, () => socket.destroy(new Error('ClamAV timeout')));
    socket.on('error', reject);
    socket.once('data', data => {
      socket.destroy();
      if (data.toString().startsWith('PONG')) resolve();
      else reject(new Error('ClamAV ping failed'));
    });
    socket.once('close', () => reject(new Error('ClamAV disconnected')));
  }),
]);
