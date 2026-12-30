/**
 * Safe notification template renderer — strictly substitutes ONLY explicitly allowed
 * `{{variable}}` placeholders. Zero `eval`, zero arbitrary code execution.
 */
export const SUPPORTED_TEMPLATE_VARIABLES = new Set<string>([
  'patientName',
  'doctorName',
  'appointmentNumber',
  'appointmentDate',
  'appointmentTime',
  'branchName',
  'branchAddress',
  'amountPaid',
  'receiptNumber',
  'refundNumber',
  'refundAmount',
  'supportNumber',
  'followUpDate',
  'tokenNumber',
  'organizationName',
  'arrivalInstructions',
  'secureActionUrl',
]);

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderTemplateString(
  template: string,
  variables: Record<string, string | number | null | undefined>,
  options: { htmlEscape?: boolean; allowedVariables?: string[] } = {},
): string {
  const allowed = options.allowedVariables ? new Set(options.allowedVariables) : SUPPORTED_TEMPLATE_VARIABLES;
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    if (!allowed.has(key) || !SUPPORTED_TEMPLATE_VARIABLES.has(key)) return '';
    const val = variables[key];
    if (val === null || val === undefined) return '';
    const str = String(val);
    return options.htmlEscape ? escapeHtml(str) : str;
  });
}

export const DEFAULT_APPOINTMENT_CONFIRMATION_EN = {
  templateCode: 'APPOINTMENT_CONFIRMED',
  language: 'en',
  subject: "Appointment Confirmed — {{appointmentNumber}} | Dr. Rajeev's Abhi Healthcare",
  plainText: [
    'Dear {{patientName}},',
    '',
    'Your appointment has been confirmed successfully.',
    '',
    'Appointment ID: {{appointmentNumber}}',
    'Doctor: {{doctorName}}',
    'Date: {{appointmentDate}}',
    'Time: {{appointmentTime}}',
    'Branch: {{branchName}}',
    '',
    'Please arrive 15 minutes before your scheduled appointment.',
    '',
    'For assistance, contact {{supportNumber}}.',
    '',
    'Thank you,',
    "Dr. Rajeev's Abhi Healthcare",
  ].join('\n'),
  html: `<!DOCTYPE html>
<html lang="en">
<body style="font-family: Arial, sans-serif; color: #1f2937; background: #f3f4f6; padding: 24px;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; overflow: hidden; border: 1px solid #e5e7eb;">
    <div style="background: #0f4c81; color: #ffffff; padding: 18px 24px;">
      <h2 style="margin: 0; font-size: 18px;">Dr. Rajeev's Abhi Healthcare</h2>
      <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Appointment Confirmation</p>
    </div>
    <div style="padding: 24px;">
      <p>Dear <strong>{{patientName}}</strong>,</p>
      <p>Your appointment has been confirmed successfully.</p>
      <table style="width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px;">
        <tr><td style="padding: 8px; border-bottom: 1px solid #e5e7eb; color: #6b7280;">Appointment ID</td><td style="padding: 8px; border-bottom: 1px solid #e5e7eb; font-weight: bold;">{{appointmentNumber}}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e5e7eb; color: #6b7280;">Doctor</td><td style="padding: 8px; border-bottom: 1px solid #e5e7eb;">{{doctorName}}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e5e7eb; color: #6b7280;">Date</td><td style="padding: 8px; border-bottom: 1px solid #e5e7eb;">{{appointmentDate}}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e5e7eb; color: #6b7280;">Time</td><td style="padding: 8px; border-bottom: 1px solid #e5e7eb;">{{appointmentTime}}</td></tr>
        <tr><td style="padding: 8px; border-bottom: 1px solid #e5e7eb; color: #6b7280;">Branch</td><td style="padding: 8px; border-bottom: 1px solid #e5e7eb;">{{branchName}}</td></tr>
      </table>
      <p style="background: #eff6ff; padding: 12px; border-radius: 6px; font-size: 13px;">Please arrive 15 minutes before your scheduled appointment.</p>
      <p style="font-size: 13px; color: #4b5563;">For assistance, contact {{supportNumber}}.</p>
      <p style="margin-top: 20px;">Thank you,<br/><strong>Dr. Rajeev's Abhi Healthcare</strong></p>
    </div>
  </div>
</body>
</html>`,
};

export const DEFAULT_APPOINTMENT_CONFIRMATION_HI = {
  templateCode: 'APPOINTMENT_CONFIRMED',
  language: 'hi',
  subject: 'अपॉइंटमेंट पुष्टि — {{appointmentNumber}} | डॉ. राजीव अभि हेल्थकेयर',
  plainText: [
    'प्रिय {{patientName}},',
    '',
    'आपका अपॉइंटमेंट सफलतापूर्वक कन्फर्म हो गया है।',
    '',
    'अपॉइंटमेंट आईडी: {{appointmentNumber}}',
    'डॉक्टर: {{doctorName}}',
    'तिथि: {{appointmentDate}}',
    'समय: {{appointmentTime}}',
    'शाखा: {{branchName}}',
    '',
    'कृपया निर्धारित समय से 15 मिनट पहले पहुँचें।',
    '',
    'सहायता के लिए संपर्क करें: {{supportNumber}}',
    '',
    'धन्यवाद,',
    'डॉ. राजीव अभि हेल्थकेयर',
  ].join('\n'),
};
