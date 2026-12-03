import { existsSync } from 'fs';
import { resolve } from 'path';
import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from './logger';

const transporter = env.RESEND_API_KEY
  ? null
  : nodemailer.createTransport({
      pool: true, maxConnections: 5, maxMessages: 100,
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT),
      secure: Number(env.SMTP_PORT) === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });

function resolveBridgeLogoPath(): string | null {
  const candidates = [
    resolve(process.cwd(), 'assets', 'bridge-logo-email.png'),
    resolve(process.cwd(), 'Server', 'assets', 'bridge-logo-email.png'),
    resolve(__dirname, '../../assets/bridge-logo-email.png'),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

const bridgeLogoPath = resolveBridgeLogoPath();
const bridgeLogoCid = 'bridge-logo-email@dechub.in';

// Verify SMTP only when Resend is not configured.
if (transporter) {
transporter.verify().then(() => {
  logger.info('✅  SMTP transporter ready');
}).catch((err) => {
  logger.warn('⚠️  SMTP transporter not ready — emails will fail', err);
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

}

type EmailBrandingOptions = {
  expiresAt?:Date;
  priority?:number;
  includeLogo?: boolean;
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
};

function baseTemplate(body: string, { includeLogo = true }: EmailBrandingOptions = {}): string {
  const headerLogoMarkup = includeLogo && bridgeLogoPath && !env.RESEND_API_KEY
    ? `<img src="cid:${bridgeLogoCid}" alt="Bridge" class="logo-image" />`
    : `<span class="logo-word">Dechub-Bridge</span>`;

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    body { font-family: 'DM Sans', Arial, sans-serif; background: #f8fafc; margin: 0; padding: 0; }
    .wrapper { max-width: 560px; margin: 40px auto; background: #fff; border-radius: 16px; overflow: hidden; box-shadow: 0 1px 16px rgba(0,0,0,0.08); }
    .header { background: linear-gradient(135deg, #0a1628, #162d54); padding: 32px 40px; }
    .logo { display: inline-flex; align-items: center; }
    .logo-image { display: block; width: 220px; max-width: 100%; height: auto; }
    .logo-word { color: #ffffff; font-size: 22px; font-weight: 700; letter-spacing: -0.3px; }
    .content { padding: 40px; color: #0f172a; line-height: 1.65; }
    h1 { font-size: 22px; font-weight: 700; margin: 0 0 16px; color: #0f172a; }
    p { margin: 0 0 16px; font-size: 15px; color: #475569; }
    .btn { display: inline-block; background: #0a1628; color: #fff !important; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-weight: 600; font-size: 15px; margin: 8px 0 24px; }
    .otp { font-size: 36px; font-weight: 700; letter-spacing: 8px; color: #00c9a7; text-align: center; padding: 24px; background: #f0fdf4; border-radius: 10px; margin: 24px 0; }
    .footer { padding: 20px 40px; background: #f8fafc; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
    .muted { font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <span class="logo">${headerLogoMarkup}</span>
    </div>
    <div class="content">${body}</div>
    <div class="footer">© ${new Date().getFullYear()} Dechub Pvt. Ltd. · J.P. Nagar, Bengaluru</div>
  </div>
</body>
</html>`.trim();
}

function escapeDashboardEmailText(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

export function dashboardEmailLink(path: string, label: string): string {
  return '<p><a href="' + escapeDashboardEmailText(env.CLIENT_URL.replace(/\/$/, '') + path) + '">' + escapeDashboardEmailText(label) + '</a></p>';
}

export function adminTalentRequestPath(requestId?: unknown): string {
  return '/admin/talent-requests' + (requestId ? '/' + encodeURIComponent(String(requestId)) : '');
}

export async function queueAdminDashboardEmail(subject: string, message: string, requestId?: unknown) {
  const recipients = [...new Set(env.DECHUB_ADMIN_EMAILS.split(',').map(value => value.trim().toLowerCase()).filter(Boolean))];
  const html = '<p>' + escapeDashboardEmailText(message).replace(/\n/g, '<br />') + '</p>'
    + dashboardEmailLink(adminTalentRequestPath(requestId), 'Open Bridge admin dashboard');
  await Promise.all(recipients.map(recipient => queueEmail(recipient, subject, html, { includeLogo: false })));
}

export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  { includeLogo = true, attachments = [] }: EmailBrandingOptions = {},
): Promise<void> {
  try {
    const from = env.EMAIL_FROM.includes('<')
      ? env.EMAIL_FROM
      : `Dechub-Bridge <${env.EMAIL_FROM}>`;
    if (env.RESEND_API_KEY) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from, to, subject, html, attachments: attachments.map(item => ({ filename: item.filename, content: item.content.toString('base64') })) }),
      });
      if (!response.ok) {
        throw new Error(`Resend rejected email: ${await response.text()}`);
      }
    } else if (transporter) {
      await transporter.sendMail({
        from,
        to,
        subject,
        html,
        attachments: [...attachments, ...(includeLogo && bridgeLogoPath
          ? [{
              filename: 'bridge-logo-email.png',
              path: bridgeLogoPath,
              cid: bridgeLogoCid,
              contentDisposition: 'inline' as const,
            }]
          : [])],
      });
    }
    logger.debug(`Email sent: "${subject}" → ${to}`);
  } catch (err) {
    logger.error(`Email failed: "${subject}" → ${to}`, err);
    throw new Error('Failed to send email');
  }
}

// ─── Templates ────────────────────────────────────────────────────────────────

export async function queueEmail(to:string,subject:string,html:string,options:EmailBrandingOptions={}){const queue=await import('../services/emailQueue.service');await queue.queueEmail(to,subject,html,options);}

export async function sendVerificationEmail(
  to: string,
  firstName: string,
  otp: string,
): Promise<void> {
  const html = baseTemplate(`
    <h1>Verify your email</h1>
    <p>Hi ${firstName},</p>
    <p>Thanks for signing up with Dechub. Use the code below to verify your email address:</p>
    <div class="otp">${otp}</div>
    <p class="muted">This code expires in 15 minutes. If you didn't sign up, ignore this email.</p>
  `);
  await queueEmail(to, 'Verify your Dechub account', html,{priority:10,expiresAt:new Date(Date.now()+14*60000)});
}

export async function sendWelcomeEmail(
  to: string,
  firstName: string,
): Promise<void> {
  const html = baseTemplate(`
    <h1>Welcome to Dechub 🎉</h1>
    <p>Hi ${firstName},</p>
    <p>Your account is set up and your KYB verification is in progress. You'll receive another email once it's approved — usually within 2–5 minutes.</p>
    <p>Once approved, you can:</p>
    <ul style="color:#475569;font-size:15px;padding-left:20px;line-height:2;">
      <li>Invite workers and send offer letters</li>
      <li>Auto-generate compliant contracts</li>
      <li>Pay your team via Wise in 50+ currencies</li>
    </ul>
    <a href="${env.CLIENT_URL}/dashboard" class="btn">Go to Dashboard →</a>
    <p class="muted">Questions? Reply to this email and we'll help you out.</p>
  `);
  await sendEmail(to, 'Welcome to Dechub — you\'re all set!', html);
}

export async function sendPasswordResetEmail(
  to: string,
  firstName: string,
  resetUrl: string,
): Promise<void> {
  const html = baseTemplate(`
    <h1>Reset your password</h1>
    <p>Hi ${firstName},</p>
    <p>Someone requested a password reset for your Dechub account. Click the button below to reset it. The link expires in 30 minutes.</p>
    <a href="${resetUrl}" class="btn">Reset Password</a>
    <p class="muted">If you didn't request this, you can safely ignore this email.</p>
  `);
  await queueEmail(to, 'Reset your Dechub password', html,{priority:10,expiresAt:new Date(Date.now()+55*60000)});
}

export async function sendContractActivatedEmail(
  to: string,
  firstName: string,
  companyName: string,
): Promise<void> {
  const html = baseTemplate(`
    <h1>Your contract is now active</h1>
    <p>Hi ${firstName},</p>
    <p>Your contract with <strong>${companyName}</strong> has been fully signed by both parties and is now active.</p>
    <p>You can open your Dechub dashboard to review the agreement and track next steps.</p>
    <a href="${env.CLIENT_URL}/talent/dashboard?tab=contract" class="btn">Open Dashboard</a>
    <p class="muted">You’ll also see this update inside your Dechub account notifications.</p>
  `);
  await queueEmail(to, `Your ${companyName} contract is active`, html);
}

export type TalentRequestAdminNotificationInput = {
  projectName?:string;
  expectedStartDate?:string;
  expectedEndDate?:string;
  requestId?: string | null;
  companyName: string;
  companyWebsite: string;
  contactFirstName: string;
  contactLastName: string;
  contactEmail: string;
  phoneNumber?: string;
  projectType: string;
  projectDescription: string;
  requestedServices: string[];
  dbSaveSucceeded: boolean;
  source?: string;
  aiMatchStatus?: 'matched' | 'closest' | 'sourcing_needed';
  aiShownProfiles?: Array<{ name: string; role: string; adminLink: string }>;
};

export function buildTalentRequestAdminEmail(input: TalentRequestAdminNotificationInput) {
  const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] || character));
  const contactName = [input.contactFirstName, input.contactLastName]
    .filter(Boolean)
    .join(' ')
    .trim() || 'Company Contact';

  const requestedServicesMarkup = input.requestedServices.length
    ? `<ul style="margin:8px 0 16px;padding-left:20px;color:#475569;font-size:15px;line-height:1.8;">${input.requestedServices
        .map((service) => `<li>${escape(service)}</li>`)
        .join('')}</ul>`
    : '<p style="margin:8px 0 16px;font-size:15px;color:#475569;">None selected</p>';
  const aiMatchesMarkup = input.aiShownProfiles?.length
    ? `<ul style="margin:8px 0 16px;padding-left:20px;color:#475569;font-size:15px;line-height:1.8;">${input.aiShownProfiles
      .map((profile) => `<li>${escape(profile.name)} - ${escape(profile.role)} - <a href="${escape(profile.adminLink)}">Open in admin</a></li>`)
      .join('')}</ul>`
    : '<p style="margin:8px 0 16px;font-size:15px;color:#475569;">No marketplace profiles shown; sourcing needed.</p>';

  const html = baseTemplate(`
    <h1>New Bridge requirement request</h1>
    <p>A new landing-page hiring request was submitted.</p>
    <p><strong>DB save status:</strong> ${input.dbSaveSucceeded ? 'Saved successfully' : 'Email fallback only'}</p>
    ${input.source ? `<p><strong>Source:</strong> ${escape(input.source)}</p>` : ''}
    ${input.requestId ? `<p><strong>Request ID:</strong> ${escape(input.requestId)}</p>` : ''}
    ${input.aiMatchStatus ? `<p><strong>AI match status:</strong> ${input.aiMatchStatus}</p><p><strong>Profiles shown by AI:</strong></p>${aiMatchesMarkup}` : ''}
    ${input.projectName ? `<p><strong>Project name:</strong> ${escape(input.projectName)}</p>` : ''}
    <p><strong>Company name:</strong> ${escape(input.companyName)}</p>
    <p><strong>Company website:</strong> ${escape(input.companyWebsite.trim() || 'Not provided')}</p>
    <p><strong>Contact name:</strong> ${escape(contactName)}</p>
    <p><strong>Contact email:</strong> ${escape(input.contactEmail)}</p>
    <p><strong>Phone number:</strong> ${escape(input.phoneNumber || 'Not provided')}</p>
    <p><strong>Project type:</strong> ${escape(input.projectType)}</p>
    <p><strong>Requested services:</strong></p>
    ${requestedServicesMarkup}
    ${input.expectedStartDate ? `<p><strong>Expected start:</strong> ${escape(input.expectedStartDate)}</p>` : ''}
    ${input.expectedEndDate ? `<p><strong>Expected end:</strong> ${escape(input.expectedEndDate)}</p>` : ''}
    <p><strong>Project description:</strong></p>
    <p>${escape(input.projectDescription).replace(/\n/g, '<br />')}</p>
    <p><a href="${escape(env.CLIENT_URL.replace(/\/$/,'')+'/admin/talent-requests'+(input.requestId?'/'+encodeURIComponent(input.requestId):''))}">Open Bridge admin dashboard</a></p>
  `, { includeLogo: false });

  return {subject:`New Bridge requirement - ${input.companyName}`,html};
}

export async function sendTalentRequestAdminNotificationEmail(to:string,input:TalentRequestAdminNotificationInput):Promise<void>{
 const recipients=[...new Set(to.split(',').map(value=>value.trim().toLowerCase()).filter(Boolean))];
 if(!recipients.length)throw new Error('Configure DECHUB_ADMIN_EMAILS to receive requirement requests.');
 const message=buildTalentRequestAdminEmail(input);
 await Promise.all(recipients.map(recipient=>queueEmail(recipient,message.subject,message.html,{includeLogo:false})));
}

export async function sendAiCallbackAdminNotificationEmail(
  to: string,
  input: { contactName: string; workEmail: string; phone?: string; question: string; requestId: string },
): Promise<void> {
  const escape = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] || character));
  const html = baseTemplate(`
    <h1>Callback request from AI assistant</h1>
    <p><strong>Request ID:</strong> ${escape(input.requestId)}</p>
    <p><strong>Source:</strong> AI assistant</p>
    <p><strong>Contact name:</strong> ${escape(input.contactName)}</p>
    <p><strong>Contact email:</strong> ${escape(input.workEmail)}</p>
    <p><strong>Phone number:</strong> ${escape(input.phone || 'Not provided')}</p>
    <p><strong>Question:</strong></p>
    <p>${escape(input.question).replace(/\n/g, '<br />')}</p>
    ${dashboardEmailLink(adminTalentRequestPath(), 'Open Bridge admin dashboard')}
  `, { includeLogo: false });

  await sendEmail(to, `Callback request from AI assistant: ${input.contactName}`, html, { includeLogo: false });
}

export async function sendDemoClientConfirmationEmail(to:string,input:{firstName:string;companyName:string;projectName?:string;requestId:string}):Promise<void>{
 const escape=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 const base='https://dechub.ai';
 const html=baseTemplate('<h1>Your request has been received</h1><p>Hi '+escape(input.firstName||'there')+',</p><p>Thank you for contacting Dechub Bridge. We have received your request for '+escape(input.companyName)+'. Our team will review it and share the next steps.</p>'+(input.projectName?'<p><strong>Project:</strong> '+escape(input.projectName)+'</p>':'')+'<p><strong>Request reference:</strong> '+escape(input.requestId)+'</p><p>Log in to your client dashboard and open Hiring &gt; Manage Requests to check your request status.</p><a class="btn" href="'+escape(base+'/company/login')+'">Log in to dashboard</a><p>New to Bridge? <a href="'+escape(base+'/company/signup')+'">Create your company account</a> using the same email address you used for this request: '+escape(to)+'. Your request will be linked to that account.</p>');
 await sendEmail(to,'Your Dechub Bridge request has been received',html);
}
