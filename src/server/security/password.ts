import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';

export interface PasswordValidationResult {
  ok: boolean;
  reasons: string[];
}

const ASCII_SPECIAL = /[!-/:-@[-`{-~]/;

export function validatePasswordPolicy(password: string): PasswordValidationResult {
  const reasons: string[] = [];

  if (password.length < 12 || password.length > 128) {
    reasons.push('LENGTH_OUT_OF_RANGE');
  }
  if (!/[A-Z]/.test(password)) {
    reasons.push('MISSING_UPPERCASE');
  }
  if (!/[a-z]/.test(password)) {
    reasons.push('MISSING_LOWERCASE');
  }
  if (!/[0-9]/.test(password)) {
    reasons.push('MISSING_DIGIT');
  }
  if (!ASCII_SPECIAL.test(password)) {
    reasons.push('MISSING_SPECIAL');
  }

  return { ok: reasons.length === 0, reasons };
}

export async function hashPassword(password: string): Promise<string> {
  return argon2Hash(password, {
    algorithm: 2, // Argon2id
    memoryCost: 19456, // 19 MiB
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2Verify(hash, password);
  } catch {
    return false;
  }
}
