import { expect, test } from '@playwright/test';

const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';

async function fetchLatestOtpFromMailpit(email: string, afterCount = 0): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(email)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        messages?: Array<{ ID: string; Snippet?: string }>;
      };
      const msgs = data.messages ?? [];
      if (msgs.length > afterCount && msgs[0]) {
        const msgRes = await fetch(`${MAILPIT_URL}/api/v1/message/${msgs[0].ID}`);
        if (msgRes.ok) {
          const full = (await msgRes.json()) as { Text?: string };
          const match = (full.Text ?? '').match(/\b(\d{6})\b/);
          if (match) return match[1]!;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for OTP email to ${email}`);
}

test.describe('Plan 2 E2E: Guest OTP Consultation, Member Consultation & Admin Console Guard', () => {
  test('Guest applies via email OTP, receives publicNo, and looks up single consultation with follow-up', async ({
    page,
  }) => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const guestEmail = `e2eguest_${suffix}@example.com`;

    await page.goto('/guest/apply?category=VAT');
    await expect(page.getByTestId('auth-brand')).toContainText('세무회계 혜윰');

    await page.fill('#field-email', guestEmail);
    await page.getByRole('button', { name: /인증번호 발송/ }).click();

    const applyOtp = await fetchLatestOtpFromMailpit(guestEmail, 0);
    await page.fill('#field-otpCode', applyOtp);
    await page.getByRole('button', { name: /이메일 인증 확인/ }).click();

    await expect(page.locator('#field-subject')).toBeVisible();
    await page.fill('#field-subject', `E2E 비회원 부가세 문의 ${suffix}`);
    await page.fill('#field-body', '비회원 E2E 상담 본문 테스트입니다.');
    await page.check('#field-agreePrivacy');
    await page.getByRole('button', { name: /비회원 비밀 상담 접수/ }).click();

    await expect(page.getByTestId('guest-apply-done')).toBeVisible();
    const publicNo = (await page.getByTestId('guest-public-no').innerText()).trim();
    expect(publicNo).toMatch(/^HY-\d{4}-[A-Z0-9]{8}$/);

    // Navigate to lookup page and verify with second OTP
    await page.goto(`/guest/lookup?publicNo=${encodeURIComponent(publicNo)}`);
    await page.fill('#field-email', guestEmail);
    await page.getByRole('button', { name: /인증번호 발송/ }).click();

    const lookupOtp = await fetchLatestOtpFromMailpit(guestEmail, 1);
    await page.fill('#field-otpCode', lookupOtp);
    await page.getByRole('button', { name: /인증 후 상담 조회/ }).click();

    await expect(page.getByTestId('guest-lookup-detail')).toBeVisible();
    await expect(page.getByTestId('guest-lookup-detail')).toContainText(publicNo);

    // Submit follow-up message
    await page.fill('#field-followUp', '비회원 추가 확인 문의입니다.');
    await page.getByRole('button', { name: /추가 문의 등록/ }).click();
    await expect(page.getByTestId('guest-lookup-detail')).toContainText('비회원 추가 확인 문의입니다.');
  });

  test('Member registers, submits consultation with clean PDF attachment, and views it in My Page', async ({
    page,
  }) => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `e2emem_${suffix}@example.com`;
    const loginId = `em_${suffix.slice(-10)}`;

    await page.goto('/register?returnTo=%2Fconsultations%2Fapply%3Fcategory%3DINCOME_TAX');
    await page.fill('#field-name', '혜윰의뢰인');
    await page.fill('#field-loginId', loginId);
    await page.fill('#field-email', email);
    await page.getByRole('button', { name: /인증번호 발송/ }).click();

    const regOtp = await fetchLatestOtpFromMailpit(email, 0);
    await page.fill('#field-otpCode', regOtp);
    await page.fill('#field-birthDate', '1990-06-15');
    await page.fill('#field-mobile', '010-1234-5678');
    await page.fill('#field-password', 'StrongPass!2026');
    await page.fill('#field-passwordConfirm', 'StrongPass!2026');
    await page.check('#field-agreeTerms');
    await page.check('#field-agreePrivacy');
    await page.check('#field-confirmAge14');
    await page.getByRole('button', { name: /회원가입 완료/ }).click();

    // Redirected to /consultations/apply with category preserved
    await page.waitForURL(/\/consultations\/apply/);
    await expect(page.locator('#field-subject')).toBeVisible();

    // Upload clean PDF
    await page.setInputFiles('#field-files', {
      name: 'e2e-doc.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n'),
    });
    await expect(page.getByText(/e2e-doc\.pdf/)).toBeVisible();

    await page.fill('#field-subject', `E2E 회원 종합소득세 상담 ${suffix}`);
    await page.fill('#field-body', '회원 상담 E2E 본문 및 첨부 테스트입니다.');
    await page.check('#field-agreePrivacy');
    await page.getByRole('button', { name: /온라인 상담 접수/ }).click();

    await page.waitForURL(/\/me\/consultations\/\d+/);
    await expect(page.getByTestId('member-consult-public-no')).toBeVisible();
    await expect(page.getByTestId('member-consultation-messages')).toContainText('e2e-doc.pdf');

    // Verify in /me list
    await page.goto('/me');
    await expect(page.getByText(`E2E 회원 종합소득세 상담 ${suffix}`)).toBeVisible();

    // Admin route redirects non-admin/unauthenticated MFA to /admin/login
    await page.goto('/admin/consultations');
    await page.waitForURL(/\/admin\/login/);
  });
});
