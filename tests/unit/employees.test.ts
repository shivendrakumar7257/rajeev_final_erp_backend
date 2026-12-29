import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createEmployeeBodySchema,
  updateEmployeeAssignmentBodySchema,
} from '../../src/modules/employees/employee.validation.js';
import {
  buildEmployeeWelcomeEmail,
  EMPLOYEE_WELCOME_EMAIL_SUBJECT,
} from '../../src/services/email/templates/employee-onboarding.template.js';

const V_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const V_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const V_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

function makeVerhoeff(eleven: string): string {
  let c = 0;
  for (let i = 0; i < eleven.length; i += 1) {
    const digit = eleven.charCodeAt(eleven.length - 1 - i) - 48;
    c = V_D[c]![V_P[(i + 1) % 8]![digit]!]!;
  }
  return `${eleven}${V_INV[c]!}`;
}

describe('Phase 6 Employee Management Unit Tests', () => {
  const validAadhaar = makeVerhoeff('34567890123');
  const branchId = crypto.randomUUID();
  const moduleId = crypto.randomUUID();

  const validBase = () => ({
    fullName: 'अमित कुमार',
    email: 'Amit.Kumar@Example.com',
    mobile: '9876543210',
    gender: 'MALE',
    dateOfBirth: '1992-04-12',
    aadhaarNumber: validAadhaar,
    address: '123 Healthcare Avenue, Ranchi, Jharkhand 834001',
    designation: 'Senior Specialist',
    joiningDate: '2026-01-15',
    assignments: JSON.stringify([
      { branchId, moduleId, assignmentRole: 'HEAD', canRead: true, canWrite: true },
    ]),
  });

  it('validates Unicode names, email normalization, and E.164 mobile normalization', () => {
    const parsed = createEmployeeBodySchema.safeParse(validBase());
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe('amit.kumar@example.com');
      expect(parsed.data.mobile).toBe('+919876543210');
      expect(parsed.data.fullName).toBe('अमित कुमार');
      expect(parsed.data.assignments).toHaveLength(1);
    }
  });

  it('rejects future dateOfBirth or dateOfBirth >= joiningDate', () => {
    expect(createEmployeeBodySchema.safeParse({ ...validBase(), dateOfBirth: '2099-01-01' }).success).toBe(false);
    expect(createEmployeeBodySchema.safeParse({ ...validBase(), dateOfBirth: '2026-01-15' }).success).toBe(false);
  });

  it('rejects invalid Aadhaar checksum and never echoes Aadhaar in error message', () => {
    const bad = `${validAadhaar.slice(0, 11)}${(Number(validAadhaar[11]) + 1) % 10}`;
    const res = createEmployeeBodySchema.safeParse({ ...validBase(), aadhaarNumber: bad });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(JSON.stringify(res.error.issues)).not.toContain(bad);
    }
  });

  it('rejects unknown payroll/salary fields strictly', () => {
    const res = createEmployeeBodySchema.safeParse({ ...validBase(), salary: 50000 });
    expect(res.success).toBe(false);
  });

  it('rejects duplicate assignments and canWrite without canRead', () => {
    const dup = createEmployeeBodySchema.safeParse({
      ...validBase(),
      assignments: JSON.stringify([
        { branchId, moduleId, assignmentRole: 'HEAD', canRead: true, canWrite: true },
        { branchId, moduleId, assignmentRole: 'EMPLOYEE', canRead: true, canWrite: false },
      ]),
    });
    expect(dup.success).toBe(false);

    const writeNoRead = createEmployeeBodySchema.safeParse({
      ...validBase(),
      assignments: JSON.stringify([
        { branchId, moduleId, assignmentRole: 'EMPLOYEE', canRead: false, canWrite: true },
      ]),
    });
    expect(writeNoRead.success).toBe(false);
    expect(
      updateEmployeeAssignmentBodySchema.safeParse({ canRead: false, canWrite: true }).success,
    ).toBe(false);
  });

  it('escapes HTML and formats employee welcome email accurately without sensitive Aadhaar data', () => {
    const email = buildEmployeeWelcomeEmail({
      fullName: 'Dr. <script>alert(1)</script> Amit',
      employeeCode: 'EMP-0001',
      designation: 'Lead <b>Specialist</b>',
      joiningDate: '2026-12-29',
      branches: ['Ranchi & Co'],
      modules: ['Care <Ops>'],
      email: 'amit@example.com',
      temporaryPassword: 'TempPassword!1234567890',
      loginUrl: 'http://localhost:5173/login?secret=stripme',
      validityHours: 24,
    });
    expect(email.subject).toBe(EMPLOYEE_WELCOME_EMAIL_SUBJECT);
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).not.toContain('secret=stripme');
    expect(email.text).toContain('Employee ID: EMP-0001');
    expect(email.text).toContain('HR Department');
  });
});
