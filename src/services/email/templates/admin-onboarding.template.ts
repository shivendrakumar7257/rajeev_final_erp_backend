export interface AdminWelcomeEmailData {
  fullName: string;
  adminCode: string;
  email: string;
  temporaryPassword: string;
  loginUrl: string;
  validityHours: number;
}

export interface PasswordChangedEmailData {
  fullName: string;
  email: string;
  changedAtIso: string;
  loginUrl: string;
}

/**
 * Strictly escape dynamic text inserted into HTML email templates to prevent XSS / HTML injection.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Ensure login URLs embedded in emails are safe http/https URLs without credentials or password query params.
 */
function sanitizeLoginUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('ERP_LOGIN_URL must use http:// or https:// protocol');
  }
  if (parsed.username || parsed.password) {
    throw new Error('ERP_LOGIN_URL must not contain embedded credentials');
  }
  // Never propagate password or token parameters inside login links
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

export const ADMIN_WELCOME_EMAIL_SUBJECT =
  'Welcome to Dr. Rajeev Healthcare ERP - Admin Account Created';

export function buildAdminWelcomeEmail(data: AdminWelcomeEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const safeUrl = sanitizeLoginUrl(data.loginUrl);
  const validityLabel = `${data.validityHours} ${data.validityHours === 1 ? 'Hour' : 'Hours'}`;

  const text = [
    `Dear ${data.fullName},`,
    '',
    'Your administrator account has been successfully created by the Super Admin.',
    '',
    `Admin ID: ${data.adminCode}`,
    `Login Email: ${data.email}`,
    `Temporary Password: ${data.temporaryPassword}`,
    `Temporary Password Validity: ${validityLabel}`,
    '',
    `Login to ERP: ${safeUrl}`,
    '',
    'You must change your temporary password during your first login.',
    '',
    'Please do not share your credentials with anyone.',
    '',
    'If you did not expect this account, please contact your organization administrator immediately.',
    '',
    'Regards,',
    'Dr. Rajeev Healthcare ERP',
  ].join('\n');

  const eFullName = escapeHtml(data.fullName);
  const eAdminCode = escapeHtml(data.adminCode);
  const eEmail = escapeHtml(data.email);
  const eTempPassword = escapeHtml(data.temporaryPassword);
  const eValidity = escapeHtml(validityLabel);
  const eLoginUrl = escapeHtml(safeUrl);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(ADMIN_WELCOME_EMAIL_SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f7fa;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:10px;border:1px solid #e2e8f0;overflow:hidden;">
          <tr>
            <td style="background-color:#0f4c81;padding:24px 32px;">
              <h1 style="margin:0;font-size:20px;line-height:28px;color:#ffffff;font-weight:600;">Dr. Rajeev Healthcare ERP</h1>
              <p style="margin:4px 0 0;font-size:13px;color:#dbeafe;">Administrator Account Onboarding</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;font-size:15px;line-height:24px;color:#1e293b;">
              <p style="margin:0 0 16px;">Dear <strong>${eFullName}</strong>,</p>
              <p style="margin:0 0 20px;">Your administrator account has been successfully created by the Super Admin.</p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:0 0 24px;">
                <tr>
                  <td style="padding:16px 20px;font-size:14px;line-height:24px;">
                    <p style="margin:0 0 8px;"><strong>Admin ID:</strong> ${eAdminCode}</p>
                    <p style="margin:0 0 8px;"><strong>Login Email:</strong> ${eEmail}</p>
                    <p style="margin:0 0 8px;"><strong>Temporary Password:</strong> <code style="background:#e2e8f0;padding:2px 6px;border-radius:4px;font-family:monospace;font-size:13px;">${eTempPassword}</code></p>
                    <p style="margin:0;"><strong>Temporary Password Validity:</strong> ${eValidity}</p>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 24px;text-align:center;">
                <a href="${eLoginUrl}" style="display:inline-block;background-color:#0f4c81;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 28px;border-radius:6px;">Login to ERP</a>
              </p>

              <p style="margin:0 0 12px;">You must change your temporary password during your first login.</p>
              <p style="margin:0 0 12px;">Please do not share your credentials with anyone.</p>
              <p style="margin:0 0 20px;color:#475569;font-size:14px;">If you did not expect this account, please contact your organization administrator immediately.</p>

              <p style="margin:0;">Regards,<br /><strong>Dr. Rajeev Healthcare ERP</strong></p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 32px;font-size:12px;color:#64748b;text-align:center;">
              This is an automated security notification. Please do not reply to this email.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject: ADMIN_WELCOME_EMAIL_SUBJECT,
    text,
    html,
  };
}

export const ADMIN_PASSWORD_CHANGED_SUBJECT =
  'Dr. Rajeev Healthcare ERP - Password Changed Successfully';

export function buildPasswordChangedEmail(data: PasswordChangedEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const safeUrl = sanitizeLoginUrl(data.loginUrl);

  const text = [
    `Dear ${data.fullName},`,
    '',
    `The password for your Dr. Rajeev Healthcare ERP administrator account (${data.email}) was successfully changed at ${data.changedAtIso}.`,
    '',
    `You can now sign in with your new password at: ${safeUrl}`,
    '',
    'If you did not perform this change, please contact your organization administrator immediately.',
    '',
    'Regards,',
    'Dr. Rajeev Healthcare ERP',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(ADMIN_PASSWORD_CHANGED_SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f7fa;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:10px;border:1px solid #e2e8f0;overflow:hidden;">
          <tr>
            <td style="background-color:#0f4c81;padding:24px 32px;">
              <h1 style="margin:0;font-size:20px;line-height:28px;color:#ffffff;font-weight:600;">Dr. Rajeev Healthcare ERP</h1>
              <p style="margin:4px 0 0;font-size:13px;color:#dbeafe;">Security Notification</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;font-size:15px;line-height:24px;color:#1e293b;">
              <p style="margin:0 0 16px;">Dear <strong>${escapeHtml(data.fullName)}</strong>,</p>
              <p style="margin:0 0 16px;">The password for your administrator account (<strong>${escapeHtml(data.email)}</strong>) was successfully changed at <strong>${escapeHtml(data.changedAtIso)}</strong>.</p>
              <p style="margin:0 0 24px;text-align:center;">
                <a href="${escapeHtml(safeUrl)}" style="display:inline-block;background-color:#0f4c81;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 28px;border-radius:6px;">Login to ERP</a>
              </p>
              <p style="margin:0 0 20px;color:#475569;font-size:14px;">If you did not perform this change, please contact your organization administrator immediately.</p>
              <p style="margin:0;">Regards,<br /><strong>Dr. Rajeev Healthcare ERP</strong></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject: ADMIN_PASSWORD_CHANGED_SUBJECT,
    text,
    html,
  };
}
