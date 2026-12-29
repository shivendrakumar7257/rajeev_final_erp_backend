function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface PayslipPublishedEmailData {
  employeeName: string;
  employeeCode: string;
  monthName: string;
  year: number;
  organizationName: string;
  portalUrl: string;
}

/**
 * Builds payslip publication notification email.
 * Security rules:
 * - Never includes net salary amount by default.
 * - Never attaches sensitive PDFs by default.
 * - Never embeds access tokens in portal URLs.
 * - Escapes all dynamic HTML values.
 */
export function buildPayslipPublishedEmail(data: PayslipPublishedEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const safeMonth = data.monthName.replace(/[\r\n]/g, ' ').trim();
  const safeOrg = data.organizationName.replace(/[\r\n]/g, ' ').trim();
  const safeName = data.employeeName.replace(/[\r\n]/g, ' ').trim();
  const safeCode = data.employeeCode.replace(/[\r\n]/g, ' ').trim();

  const subject = `Your Salary Slip for ${safeMonth} ${data.year} is Available`;

  const text = [
    `Dear ${safeName},`,
    '',
    `Your salary slip for ${safeMonth} ${data.year} has been published in the employee portal.`,
    '',
    `Employee ID: ${safeCode}`,
    '',
    'Please log in to your employee dashboard to view and download your payslip.',
    `Portal: ${data.portalUrl}`,
    '',
    'For your privacy, salary figures and bank details are never included in emails.',
    '',
    'Regards,',
    'HR Department',
    safeOrg,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 600px; line-height: 1.6;">
      <h2 style="color: #0f4c81; margin-bottom: 12px;">Salary Slip Available</h2>
      <p>Dear ${escapeHtml(safeName)},</p>
      <p>Your salary slip for <strong>${escapeHtml(safeMonth)} ${data.year}</strong> has been published in the employee portal.</p>
      <p><strong>Employee ID:</strong> ${escapeHtml(safeCode)}</p>
      <p>Please log in to your employee dashboard to view and download your payslip.</p>
      <p style="margin: 24px 0;">
        <a href="${escapeHtml(data.portalUrl)}" style="background-color: #0f4c81; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 4px; display: inline-block;">
          View Payslip
        </a>
      </p>
      <p>Regards,<br />HR Department<br />${escapeHtml(safeOrg)}</p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 12px; color: #64748b;">
        For your privacy and security, salary figures, bank details, and PDF attachments are not included in emails.
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}

export interface BankVerificationEmailData {
  employeeName: string;
  organizationName: string;
  maskedAccount: string;
  status: 'VERIFIED' | 'REJECTED';
  rejectionReason?: string | null;
  portalUrl: string;
}

export function buildBankVerificationEmail(data: BankVerificationEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const safeStatus = data.status === 'VERIFIED' ? 'Verified' : 'Rejected';
  const subject = `[${data.organizationName}] Bank Account ${safeStatus}`;
  const reasonLine =
    data.status === 'REJECTED' && data.rejectionReason
      ? `Reason: ${data.rejectionReason}`
      : '';

  const text = [
    `Dear ${data.employeeName},`,
    '',
    `Your bank account (${data.maskedAccount}) has been ${safeStatus.toLowerCase()} by HR.`,
    ...(reasonLine ? [reasonLine] : []),
    '',
    `View details in the portal: ${data.portalUrl}`,
    '',
    `Regards,\nHR Department\n${data.organizationName}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 600px; line-height: 1.6;">
      <h2 style="color: #0f4c81;">Bank Account ${escapeHtml(safeStatus)}</h2>
      <p>Dear ${escapeHtml(data.employeeName)},</p>
      <p>Your bank account ending with <strong>${escapeHtml(data.maskedAccount)}</strong> has been <strong>${escapeHtml(safeStatus.toLowerCase())}</strong> by HR.</p>
      ${reasonLine ? `<p><strong>Reason:</strong> ${escapeHtml(data.rejectionReason ?? '')}</p>` : ''}
      <p><a href="${escapeHtml(data.portalUrl)}" style="color: #0f4c81;">View in Employee Portal</a></p>
      <p>Regards,<br />HR Department<br />${escapeHtml(data.organizationName)}</p>
    </div>
  `.trim();

  return { subject, text, html };
}
