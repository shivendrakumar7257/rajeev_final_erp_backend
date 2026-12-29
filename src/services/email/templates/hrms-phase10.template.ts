function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface Phase10NotificationEmailData {
  recipientName: string;
  eventTitle: string;
  summaryLine: string;
  referenceId?: string;
  actionUrl?: string;
}

/**
 * Builds sanitized notification emails for Phase 10 workflow events.
 * NEVER include medical document contents, diagnoses, or private storage keys.
 */
export function buildPhase10NotificationEmail(data: Phase10NotificationEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const safeTitle = data.eventTitle.replace(/[\r\n]/g, ' ').trim();
  const safeSummary = data.summaryLine.replace(/[\r\n]+/g, ' ').trim();
  const subject = `[Rajeev Healthcare ERP] ${safeTitle}`;

  const textLines = [
    `Hello ${data.recipientName},`,
    '',
    safeSummary,
    ...(data.referenceId ? [`Reference: ${data.referenceId}`] : []),
    ...(data.actionUrl ? [`Open ERP: ${data.actionUrl}`] : []),
    '',
    'For privacy, sensitive details and attachments are only accessible inside the authenticated ERP portal.',
    '— Rajeev Healthcare ERP',
  ];

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1e293b; max-width: 600px;">
      <h2 style="color: #0f4c81;">${escapeHtml(safeTitle)}</h2>
      <p>Hello ${escapeHtml(data.recipientName)},</p>
      <p>${escapeHtml(safeSummary)}</p>
      ${data.referenceId ? `<p><strong>Reference:</strong> ${escapeHtml(data.referenceId)}</p>` : ''}
      ${data.actionUrl ? `<p><a href="${escapeHtml(data.actionUrl)}" style="color: #0f4c81;">Open in ERP Portal</a></p>` : ''}
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="font-size: 12px; color: #64748b;">
        For privacy and security, sensitive information and attachments are never included in emails.
      </p>
    </div>
  `.trim();

  return { subject, text: textLines.join('\n'), html };
}
