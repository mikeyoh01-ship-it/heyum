import { z } from 'zod';

const boolFlag = (defaultValue: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === '') return defaultValue;
      return v === 'true' || v === '1';
    });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ORIGIN: z.string().url().default('http://localhost:8080'),
  COOKIE_SECURE: boolFlag(false),
  ALLOW_PEXELS_IMAGES: boolFlag(true),
  ALLOW_SELF_APPROVAL: boolFlag(false),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  APP_ENC_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'APP_ENC_KEY must be a 64-character hex string (32 bytes)'),
  APP_HMAC_SECRET: z
    .string()
    .min(32, 'APP_HMAC_SECRET must be at least 32 characters'),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: boolFlag(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  MAIL_FROM: z.string().email().default('no-reply@heyum.local'),
  S3_ENDPOINT: z.string().default('http://127.0.0.1:9000'),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('heyum-private'),
  S3_ACCESS_KEY_ID: z.string().default('heyum_minio'),
  S3_SECRET_ACCESS_KEY: z.string().default('heyum_minio_secret_change_me'),
  S3_FORCE_PATH_STYLE: boolFlag(true),
  CLAMAV_HOST: z.string().default('127.0.0.1'),
  CLAMAV_PORT: z.coerce.number().int().positive().default(3310),
  GUEST_AUTO_CLOSE_DAYS: z.coerce.number().int().positive().default(30),
  GUEST_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
});

export type AppEnv = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EnvValidationError';
  }
}

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new EnvValidationError(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (process.env.NODE_ENV === 'test') {
    return parseEnv(process.env);
  }
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
