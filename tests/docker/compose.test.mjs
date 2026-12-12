import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const config = JSON.parse(execFileSync('docker', ['compose', 'config', '--format', 'json'], { encoding: 'utf8' }));

test('only web and db run in the existing Compose project', () => {
  assert.deepEqual(Object.keys(config.services).sort(), ['db', 'web']);
  assert.equal(config.name, 'huyum');
  const { web, db } = config.services;
  assert.equal(web.depends_on.db.condition, 'service_healthy');
  assert.equal(db.ports[0].host_ip, '127.0.0.1');
  assert.equal(web.environment.SMTP_HOST, '127.0.0.1');
  assert.equal(web.environment.CLAMAV_HOST, '127.0.0.1');
  assert.equal(web.environment.S3_ENDPOINT, 'http://127.0.0.1:9000');
});

test('reuse the three existing volumes', () => {
  for (const [service, key, target] of [
    ['db', 'heyum_pgdata', '/var/lib/postgresql/data'],
    ['web', 'heyum_storage', '/data'],
    ['web', 'heyum_clamav', '/var/lib/clamav'],
  ]) {
    assert.equal(config.volumes[key].name, 'huyum_' + key);
    assert.ok(config.services[service].volumes?.some(v => v.source === key && v.target === target));
  }
});
