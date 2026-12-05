import { describe, expect, it } from 'vitest';

process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://heyum:heyum_dev_password_change_me@127.0.0.1:5433/heyum';
process.env.APP_ENC_KEY =
  process.env.APP_ENC_KEY ??
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.APP_HMAC_SECRET =
  process.env.APP_HMAC_SECRET ??
  'heyum-dev-hmac-secret-at-least-32-chars-long-replace-in-prod';
process.env.SMTP_HOST = process.env.SMTP_HOST ?? '127.0.0.1';
process.env.SMTP_PORT = process.env.SMTP_PORT ?? '1025';
process.env.S3_ENDPOINT = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000';
process.env.S3_BUCKET = process.env.S3_BUCKET ?? 'heyum-private';
process.env.S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID ?? 'heyum_minio';
process.env.S3_SECRET_ACCESS_KEY =
  process.env.S3_SECRET_ACCESS_KEY ?? 'heyum_minio_secret_change_me';

describe('Task 3: Docker Mailpit SMTP and RustFS S3 storage adapters', () => {
  it('sends email via SMTP to Mailpit and confirms receipt via Mailpit API', async () => {
    const { getMailProvider } = await import('@/server/adapters/mail');
    const tag = `heyum-test-${Date.now()}`;
    await getMailProvider().sendMail({
      to: `${tag}@example.com`,
      subject: `Test ${tag}`,
      text: `Verification probe ${tag}`,
    });

    const mailpitUrl = process.env.MAILPIT_API_URL ?? 'http://127.0.0.1:8025';
    const res = await fetch(`${mailpitUrl}/api/v1/search?query=${encodeURIComponent(tag)}`);
    expect(res.ok).toBe(true);
    const data = (await res.json()) as { messages?: Array<{ Subject?: string }> };
    expect(data.messages && data.messages.length).toBeGreaterThanOrEqual(1);
    expect(data.messages?.[0]?.Subject).toContain(tag);
  });

  it('stores, reads, and deletes private binary object via S3FileStorage (RustFS)', async () => {
    const { getFileStorage } = await import('@/server/adapters/storage');
    const storage = getFileStorage();
    const key = `test/private-${Date.now()}.txt`;
    const payload = Buffer.from('heyum-private-attachment-check', 'utf8');

    await storage.putObject({ key, body: payload, contentType: 'text/plain' });
    const fetched = await storage.getObject(key);
    expect(fetched.toString('utf8')).toBe('heyum-private-attachment-check');
    await storage.deleteObject(key);
  });
});
