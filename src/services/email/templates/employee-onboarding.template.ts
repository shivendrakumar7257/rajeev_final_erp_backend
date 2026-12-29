import { escapeHtml } from './admin-onboarding.template.js';

export interface EmployeeWelcomeEmailData {
  fullName: string;
  employeeCode: string;
  designation: string;
  joiningDate: string;
  branches: string[];
  modules: string[];
  email: string;
  temporaryPassword: string;
  loginUrl: string;
  validityHours: number;
}

function sanitizeLoginUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('ERP_LOGIN_URL must use http:// or https:// protocol');
  }
  if (parsed.username || parsed.password) {
    throw new Error('ERP_LOGIN_URL must not contain embedded credentials');
  }
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}

export const EMPLOYEE_WELCOME_EMAIL_SUBJECT =
  'Welcome to Dr. Rajeev Healthcare - Employee Account Created';

export function buildEmployeeWelcomeEmail(data: EmployeeWelcomeEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const safeUrl = sanitizeLoginUrl(data.loginUrl);
  const branchesLabel = data.branches.join(', ');
  const modulesLabel = data.modules.join(', ');
  const validityLabel = `${data.validityHours} ${data.validityHours === 1 ? 'hour' : 'hours'}`;

  const text = [
    `Dear ${data.fullName},`,
    '',
    'Welcome to Dr. Rajeev Healthcare.',
    '',
    'Your employee account has been successfully created.',
    '',
    `Employee ID: ${data.employeeCode}`,
    `Designation: ${data.designation}`,
    `Joining Date: ${data.joiningDate}`,
    `Assigned Branches: ${branchesLabel}`,
    `Assigned Modules: ${modulesLabel}`,
    `Login Email: ${data.email}`,
    `Temporary Password: ${data.temporaryPassword}`,
    '',
    `Your temporary password is valid for ${validityLabel}.`,
    '',
    `Login to ERP: ${safeUrl}`,
    '',
    'You must change your password during your first login.',
    '',
    'Please do not share your credentials with anyone.',
    '',
    'Regards,',
    'HR Department',
    'Dr. Rajeev Healthcare',
  ].join('\n');

  const eFullName = escapeHtml(data.fullName);
  const eCode = escapeHtml(data.employeeCode);
  const eDesignation = escapeHtml(data.designation);
  const eJoiningDate = escapeHtml(data.joiningDate);
  const eBranches = escapeHtml(branchesLabel);
  const eModules = escapeHtml(modulesLabel);
  const eEmail = escapeHtml(data.email);
  const eTempPassword = escapeHtml(data.temporaryPassword);
  const eValidity = escapeHtml(validityLabel);
  const eLoginUrl = escapeHtml(safeUrl);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(EMPLOYEE_WELCOME_EMAIL_SUBJECT)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f7fa;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:10px;border:1px solid #e2e8f0;overflow:hidden;">
          <tr>
            <td style="background-color:#0f4c81;padding:24px 32px;">
              <h1 style="margin:0;font-size:20px;line-height:28px;color:#ffffff;font-weight:600;">Dr. Rajeev Healthcare ERP</h1>
              <p style="margin:4px 0 0;font-size:13px;color:#dbeafe;">Employee Account Onboarding</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;font-size:15px;line-height:24px;color:#1e293b;">
              <p style="margin:0 0 16px;">Dear <strong>${eFullName}</strong>,</p>
              <p style="margin:0 0 12px;">Welcome to Dr. Rajeev Healthcare.</p>
              <p style="margin:0 0 20px;">Your employee account has been successfully created.</p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:0 0 24px;">
                <tr>
                  <td style="padding:16px 20px;font-size:14px;line-height:24px;">
                    <p style="margin:0 0 6px;"><strong>Employee ID:</strong> ${eCode}</p>
                    <p style="margin:0 0 6px;"><strong>Designation:</strong> ${eDesignation}</p>
                    <p style="margin:0 0 6px;"><strong>Joining Date:</strong> ${eJoiningDate}</p>
                    <p style="margin:0 0 6px;"><strong>Assigned Branches:</strong> ${eBranches}</p>
                    <p style="margin:0 0 6px;"><strong>Assigned Modules:</strong> ${eModules}</p>
                    <p style="margin:0 0 6px;"><strong>Login Email:</strong> ${eEmail}</p>
                    <p style="margin:0;"><strong>Temporary Password:</strong> <code style="background:#e2e8f0;padding:2px 6px;border-radius:4px;font-family:monospace;font-size:13px;">${eTempPassword}</code></p>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 20px;">Your temporary password is valid for ${eValidity}.</p>

              <p style="margin:0 0 24px;text-align:center;">
                <a href="${eLoginUrl}" style="display:inline-block;background-color:#0f4c81;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 28px;border-radius:6px;">Login to ERP</a>
              </p>

              <p style="margin:0 0 12px;">You must change your password during your first login.</p>
              <p style="margin:0 0 20px;">Please do not share your credentials with anyone.</p>

              <p style="margin:0;">Regards,<br /><strong>HR Department</strong><br />Dr. Rajeev Healthcare</p>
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
    subject: EMPLOYEE_WELCOME_EMAIL_SUBJECT,
    text,
    html,
  };
}
