function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailTemplateOutput {
  subject: string;
  text: string;
  html: string;
}

export interface DocumentExpiryReminderEmailData {
  fullName: string;
  employeeCode: string;
  itemType: 'DOCUMENT' | 'PROFESSIONAL_REGISTRATION';
  itemTitle: string;
  expiryDate: string;
  daysUntilExpiry: number;
  loginUrl: string;
}

export function buildDocumentExpiryReminderEmail(
  data: DocumentExpiryReminderEmailData,
): EmailTemplateOutput {
  const safeName = escapeHtml(data.fullName);
  const safeTitle = escapeHtml(data.itemTitle);
  const safeCode = escapeHtml(data.employeeCode);
  const safeDate = escapeHtml(data.expiryDate);
  const safeUrl = escapeHtml(data.loginUrl);

  const label =
    data.itemType === 'PROFESSIONAL_REGISTRATION' ? 'Professional Registration' : 'Document';
  const timingText =
    data.daysUntilExpiry <= 0
      ? `expires today (${data.expiryDate}) or has expired`
      : `expires in ${data.daysUntilExpiry} day(s) on ${data.expiryDate}`;

  const subject = `[Action Required] ${label} Expiry Reminder: ${data.itemTitle}`;
  const text = [
    `Hello ${data.fullName} (${data.employeeCode}),`,
    '',
    `This is a reminder that your ${label.toLowerCase()} "${data.itemTitle}" ${timingText}.`,
    'Please log in to the ERP portal to upload a renewed version.',
    'For your security, no sensitive documents are attached to this email.',
    '',
    `Portal Login: ${data.loginUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.6;">
      <h2 style="color: #0f4c81; margin-bottom: 8px;">${escapeHtml(label)} Expiry Reminder</h2>
      <p>Hello <strong>${safeName}</strong> (${safeCode}),</p>
      <p>
        This is a reminder that your ${escapeHtml(label.toLowerCase())}
        <strong>${safeTitle}</strong> ${escapeHtml(timingText)} (<strong>${safeDate}</strong>).
      </p>
      <p>Please log in to the ERP portal to upload a renewed version. For your security, no sensitive documents are attached to this email.</p>
      <p style="margin-top: 20px;">
        <a href="${safeUrl}" style="background:#0f4c81;color:#fff;padding:10px 16px;text-decoration:none;border-radius:4px;">Open ERP Portal</a>
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}

export interface OnboardingStartedEmailData {
  fullName: string;
  employeeCode: string;
  templateName: string;
  taskCount: number;
  dueDate: string | null;
  loginUrl: string;
}

export function buildOnboardingStartedEmail(
  data: OnboardingStartedEmailData,
): EmailTemplateOutput {
  const safeName = escapeHtml(data.fullName);
  const safeCode = escapeHtml(data.employeeCode);
  const safeTemplate = escapeHtml(data.templateName);
  const safeUrl = escapeHtml(data.loginUrl);
  const dueLine = data.dueDate ? ` Target completion date: ${data.dueDate}.` : '';

  const subject = `HR Onboarding Checklist Assigned — ${data.employeeCode}`;
  const text = [
    `Hello ${data.fullName} (${data.employeeCode}),`,
    '',
    `Your HR onboarding checklist "${data.templateName}" (${data.taskCount} task(s)) is now active.${dueLine}`,
    'Please log in to review your pending joining requirements, upload required documents, and acknowledge applicable policies.',
    '',
    `Portal Login: ${data.loginUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.6;">
      <h2 style="color: #0f4c81; margin-bottom: 8px;">HR Onboarding Checklist Assigned</h2>
      <p>Hello <strong>${safeName}</strong> (${safeCode}),</p>
      <p>
        Your HR onboarding checklist <strong>${safeTemplate}</strong>
        (${data.taskCount} task(s)) is now active.${escapeHtml(dueLine)}
      </p>
      <p>Please log in to review your pending joining requirements, upload required documents, and acknowledge applicable policies.</p>
      <p style="margin-top: 20px;">
        <a href="${safeUrl}" style="background:#0f4c81;color:#fff;padding:10px 16px;text-decoration:none;border-radius:4px;">Open Onboarding Checklist</a>
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}

export interface LetterIssuedEmailData {
  fullName: string;
  employeeCode: string;
  letterTypeLabel: string;
  letterNumber: string;
  loginUrl: string;
}

export function buildLetterIssuedEmail(data: LetterIssuedEmailData): EmailTemplateOutput {
  const safeName = escapeHtml(data.fullName);
  const safeCode = escapeHtml(data.employeeCode);
  const safeType = escapeHtml(data.letterTypeLabel);
  const safeNumber = escapeHtml(data.letterNumber);
  const safeUrl = escapeHtml(data.loginUrl);

  const subject = `${data.letterTypeLabel} Issued — ${data.letterNumber}`;
  const text = [
    `Hello ${data.fullName} (${data.employeeCode}),`,
    '',
    `Your ${data.letterTypeLabel} (${data.letterNumber}) has been issued.`,
    'Please log in to the ERP portal to view and securely download your letter.',
    'For security, official letters are not attached directly to emails.',
    '',
    `Portal Login: ${data.loginUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1f2937; line-height: 1.6;">
      <h2 style="color: #0f4c81; margin-bottom: 8px;">${safeType} Issued</h2>
      <p>Hello <strong>${safeName}</strong> (${safeCode}),</p>
      <p>Your <strong>${safeType}</strong> (Reference: <strong>${safeNumber}</strong>) has been issued.</p>
      <p>Please log in to the ERP portal to view and securely download your letter. Official letters are not attached directly to emails.</p>
      <p style="margin-top: 20px;">
        <a href="${safeUrl}" style="background:#0f4c81;color:#fff;padding:10px 16px;text-decoration:none;border-radius:4px;">Download Letter</a>
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}
