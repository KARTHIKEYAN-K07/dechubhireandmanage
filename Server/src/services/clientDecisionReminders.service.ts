import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { Company } from '../models/Company';
import { CompanyAuth } from '../models/CompanyAuth';
import { Contract } from '../models/Contract';
import { Invoice } from '../models/Invoice';
import { MonthlyInvoice } from '../models/MonthlyInvoice';
import { Project } from '../models/Project';
import { TalentRequest } from '../models/TalentRequest';
import { dashboardEmailLink } from '../utils/email';
import { logger } from '../utils/logger';
import { queueEmail } from './emailQueue.service';

const indiaClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23',
});

export function clientReminderWindow(now: Date) {
  const india = Object.fromEntries(indiaClock.formatToParts(now).map(part => [part.type, part.value]));
  if (india.hour !== '18') return null;
  const day = india.year + '-' + india.month + '-' + india.day;
  return {
    day,
    cutoff: new Date(day + 'T18:00:00+05:30'),
    expiresAt: new Date(day + 'T19:00:00+05:30'),
  };
}

export async function queueClientDecisionReminders(now = new Date()) {
  const window = clientReminderWindow(now);
  if (!window) return false;
  const byCutoff = { $lte: window.cutoff };
  const [shortlists, projects, contracts, invoices, monthly] = await Promise.all([
    TalentRequest.find({ status: 'shortlisted_sent', shortlistSentAt: byCutoff, clientSelectionSubmittedAt: null })
      .select('companyId email projectName projectType').lean(),
    Project.find({ status: 'contract_sent', contractSentAt: byCutoff, clientAcceptedAt: null })
      .select('companyId title contractVersion contractActivity').lean(),
    Contract.find({ status: 'worker_signed', workerSigned: true, companySigned: false, workerSignedAt: byCutoff })
      .select('companyId roleTitle').lean(),
    Invoice.find({ status: 'submitted', clientSentAt: byCutoff })
      .select('companyId invoiceNumber').lean(),
    MonthlyInvoice.find({ status: 'sent', sentAt: byCutoff })
      .select('companyId invoiceNumber').lean(),
  ]);
  const companies = await Company.find({
    _id: { $in: [...shortlists, ...projects, ...contracts, ...invoices, ...monthly].flatMap(item => item.companyId ? [item.companyId] : []) },
  }).select('ownerId billingEmail').lean();
  const accounts = await CompanyAuth.find({ _id: { $in: companies.map(company => company.ownerId) } }).select('email').lean();
  const ownerEmails = new Map(accounts.map(account => [String(account._id), account.email]));
  const companyRecipients = new Map(companies.map(company => [String(company._id), {
    owner: ownerEmails.get(String(company.ownerId)),
    billing: company.billingEmail,
  }]));
  const reminders = new Map<string, Set<string>>();
  function add(email: string | null | undefined, path: string, label: string) {
    const recipient = email?.trim().toLowerCase();
    if (!recipient) return;
    const links = reminders.get(recipient) ?? new Set<string>();
    links.add(dashboardEmailLink(path, label));
    reminders.set(recipient, links);
  }

  for (const shortlist of shortlists) {
    add(shortlist.email || companyRecipients.get(String(shortlist.companyId))?.owner,
      '/dashboard?tab=hiring&hiringView=requests#talent-request-' + shortlist._id,
      'Review shortlisted candidates for ' + (shortlist.projectName || shortlist.projectType));
  }
  for (const project of projects) {
    const version = project.contractVersion ?? 0;
    if (project.contractActivity?.some(item => item.event === 'changes_requested' && item.version === version)) continue;
    add(companyRecipients.get(String(project.companyId))?.owner,
      '/dashboard?tab=contracts#project-contract-' + project._id, 'Review project contract: ' + project.title);
  }
  for (const contract of contracts) {
    add(companyRecipients.get(String(contract.companyId))?.owner,
      '/dashboard?tab=contracts', 'Countersign contract: ' + contract.roleTitle);
  }
  for (const invoice of [...invoices, ...monthly]) {
    const company = companyRecipients.get(String(invoice.companyId));
    add(company?.billing || company?.owner, '/dashboard?tab=invoices', 'Review invoice: ' + invoice.invoiceNumber);
  }

  for (const [recipient, links] of reminders) {
    const key = createHash('sha256').update('client-decision-reminder:' + window.day + ':' + recipient).digest('hex');
    await queueEmail(recipient, 'Bridge reminder: items awaiting your attention',
      '<h2>Items awaiting your attention</h2><p>Here are the outstanding items in your Bridge workspace.</p>'
      + Array.from(links).join('') + '<p>Regards,<br/>Bridge</p>',
      { deduplicationId: new Types.ObjectId(key.slice(0, 24)), expiresAt: window.expiresAt });
  }
  return true;
}

export function startClientDecisionReminders() {
  let running = false;
  let completedDay = '';
  const run = async () => {
    const now = new Date();
    const window = clientReminderWindow(now);
    if (!window || running || completedDay === window.day) return;
    running = true;
    try {
      if (await queueClientDecisionReminders(now)) completedDay = window.day;
    } catch (error) { logger.error('Client decision reminders failed', error); }
    finally { running = false; }
  };
  void run();
  const timer = setInterval(() => void run(), 60_000);
  timer.unref();
}
