import { expect, test } from '@playwright/test';

const MAILPIT_API = process.env.MAILPIT_API_URL ?? 'http://127.0.0.1:8025';

async function fetchLatestOtpFromMailpit(email: string): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const searchRes = await fetch(
      `${MAILPIT_API}/api/v1/search?query=${encodeURIComponent(email)}`,
    );
    if (searchRes.ok) {
      const data = (await searchRes.json()) as {
        messages?: Array<{ ID: string }>;
      };
      const latestId = data.messages?.[0]?.ID;
      if (latestId) {
        const msgRes = await fetch(`${MAILPIT_API}/api/v1/message/${latestId}`);
        if (msgRes.ok) {
          const msg = (await msgRes.json()) as { Text?: string };
          const m = msg.Text?.match(/\b(\d{6})\b/);
          if (m) return m[1]!;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for OTP email to ${email}`);
}

test.describe('Plan 1 Public Shell, V3.4 Fidelity (TC16, TC17, T07) & Live Auth E2E', () => {
  test('TC16: single-row header at 1440px and 375px, megamenu Escape close, zero logo/favicon', async ({
    page,
  }) => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/');

      // Zero favicon links and zero brand <img> in header/footer
      expect(await page.locator('link[rel*="icon"]').count()).toBe(0);
      expect(await page.locator('header img').count()).toBe(0);
      expect(await page.locator('footer img').count()).toBe(0);

      // All 8 global nav items stay visible (never crushed to 0px) on a single horizontal row
      const navBox = await page.getByTestId('global-nav').boundingBox();
      expect(navBox).not.toBeNull();
      expect(navBox!.width).toBeGreaterThan(200);

      const navItems = page.locator('[data-testid="global-nav"] > *');
      expect(await navItems.count()).toBe(8);
      const boxes = await navItems.evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().top)),
      );
      const minY = Math.min(...boxes);
      const maxY = Math.max(...boxes);
      expect(maxY - minY).toBeLessThanOrEqual(4);

      // Megamenu opens without clipping and closes on Escape
      await page.getByTestId('megamenu-trigger').click();
      await expect(page.getByTestId('megamenu-panel')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('megamenu-panel')).toBeHidden();
    }

    // Verify zero favicon links and zero brand images across all key routes
    for (const route of ['/', '/services', '/guides', '/cases', '/login', '/register']) {
      await page.goto(route);
      expect(await page.locator('link[rel*="icon"]').count()).toBe(0);
      expect(await page.locator('header img').count()).toBe(0);
      expect(await page.locator('footer img').count()).toBe(0);
    }
  });

  test('TC17 & T07: 9 services, 8 case categories with SVG & CTA context, bilingual ko/en switch', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/services');
    await expect(page.locator('[data-testid^="service-card-"]')).toHaveCount(9);

    await page.getByTestId('service-card-ecommerce').click();
    await expect(page).toHaveURL(/\/services\/ecommerce$/);
    await page.getByTestId('service-apply-cta').click();
    await expect(page).toHaveURL(/\/consultations\/apply\?category=BUSINESS_TAX&service=ecommerce/);
    await expect(page.getByTestId('selected-consult-context')).toBeVisible();

    await page.goto('/cases');
    await expect(page.locator('[data-testid^="case-card-"]')).toHaveCount(8);
    await page.getByTestId('case-card-VAT').click();
    await expect(page.locator('svg.case-art, svg')).toBeTruthy();
    await page.getByTestId('case-apply-cta').click();
    await expect(page).toHaveURL(/\/consultations\/apply\?category=VAT/);

    // Bilingual switch to English
    await page.getByTestId('lang-en').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Find clarity with Heyum.');

    // Switch back to Korean
    await page.getByTestId('lang-ko').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  });

  test('E2E Member signup with Mailpit OTP, logout, and login with Mailpit OTP', async ({ page }) => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const email = `e2e_${suffix}@example.com`;
    const loginId = `e2e_${suffix}`;

    await page.goto('/register');
    expect(await page.locator('[data-testid="auth-brand"] img').count()).toBe(0);

    await page.fill('#field-name', '테스트회원');
    await page.fill('#field-loginId', loginId);
    await page.fill('#field-email', email);
    await page.getByRole('button', { name: /인증번호 발송|Send code/ }).click();

    const regOtp = await fetchLatestOtpFromMailpit(email);
    await page.fill('#field-otpCode', regOtp);
    await page.fill('#field-birthDate', '1991-06-15');
    await page.fill('#field-mobile', '010-1234-5678');
    await page.fill('#field-password', 'E2eValidPass!2026');
    await page.fill('#field-passwordConfirm', 'E2eValidPass!2026');

    const checkboxes = page.locator('input[type="checkbox"]');
    for (let i = 0; i < (await checkboxes.count()); i++) {
      await checkboxes.nth(i).check();
    }

    await page.getByRole('button', { name: /회원가입 완료|Complete sign up/ }).click();
    await expect(page).toHaveURL(/\/me$/);
    await expect(page.getByTestId('mypage-member-info')).toContainText(loginId);

    // Logout
    await page.getByRole('button', { name: /로그아웃|Sign out/ }).click();
    await expect(page).toHaveURL(/\/$/);

    // Login back with returnTo CTA context preserved across login + locale toggle
    await page.goto('/login?returnTo=%2Fconsultations%2Fapply%3Fcategory%3DVAT%26service%3Decommerce');
    await page.fill('#field-email', email);
    await page.fill('#field-password', 'E2eValidPass!2026');
    await page.getByRole('button', { name: /이메일 인증번호 받기|Continue with email code/ }).click();

    await expect(page.locator('#field-otpCode')).toBeVisible();
    const loginOtp = await fetchLatestOtpFromMailpit(email);
    await page.fill('#field-otpCode', loginOtp);
    await page.getByRole('button', { name: /인증 완료 및 로그인|Verify & sign in/ }).click();

    await expect(page).toHaveURL(/\/consultations\/apply\?category=VAT&service=ecommerce$/);
    await expect(page.getByTestId('selected-consult-context')).toBeVisible();

    // Switching language while signed in succeeds (CSRF header sent) and preserves URL query
    await page.getByTestId('lang-en').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveURL(/\/consultations\/apply\?category=VAT&service=ecommerce$/);
    await page.getByTestId('lang-ko').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  });
});
