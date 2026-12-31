/**
 * Help for setting up a company's own mailbox, per email provider.
 *
 * Providers move their settings pages now and then, so this list is the one
 * place to update: keep the steps short and link to the provider's own pages,
 * which they keep current. When you change it, also update the provider table
 * in docs/tender-flow/tender-flow.html (section 13) and rebuild the PDF.
 *
 * Last checked: 31 December 2026. Check again about every six months.
 */
export const PROVIDERS_LAST_CHECKED = '2026-12-31'

export type ProviderId = 'gmail' | 'microsoft' | 'zoho' | 'godaddy' | 'company'

export interface ProviderLink {
  label: string
  href: string
}

export interface MailProvider {
  id: ProviderId
  /** The name on the "Fill in for" button. */
  name: string
  /** Server and port to fill in; none for a company's own server. */
  host?: string
  port?: number
  /** Numbered steps, shown once this provider is chosen. */
  steps: string[]
  links: ProviderLink[]
  /** A warning shown above the steps. */
  caution?: string
  /** Under the password box. */
  passwordHint: string
  /** Shown when the mail server refuses the login. */
  loginRefused: string
}

export const PROVIDERS: MailProvider[] = [
  {
    id: 'gmail',
    name: 'Gmail / Google Workspace',
    host: 'smtp.gmail.com',
    port: 587,
    steps: [
      'Open Google security and turn on 2-Step Verification, if it is not on already.',
      'Open App passwords, type the name "Tender Manager" and press Create.',
      'Copy the 16 letters Google shows and paste them into Password below (spaces do not matter). Do not use your normal Gmail password.',
      'Login and Send from are your Gmail address. Press Check and Save, then Send test email.',
    ],
    links: [
      { label: 'Open Google security', href: 'https://myaccount.google.com/security' },
      { label: 'Open App passwords', href: 'https://myaccount.google.com/apppasswords' },
      { label: 'Google help', href: 'https://support.google.com/accounts/answer/185833' },
    ],
    caution:
      'Google Workspace: if App passwords is missing, your Google admin has to allow 2-Step Verification first. Personal Gmail sends about 500 emails a day at most.',
    passwordHint: 'The 16-letter app password from Google, not your normal Gmail password.',
    loginRefused:
      'Google refused the password. Gmail needs an app password, not your normal password. Create one under App passwords and paste the 16 letters.',
  },
  {
    id: 'microsoft',
    name: 'Microsoft 365 / Outlook',
    host: 'smtp.office365.com',
    port: 587,
    caution:
      'Microsoft is switching off password sign-in for sending from early 2027, so this may stop working. We recommend the Shared sender with your address under Replies go to.',
    steps: [
      'Ask your Microsoft 365 admin to turn on Authenticated SMTP for this mailbox (Microsoft 365 admin center → Users → the user → Mail → Manage email apps).',
      'If your account signs in with a code or the Authenticator app, create an app password in your Microsoft account security settings and use it below.',
      'Login and Send from are the mailbox address. Press Check and Save, then Send test email.',
    ],
    links: [
      { label: 'Open Microsoft 365 admin center', href: 'https://admin.microsoft.com' },
      {
        label: 'Microsoft help',
        href: 'https://learn.microsoft.com/exchange/clients-and-mobile-in-exchange-online/authenticated-client-smtp-submission',
      },
    ],
    passwordHint: 'The mailbox password, or an app password if sign-in needs a code.',
    loginRefused:
      'Microsoft refused the login. Usually Authenticated SMTP is off for this mailbox: ask your Microsoft 365 admin to turn it on, or use the Shared sender instead.',
  },
  {
    id: 'zoho',
    name: 'Zoho Mail',
    host: 'smtp.zoho.in',
    port: 587,
    steps: [
      'Accounts made in India use smtp.zoho.in (filled in). Other countries: change the server to smtp.zoho.com.',
      'If two-factor sign-in is on, open Zoho Accounts → Security → App Passwords, create one named "Tender Manager" and paste it below. Otherwise use your normal password.',
      'Send from must be the same address as the login. Press Check and Save, then Send test email.',
    ],
    links: [
      { label: 'Open Zoho Accounts (India)', href: 'https://accounts.zoho.in/home' },
      { label: 'Open Zoho Accounts (other)', href: 'https://accounts.zoho.com/home' },
      { label: 'Zoho help', href: 'https://www.zoho.com/mail/help/zoho-smtp.html' },
    ],
    passwordHint: 'An app password if two-factor sign-in is on, otherwise your normal password.',
    loginRefused:
      'Zoho refused the login. If two-factor sign-in is on, Zoho needs an app password (Zoho Accounts → Security → App Passwords). Also check the server: smtp.zoho.in for India, smtp.zoho.com elsewhere.',
  },
  {
    id: 'godaddy',
    name: 'GoDaddy',
    host: 'smtpout.secureserver.net',
    port: 465,
    steps: [
      'Use your normal GoDaddy email address and password.',
      'If your GoDaddy email is "Microsoft 365 from GoDaddy", choose Microsoft 365 / Outlook instead.',
      'Press Check and Save, then Send test email.',
    ],
    links: [],
    passwordHint: 'Your normal GoDaddy email password.',
    loginRefused:
      'GoDaddy refused the login. Check the email password. If your email is "Microsoft 365 from GoDaddy", choose Microsoft 365 / Outlook instead.',
  },
  {
    id: 'company',
    name: "My company's mail server",
    steps: [
      'Find your outgoing (SMTP) mail server and port. With cPanel hosting: Email Accounts → Connect Devices shows them. Otherwise ask your IT person or hosting company for the "outgoing mail server".',
      'It is often mail.yourcompany.com, with port 465 or 587.',
      'Login and Send from are the mailbox address, with its normal password. Press Check and Save, then Send test email.',
    ],
    links: [],
    passwordHint: 'The mailbox password.',
    loginRefused:
      'Your mail server refused the login. Check the login and password with your IT person or hosting company.',
  },
]

/** Which provider a mail server belongs to; a company's own server when unknown. */
export function providerFor(host: string): MailProvider | null {
  const h = host.trim().toLowerCase()
  if (!h) return null
  const id: ProviderId =
    h.endsWith('gmail.com') || h.endsWith('googlemail.com')
      ? 'gmail'
      : h.endsWith('office365.com') || h.endsWith('outlook.com') || h.endsWith('office.com')
        ? 'microsoft'
        : h.includes('zoho.')
          ? 'zoho'
          : h.endsWith('secureserver.net')
            ? 'godaddy'
            : 'company'
  return PROVIDERS.find((p) => p.id === id)!
}

/** True when a mail error means the server refused the login and password. */
export function isLoginRefused(message: string | null | undefined): boolean {
  return !!message && /refused the login/i.test(message)
}

/** The customer guide; section 13 is "Setting up email". */
export const GUIDE_URL = '/guide/Tender-Flow.pdf'
