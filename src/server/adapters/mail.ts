import nodemailer, { type Transporter } from 'nodemailer';
import { getEnv } from '@/server/config/env';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface MailProvider {
  sendMail(message: MailMessage): Promise<{ messageId: string }>;
}

class SmtpMailProvider implements MailProvider {
  private transporter: Transporter;
  private from: string;

  constructor() {
    const env = getEnv();
    this.from = env.MAIL_FROM;
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth:
        env.SMTP_USER && env.SMTP_PASS
          ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
          : undefined,
    });
  }

  async sendMail(message: MailMessage): Promise<{ messageId: string }> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { messageId: info.messageId };
  }
}

let mailProviderInstance: MailProvider | null = null;

export function getMailProvider(): MailProvider {
  if (!mailProviderInstance) {
    mailProviderInstance = new SmtpMailProvider();
  }
  return mailProviderInstance;
}

export function setMailProviderForTest(provider: MailProvider | null): void {
  mailProviderInstance = provider;
}
