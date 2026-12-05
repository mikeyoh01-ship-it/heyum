import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { hmacSha256 } from '@/server/security/crypto';

const TOTP_ISSUER = 'HEYUM TAX & ACCOUNTING';

export interface TotpSetupBundle {
  secret: string;
  otpauthUrl: string;
  recoveryCodes: string[];
}

export function generateTotpSetup(email: string): TotpSetupBundle {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  const recoveryCodes: string[] = [];
  for (let i = 0; i < 8; i++) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    recoveryCodes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }

  return {
    secret: secret.base32,
    otpauthUrl: totp.toString(),
    recoveryCodes,
  };
}

export function generateCurrentTotpCode(secretBase32: string): string {
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  return totp.generate();
}

export function verifyTotpCode(secretBase32: string, code: string): boolean {
  const cleaned = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) {
    return false;
  }
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
  const delta = totp.validate({ token: cleaned, window: 1 });
  return delta !== null;
}

export function hashRecoveryCode(code: string): string {
  return hmacSha256('STAFF_RECOVERY', code.trim().toUpperCase());
}
