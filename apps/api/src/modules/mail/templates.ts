import type { MailMessage } from './mail.service.js';

const BRAND = 'Fruit Machine';

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A minimal, client-safe HTML email: one message, one button, the link as text too. */
function layout(title: string, paragraphs: string[], button?: { label: string; url: string }, footer?: string): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${escape(p)}</p>`).join('');
  const cta = button
    ? `<p style="margin:24px 0"><a href="${escape(button.url)}" style="background:#ffd23f;color:#3a1d00;padding:12px 22px;border-radius:999px;font-weight:bold;text-decoration:none;display:inline-block">${escape(button.label)}</a></p>
       <p style="margin:0 0 16px;font-size:13px;color:#666">Or paste this link into your browser:<br><span style="word-break:break-all">${escape(button.url)}</span></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f4efe6;font-family:Arial,Helvetica,sans-serif;color:#222">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:12px;padding:28px" cellpadding="0" cellspacing="0"><tr><td>
<h1 style="margin:0 0 20px;font-size:20px">${escape(title)}</h1>${body}${cta}
<p style="margin:24px 0 0;font-size:12px;color:#888">${escape(footer ?? `${BRAND}: credits are for play only, with no cash value.`)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function verifyEmailMessage(to: string, username: string, url: string): MailMessage {
  const lines = [`Hi ${username},`, `Confirm your email address to finish creating your ${BRAND} account. The link works once and expires in 24 hours.`];
  return {
    to,
    subject: `Confirm your email for ${BRAND}`,
    text: `${lines.join('\n\n')}\n\n${url}\n\nIf you didn't sign up, ignore this email.`,
    html: layout('Confirm your email', lines, { label: 'Confirm email', url }, "If you didn't sign up, ignore this email."),
  };
}

export function resetPasswordMessage(to: string, username: string, url: string): MailMessage {
  const lines = [
    `Hi ${username},`,
    'Someone (hopefully you) asked to reset your password. The link works once and expires in 1 hour.',
    'Setting a new password signs you out on every other device.',
  ];
  return {
    to,
    subject: `Reset your ${BRAND} password`,
    text: `${lines.join('\n\n')}\n\n${url}\n\nIf you didn't ask for this, ignore this email: your password stays the same.`,
    html: layout('Reset your password', lines, { label: 'Choose a new password', url }, "If you didn't ask for this, ignore this email: your password stays the same."),
  };
}

/** A reset was requested for an account that signs in with Google and has no password. */
export function googleAccountMessage(to: string, username: string, loginUrl: string): MailMessage {
  const lines = [
    `Hi ${username},`,
    `Someone asked to reset the password for this email, but your ${BRAND} account signs in with Google and has no password.`,
    'Use "Continue with Google" on the sign-in page.',
  ];
  return {
    to,
    subject: `Signing in to ${BRAND}`,
    text: `${lines.join('\n\n')}\n\n${loginUrl}`,
    html: layout('You sign in with Google', lines, { label: 'Go to sign in', url: loginUrl }),
  };
}
