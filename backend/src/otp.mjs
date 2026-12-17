import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

// Email one-time-code (second factor) for Studio sign-in and owner setup.
// Configure with env vars (see devops/k8s secrets):
//   ADMIN_EMAIL   the only address allowed to own / sign in to the Studio
//   SMTP_HOST     default smtp.gmail.com
//   SMTP_PORT     default 465 (implicit TLS); 587 uses STARTTLS
//   SMTP_USER     SMTP login (for Gmail: the Gmail address)
//   SMTP_PASS     SMTP password (for Gmail: a 16-character App Password)
//   SMTP_FROM     optional From header, default SMTP_USER
//   OTP_REQUIRED  default true; "false" disables the email step (not recommended)

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;

let transporter = null;

export function getAllowedAdminEmail() {
  return String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
}

export function isOtpRequired() {
  return String(process.env.OTP_REQUIRED || 'true').trim().toLowerCase() !== 'false';
}

export function isSmtpConfigured() {
  return Boolean(String(process.env.SMTP_USER || '').trim() && String(process.env.SMTP_PASS || '').trim());
}

export function generateOtpCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashOtpCode(challengeId, code, secret) {
  return crypto.createHmac('sha256', secret).update(`${challengeId}:${code}`).digest('hex');
}

export function maskEmail(email) {
  const [local, domain] = String(email).split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(1, local.length - 2))}@${domain}`;
}

function getTransporter() {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT || 465);
  transporter = nodemailer.createTransport({
    host: String(process.env.SMTP_HOST || 'smtp.gmail.com').trim(),
    port,
    secure: port === 465,
    requireTLS: port === 587,
    auth: {
      user: String(process.env.SMTP_USER || '').trim(),
      pass: String(process.env.SMTP_PASS || '').replace(/\s+/g, ''),
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transporter;
}

export async function sendOtpEmail(to, code, purpose) {
  const from = String(process.env.SMTP_FROM || process.env.SMTP_USER || '').trim();
  const action = purpose === 'sign-up' ? 'finish setting up the Studio owner account' : 'sign in to the Studio';
  await getTransporter().sendMail({
    from,
    to,
    subject: `${code} is your DevForge Studio verification code`,
    text:
      `Your verification code is: ${code}\n\n` +
      `Use it to ${action}. It expires in 10 minutes.\n` +
      `If you did not try to sign in, someone knows your password: change it now.`,
  });
}
