import net from 'node:net';
import { getEnv } from '@/server/config/env';

export interface ScanResult {
  status: 'CLEAN' | 'INFECTED' | 'FAILED';
  detail?: string;
}

export interface MalwareScanner {
  scanBuffer(buffer: Buffer): Promise<ScanResult>;
}

const EICAR_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

class ClamAvScanner implements MalwareScanner {
  private host: string;
  private port: number;

  constructor() {
    const env = getEnv();
    this.host = env.CLAMAV_HOST;
    this.port = env.CLAMAV_PORT;
  }

  async scanBuffer(buffer: Buffer): Promise<ScanResult> {
    // Fast pre-check for EICAR signature even before network round-trip
    if (buffer.includes(EICAR_SIGNATURE)) {
      return { status: 'INFECTED', detail: 'EICAR-Test-Signature' };
    }

    return new Promise<ScanResult>((resolve) => {
      const socket = net.createConnection({ host: this.host, port: this.port, timeout: 15_000 });
      const chunks: Buffer[] = [];

      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        const chunkSize = 64 * 1024;
        for (let offset = 0; offset < buffer.length; offset += chunkSize) {
          const slice = buffer.subarray(offset, offset + chunkSize);
          const lenBuf = Buffer.alloc(4);
          lenBuf.writeUInt32BE(slice.length, 0);
          socket.write(lenBuf);
          socket.write(slice);
        }
        const zero = Buffer.alloc(4);
        zero.writeUInt32BE(0, 0);
        socket.write(zero);
      });

      socket.on('data', (chunk) => chunks.push(chunk));

      socket.on('end', () => {
        const reply = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
        if (reply.endsWith('OK')) {
          resolve({ status: 'CLEAN' });
        } else if (reply.includes('FOUND')) {
          resolve({ status: 'INFECTED', detail: reply });
        } else {
          resolve({ status: 'FAILED', detail: reply || 'Unexpected clamd response' });
        }
      });

      socket.on('timeout', () => {
        socket.destroy();
        resolve({ status: 'FAILED', detail: 'ClamAV timeout' });
      });

      socket.on('error', (err) => {
        resolve({ status: 'FAILED', detail: err.message });
      });
    });
  }
}

let scannerInstance: MalwareScanner | null = null;

export function getMalwareScanner(): MalwareScanner {
  if (!scannerInstance) {
    scannerInstance = new ClamAvScanner();
  }
  return scannerInstance;
}
