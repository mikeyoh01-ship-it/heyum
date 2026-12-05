import { z } from 'zod';
import { validatePasswordPolicy } from '@/server/security/password';

export function calculateAgeYears(birthDateIso: string, now = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDateIso)) return null;
  const [yStr, mStr, dStr] = birthDateIso.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  if (dt.getTime() > now.getTime()) return -1;
  let age = now.getUTCFullYear() - y;
  const monthDiff = now.getUTCMonth() - (m - 1);
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < d)) {
    age--;
  }
  return age;
}

export function normalizeMobile(input: string): string | null {
  const trimmed = input.trim();
  if (!/^\+?[0-9 ()-]{8,20}$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return trimmed;
}

export const challengeRequestSchema = z.object({
  purpose: z.enum(['REGISTER', 'EMAIL_CHANGE', 'REAUTH']),
  email: z.string().trim().email().max(254),
});

export const registerSchema = z
  .object({
    name: z.string().trim().min(1).max(50),
    loginId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_]{4,30}$/, '4~30자 영문·숫자·밑줄만 허용'),
    email: z.string().trim().email().max(254),
    birthDate: z.string().trim(),
    mobile: z.string().trim(),
    password: z.string(),
    passwordConfirm: z.string(),
    otpCode: z.string().trim().regex(/^\d{6}$/),
    agreeTerms: z.literal(true),
    agreePrivacy: z.literal(true),
    confirmAge14: z.literal(true),
    locale: z.enum(['ko', 'en']).optional().default('ko'),
  })
  .superRefine((data, ctx) => {
    const age = calculateAgeYears(data.birthDate);
    if (age === null || age < 14) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['birthDate'],
        message: '만 14세 이상만 가입할 수 있습니다.',
      });
    }
    if (!normalizeMobile(data.mobile)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mobile'],
        message: '올바른 휴대전화 번호 형식이 아닙니다.',
      });
    }
    const pwCheck = validatePasswordPolicy(data.password);
    if (!pwCheck.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['password'],
        message: '비밀번호는 12~128자이며 영문 대/소문자·숫자·특수문자를 각각 1개 이상 포함해야 합니다.',
      });
    }
    if (data.password !== data.passwordConfirm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['passwordConfirm'],
        message: '비밀번호 확인이 일치하지 않습니다.',
      });
    }
  });

export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export const verifyLoginOtpSchema = z.object({
  purpose: z.literal('LOGIN'),
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email().max(254),
});

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().trim().min(32).max(128),
    newPassword: z.string(),
    newPasswordConfirm: z.string(),
  })
  .superRefine((data, ctx) => {
    if (!validatePasswordPolicy(data.newPassword).ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newPassword'],
        message: '비밀번호 정책을 충족하지 않습니다.',
      });
    }
    if (data.newPassword !== data.newPasswordConfirm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newPasswordConfirm'],
        message: '비밀번호 확인이 일치하지 않습니다.',
      });
    }
  });

export const mfaVerifySchema = z.object({
  code: z.string().trim().min(6).max(20),
});
