export interface RosterNotificationEmailData {
  employeeName: string;
  branchName: string;
  rosterName: string;
  periodStart: string;
  periodEnd: string;
  actionLabel: string;
}

export interface ShiftSwapNotificationEmailData {
  recipientName: string;
  subjectLabel: string;
  summaryText: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildRosterNotificationEmail(data: RosterNotificationEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `Duty Roster ${data.actionLabel}: ${data.rosterName} (${data.periodStart} to ${data.periodEnd})`;
  const text = [
    `Hello ${data.employeeName},`,
    '',
    `Your duty roster "${data.rosterName}" at branch ${data.branchName} for ${data.periodStart} to ${data.periodEnd} has been ${data.actionLabel.toLowerCase()}.`,
    'Please log in to the ERP portal to view your updated schedule.',
  ].join('\n');
  const html = `<p>Hello ${escapeHtml(data.employeeName)},</p><p>Your duty roster <strong>${escapeHtml(data.rosterName)}</strong> at branch <strong>${escapeHtml(data.branchName)}</strong> for <strong>${escapeHtml(data.periodStart)} to ${escapeHtml(data.periodEnd)}</strong> has been ${escapeHtml(data.actionLabel.toLowerCase())}.</p><p>Please log in to the ERP portal to view your updated schedule.</p>`;
  return { subject, text, html };
}

export function buildShiftSwapNotificationEmail(data: ShiftSwapNotificationEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `Shift Swap Update: ${data.subjectLabel}`;
  const text = `Hello ${data.recipientName},\n\n${data.summaryText}\n\nPlease log in to the ERP portal for details.`;
  const html = `<p>Hello ${escapeHtml(data.recipientName)},</p><p>${escapeHtml(data.summaryText)}</p><p>Please log in to the ERP portal for details.</p>`;
  return { subject, text, html };
}
