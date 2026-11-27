/**
 * Checks the email settings: connects to the SMTP server and sends one test
 * email. Usage (from the repo root):
 *
 *   npm run mail:test -w apps/api -- you@example.com
 */
import nodemailer from 'nodemailer'
import { env } from '../config/env'

async function main() {
  const to = process.argv[2]
  if (!to || !to.includes('@')) {
    console.error('Give the address to send the test to: npm run mail:test -w apps/api -- you@example.com')
    process.exit(1)
  }
  if (!env.SMTP_HOST) {
    console.error('SMTP_HOST is empty in apps/api/.env, so emails are only saved locally. Fill in the SMTP_* settings first.')
    process.exit(1)
  }
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  })
  console.log(`Connecting to ${env.SMTP_HOST}:${env.SMTP_PORT} as ${env.SMTP_USER ?? '(no login)'}…`)
  await transporter.verify()
  console.log('Login OK. Sending the test email…')
  const info = await transporter.sendMail({
    from: `"${env.PRODUCT_NAME}" <${env.MAIL_FROM_ADDRESS}>`,
    to,
    subject: `${env.PRODUCT_NAME}: test email`,
    text: `This is a test email from ${env.PRODUCT_NAME}. If you can read it, sending works.`,
  })
  console.log(`Sent (id ${info.messageId}). Check the inbox of ${to}, and the spam folder.`)
}

main().catch((err: unknown) => {
  const e = err as { code?: string; responseCode?: number; response?: string; message?: string }
  console.error(`Failed: ${e.response ?? e.message ?? String(err)}`)
  if (e.code === 'EAUTH' || e.responseCode === 535) {
    console.error('The login was refused: check SMTP_USER and SMTP_PASS (for Brevo, the SMTP key, not your account password).')
  } else if (e.responseCode && e.responseCode >= 500) {
    console.error(`Check that ${env.MAIL_FROM_ADDRESS} (MAIL_FROM_ADDRESS) is a verified sender in your email service.`)
  }
  process.exit(1)
})
