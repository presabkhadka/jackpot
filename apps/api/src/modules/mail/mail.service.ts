import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../../config/env.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Local Mailpit (docker-compose): every email lands in http://localhost:8025. */
const DEV_SMTP_URL = 'smtp://localhost:1025';

/**
 * Sends transactional email over SMTP, so any provider works (Resend, Postmark,
 * SES, SendGrid all speak SMTP): set SMTP_URL and MAIL_FROM. Tests replace this
 * service with a fake that records messages.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport: Transporter;
  private readonly from: string;

  constructor(config: ConfigService<Env, true>) {
    const url = config.get('SMTP_URL', { infer: true }) ?? DEV_SMTP_URL;
    this.transport = nodemailer.createTransport(url);
    this.from = config.get('MAIL_FROM', { infer: true });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...message });
    this.logger.log(`Sent "${message.subject}"`);
  }
}
