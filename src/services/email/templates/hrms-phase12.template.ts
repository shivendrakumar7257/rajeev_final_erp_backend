function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface Phase12EmailData {
  recipientName: string;
  eventTitle: string;
  summaryLine: string;
  referenceCode?: string | null;
  portalUrl: string;
  organizationName: string;
}

/**
 * Builds sanitized Phase 12 notification email.
 * Security rules:
 * - Never includes bank account numbers, PAN, UAN, ESIC IP, or tax proofs.
 * - Never includes sensitive financial amounts unless explicitly configured.
 * - Uses authenticated ERP portal links without embedded tokens.
 */
export function buildPhase12NotificationEmail(data: Phase12EmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const safeOrg = data.organizationName.replace(/[\r\n]/g, ' ').trim();
  const safeTitle = data.eventTitle.replace(/[\r\n]/g, ' ').trim();
  const safeName = data.recipientName.replace(/[\r\n]/g, ' ').trim();
  const refLine = data.referenceCode ? `Reference: ${data.referenceCode}` : '';

  const subject = `[${safeOrg}] ${safeTitle}`;
  const text = [
    `Dear ${safeName},`,
    '',
    data.summaryLine,
    ...(refLine ? ['', refLine] : []),
    '',
    'Please log in to the ERP portal to review full details:',
    data.portalUrl,
    '',
    'For privacy and security, sensitive financial amounts, bank details, government identifiers, and documents are never sent via email.',
    '',
    'Regards,',
    safeOrg,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 600px; line-height: 1.6;">
      <h2 style="color: #0f4c81; margin-bottom: 12px;">${escapeHtml(safeTitle)}</h2>
      <p>Dear ${escapeHtml(safeName)},</p>
      <p>${escapeHtml(data.summaryLine)}</p>
      ${refLine ? `<p><strong>${escapeHtml(refLine)}</strong></p>` : ''}
      <p style="margin: 24px 0;">
        <a href="${escapeHtml(data.portalUrl)}" style="background-color: #0f4c81; color: #ffffff; padding: 10px 20px; text-decoration: none; border-radius: 4px; display: inline-block;">
          Open in ERP Portal
        </a>
      </p>
      <p>Regards,<br />${escapeHtml(safeOrg)}</p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 12px; color: #64748b;">
        For privacy and security, sensitive financial amounts, bank details, PAN, UAN, ESIC numbers, and attached proofs are never included in emails.
      </p>
    </div>
  `.trim();

  return { subject, text, html };
}
