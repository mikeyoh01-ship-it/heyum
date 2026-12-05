import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';

describe('foundation config and health', () => {
  it('next.config.ts enables standalone output and reactStrictMode', () => {
    expect(nextConfig.output).toBe('standalone');
    expect(nextConfig.reactStrictMode).toBe(true);
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it('no favicon.ico or app/icon.* exists in project', () => {
    const root = process.cwd();
    const forbidden = [
      path.join(root, 'public', 'favicon.ico'),
      path.join(root, 'src', 'app', 'favicon.ico'),
      path.join(root, 'src', 'app', 'icon.ico'),
      path.join(root, 'src', 'app', 'icon.png'),
      path.join(root, 'src', 'app', 'icon.svg'),
    ];
    for (const filePath of forbidden) {
      expect(fs.existsSync(filePath), `forbidden icon file exists: ${filePath}`).toBe(false);
    }
  });

  it('GET /api/v1/health returns 200 ok JSON without exposing secrets', async () => {
    const mod = await import('@/app/api/v1/health/route');
    const res = await mod.GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(typeof body.timestamp).toBe('string');
    expect(body.checks).toBeDefined();
    expect(JSON.stringify(body)).not.toContain('PASSWORD');
    expect(JSON.stringify(body)).not.toContain('SECRET');
  });
});
