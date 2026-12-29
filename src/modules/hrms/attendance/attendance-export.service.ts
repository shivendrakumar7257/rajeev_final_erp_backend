import ExcelJS from 'exceljs';

export interface AttendanceExportRow {
  employeeCode: string;
  employeeName: string;
  branchName: string;
  departmentName: string;
  designationName: string;
  dutyDate: string;
  shiftName: string;
  scheduledStart: string;
  scheduledEnd: string;
  actualCheckIn: string;
  actualCheckOut: string;
  grossHours: string;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  netWorkingHours: string;
  lateMinutes: number;
  earlyExitMinutes: number;
  extraWorkingMinutes: number;
  attendanceStatus: string;
  reviewStatus: string;
}

const EXPORT_HEADERS: Array<{ key: keyof AttendanceExportRow; header: string; width: number }> = [
  { key: 'employeeCode', header: 'Employee Code', width: 16 },
  { key: 'employeeName', header: 'Employee Name', width: 26 },
  { key: 'branchName', header: 'Branch', width: 22 },
  { key: 'departmentName', header: 'Department', width: 20 },
  { key: 'designationName', header: 'Designation', width: 20 },
  { key: 'dutyDate', header: 'Duty Date', width: 14 },
  { key: 'shiftName', header: 'Shift', width: 20 },
  { key: 'scheduledStart', header: 'Scheduled Start', width: 22 },
  { key: 'scheduledEnd', header: 'Scheduled End', width: 22 },
  { key: 'actualCheckIn', header: 'Actual Check-In', width: 22 },
  { key: 'actualCheckOut', header: 'Actual Check-Out', width: 22 },
  { key: 'grossHours', header: 'Gross Hours', width: 14 },
  { key: 'paidBreakMinutes', header: 'Paid Break (min)', width: 16 },
  { key: 'unpaidBreakMinutes', header: 'Unpaid Break (min)', width: 18 },
  { key: 'netWorkingHours', header: 'Net Working Hours', width: 18 },
  { key: 'lateMinutes', header: 'Late (min)', width: 12 },
  { key: 'earlyExitMinutes', header: 'Early Exit (min)', width: 16 },
  { key: 'extraWorkingMinutes', header: 'Extra Working (min)', width: 18 },
  { key: 'attendanceStatus', header: 'Classification', width: 16 },
  { key: 'reviewStatus', header: 'Review Status', width: 18 },
];

/**
 * Prevents spreadsheet formula injection (OWASP CSV Injection).
 * Prefixes values beginning with =, +, -, @, \t, or \r with a single apostrophe.
 */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function formatSecondsToHHMM(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function secondsToRoundedMinutes(seconds: number): number {
  return Math.floor(Math.max(0, seconds) / 60);
}

function escapeCsvField(value: string | number): string {
  const safe = sanitizeSpreadsheetCell(value);
  const str = String(safe);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildAttendanceCsvBuffer(rows: AttendanceExportRow[]): Buffer {
  const lines: string[] = [
    EXPORT_HEADERS.map((h) => escapeCsvField(h.header)).join(','),
  ];

  for (const row of rows) {
    lines.push(EXPORT_HEADERS.map((h) => escapeCsvField(row[h.key])).join(','));
  }

  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

export async function buildAttendanceXlsxBuffer(rows: AttendanceExportRow[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Rajeev Healthcare ERP';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Attendance Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = EXPORT_HEADERS.map((h) => ({
    header: h.header,
    key: h.key,
    width: h.width,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F4C81' },
  };

  for (const row of rows) {
    const sanitized: Record<string, string | number> = {};
    for (const col of EXPORT_HEADERS) {
      sanitized[col.key] = sanitizeSpreadsheetCell(row[col.key]);
    }
    sheet.addRow(sanitized);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
