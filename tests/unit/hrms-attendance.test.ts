import { describe, expect, it } from 'vitest';
import {
  calculateDailyAttendance,
  calculateEarlyExitSeconds,
  calculateLateSeconds,
  calculateSessionDurations,
} from '../../src/modules/hrms/attendance/attendance-calc.service.js';
import {
  buildAttendanceCsvBuffer,
  sanitizeSpreadsheetCell,
} from '../../src/modules/hrms/attendance/attendance-export.service.js';
import {
  calculateHaversineDistanceMeters,
  evaluateGeofence,
  evaluateOfficeNetworks,
  isIpInCidrOrEqual,
  isValidCidrOrIp,
} from '../../src/modules/hrms/attendance/geo-network.utils.js';
import {
  getDutyDateInTimezone,
  isValidSegmentOrderAndNonOverlapping,
  resolveLocalDateTimeToUtc,
} from '../../src/modules/hrms/attendance/timezone.utils.js';
import { createShiftBodySchema } from '../../src/modules/hrms/shifts/shift.validation.js';

describe('Phase 9 Unit Tests — Validation, Geo/Network, Timezone & Calculation Engine', () => {
  it('S009 Reject invalid start time format', () => {
    const res = createShiftBodySchema.safeParse({
      shiftName: 'Bad Start',
      shiftType: 'FIXED',
      branchIds: ['550e8400-e29b-41d4-a716-446655440000'],
      startTime: '25:99',
      endTime: '18:00',
    });
    expect(res.success).toBe(false);
  });

  it('S010 Reject invalid end time and zero-duration shift', () => {
    const res = createShiftBodySchema.safeParse({
      shiftName: 'Zero Dur',
      shiftType: 'FIXED',
      branchIds: ['550e8400-e29b-41d4-a716-446655440000'],
      startTime: '09:00',
      endTime: '09:00',
      endsNextDay: false,
    });
    expect(res.success).toBe(false);
  });

  it('S011 Reject invalid threshold configuration (half-day > full-day)', () => {
    const res = createShiftBodySchema.safeParse({
      shiftName: 'Bad Thresh',
      shiftType: 'FIXED',
      branchIds: ['550e8400-e29b-41d4-a716-446655440000'],
      startTime: '09:00',
      endTime: '18:00',
      minimumHalfDayMinutes: 500,
      minimumFullDayMinutes: 400,
    });
    expect(res.success).toBe(false);
  });

  it('S012 Reject overlapping split-shift segments', () => {
    const segCheck = isValidSegmentOrderAndNonOverlapping([
      { startTime: '09:00', endTime: '13:00', endsNextDay: false },
      { startTime: '12:30', endTime: '17:00', endsNextDay: false },
    ]);
    expect(segCheck.valid).toBe(false);
    expect(segCheck.reason).toContain('overlap');
  });

  it('S075 Validate IPv6 and CIDR matching accurately', () => {
    expect(isValidCidrOrIp('2001:db8::/32')).toBe(true);
    expect(isIpInCidrOrEqual('2001:db8:abcd::42', '2001:db8::/32')).toBe(true);
    expect(isIpInCidrOrEqual('2001:db9::1', '2001:db8::/32')).toBe(false);
    expect(isIpInCidrOrEqual('::ffff:192.168.10.25', '192.168.10.0/24')).toBe(true);
    expect(
      evaluateOfficeNetworks('10.20.30.40', [
        { label: 'HQ', cidrOrIp: '10.20.0.0/16', isActive: true },
      ]),
    ).toEqual({ passed: true, matchedLabel: 'HQ' });
  });

  it('S101 Verify exact gross working duration (09:10 to 18:30 = 33600s)', () => {
    const res = calculateSessionDurations({
      checkInAt: new Date('2026-12-29T03:40:00.000Z'), // 09:10 IST
      checkOutAt: new Date('2026-12-29T13:00:00.000Z'), // 18:30 IST
      breaks: [],
    });
    expect(res.grossSeconds).toBe(33600);
    expect(res.netWorkingSeconds).toBe(33600);
  });

  it('S102 Verify unpaid break deduction (33600s - 3600s = 30000s)', () => {
    const res = calculateSessionDurations({
      checkInAt: new Date('2026-12-29T03:40:00.000Z'),
      checkOutAt: new Date('2026-12-29T13:00:00.000Z'),
      breaks: [
        {
          startedAt: new Date('2026-12-29T07:30:00.000Z'),
          endedAt: new Date('2026-12-29T08:30:00.000Z'),
          isPaid: false,
          allowedSeconds: 3600,
        },
      ],
    });
    expect(res.grossSeconds).toBe(33600);
    expect(res.unpaidBreakSeconds).toBe(3600);
    expect(res.paidBreakSeconds).toBe(0);
    expect(res.netWorkingSeconds).toBe(30000);
  });

  it('S103 Verify paid break credit does not reduce net working seconds', () => {
    const res = calculateSessionDurations({
      checkInAt: new Date('2026-12-29T03:30:00.000Z'),
      checkOutAt: new Date('2026-12-29T11:30:00.000Z'), // 28800s
      breaks: [
        {
          startedAt: new Date('2026-12-29T06:00:00.000Z'),
          endedAt: new Date('2026-12-29T06:15:00.000Z'), // 900s paid
          isPaid: true,
          allowedSeconds: 900,
        },
      ],
    });
    expect(res.grossSeconds).toBe(28800);
    expect(res.paidBreakSeconds).toBe(900);
    expect(res.unpaidBreakSeconds).toBe(0);
    expect(res.netWorkingSeconds).toBe(28800);
  });

  it('S104 Prevent double break deductions (only actual unpaid break deducted, never scheduled default)', () => {
    const res = calculateDailyAttendance({
      dutyType: 'REGULAR',
      scheduledSegments: [
        {
          scheduledStartAt: new Date('2026-12-29T03:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T12:30:00.000Z'),
        },
      ],
      sessions: [
        {
          checkInAt: new Date('2026-12-29T03:30:00.000Z'),
          checkOutAt: new Date('2026-12-29T12:30:00.000Z'), // 32400s
          breaks: [
            {
              startedAt: new Date('2026-12-29T07:30:00.000Z'),
              endedAt: new Date('2026-12-29T08:00:00.000Z'), // actual 1800s
              isPaid: false,
              allowedSeconds: 3600,
            },
          ],
        },
      ],
      thresholds: {
        shiftType: 'FIXED',
        gracePeriodSeconds: 900,
        earlyExitToleranceSeconds: 600,
        requiredWorkingSeconds: 28800,
        minimumFullDaySeconds: 25200,
        minimumHalfDaySeconds: 14400,
        defaultBreakSeconds: 3600,
        breakPaid: false,
      },
      isDutyWindowEnded: true,
    });
    expect(res.unpaidBreakSeconds).toBe(1800);
    expect(res.netWorkingSeconds).toBe(30600);
  });

  it('S105 Verify extra working time (30000s - 28800s = 1200s)', () => {
    const res = calculateDailyAttendance({
      dutyType: 'REGULAR',
      scheduledSegments: [
        {
          scheduledStartAt: new Date('2026-12-29T03:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T12:30:00.000Z'),
        },
      ],
      sessions: [
        {
          checkInAt: new Date('2026-12-29T03:40:00.000Z'),
          checkOutAt: new Date('2026-12-29T13:00:00.000Z'),
          breaks: [
            {
              startedAt: new Date('2026-12-29T07:30:00.000Z'),
              endedAt: new Date('2026-12-29T08:30:00.000Z'),
              isPaid: false,
              allowedSeconds: 3600,
            },
          ],
        },
      ],
      thresholds: {
        shiftType: 'FIXED',
        gracePeriodSeconds: 900,
        earlyExitToleranceSeconds: 600,
        requiredWorkingSeconds: 28800,
        minimumFullDaySeconds: 25200,
        minimumHalfDaySeconds: 14400,
        defaultBreakSeconds: 3600,
        breakPaid: false,
      },
      isDutyWindowEnded: true,
    });
    expect(res.grossWorkingSeconds).toBe(33600);
    expect(res.unpaidBreakSeconds).toBe(3600);
    expect(res.netWorkingSeconds).toBe(30000);
    expect(res.extraWorkingSeconds).toBe(1200);
    expect(res.hasExtraWorkingTime).toBe(true);
    expect(res.attendanceStatus).toBe('PRESENT');
  });

  it('S106 Verify overnight attendance duration across midnight (22:00 to 06:00 next day)', () => {
    const start = resolveLocalDateTimeToUtc('2026-12-29', '22:00', 'Asia/Kolkata', 0);
    const end = resolveLocalDateTimeToUtc('2026-12-29', '06:00', 'Asia/Kolkata', 1);
    const res = calculateSessionDurations({
      checkInAt: new Date(start.getTime() - 5 * 60 * 1000), // 21:55
      checkOutAt: new Date(end.getTime() + 10 * 60 * 1000), // 06:10
      breaks: [],
    });
    expect(res.grossSeconds).toBe(8 * 3600 + 15 * 60); // 29700s
  });

  it('S107 Verify month boundary attendance (30 Nov 22:00 to 01 Dec 06:00)', () => {
    const start = resolveLocalDateTimeToUtc('2026-11-30', '22:00', 'Asia/Kolkata', 0);
    const end = resolveLocalDateTimeToUtc('2026-11-30', '06:00', 'Asia/Kolkata', 1);
    expect(getDutyDateInTimezone(start, 'Asia/Kolkata')).toBe('2026-11-30');
    expect(getDutyDateInTimezone(end, 'Asia/Kolkata')).toBe('2026-12-01');
    expect((end.getTime() - start.getTime()) / 1000).toBe(28800);
  });

  it('S108 Verify year boundary attendance (31 Dec 22:00 to 01 Jan 06:00)', () => {
    const start = resolveLocalDateTimeToUtc('2026-12-31', '22:00', 'Asia/Kolkata', 0);
    const end = resolveLocalDateTimeToUtc('2026-12-31', '06:00', 'Asia/Kolkata', 1);
    expect(getDutyDateInTimezone(start, 'Asia/Kolkata')).toBe('2026-12-31');
    expect(getDutyDateInTimezone(end, 'Asia/Kolkata')).toBe('2027-01-01');
    expect((end.getTime() - start.getTime()) / 1000).toBe(28800);
  });

  it('S109 Verify leap year calculation (28 Feb 2028 to 29 Feb 2028)', () => {
    const start = resolveLocalDateTimeToUtc('2028-02-28', '22:00', 'UTC', 0);
    const end = resolveLocalDateTimeToUtc('2028-02-28', '06:00', 'UTC', 1);
    expect(getDutyDateInTimezone(end, 'UTC')).toBe('2028-02-29');
    expect((end.getTime() - start.getTime()) / 1000).toBe(28800);
  });

  it('S110 Verify split shift aggregation (09:00-13:00 + 17:00-21:00 = 28800s)', () => {
    const res = calculateDailyAttendance({
      dutyType: 'REGULAR',
      scheduledSegments: [
        {
          scheduledStartAt: new Date('2026-12-29T03:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T07:30:00.000Z'),
        },
        {
          scheduledStartAt: new Date('2026-12-29T11:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T15:30:00.000Z'),
        },
      ],
      sessions: [
        {
          checkInAt: new Date('2026-12-29T03:30:00.000Z'),
          checkOutAt: new Date('2026-12-29T07:30:00.000Z'),
          breaks: [],
        },
        {
          checkInAt: new Date('2026-12-29T11:30:00.000Z'),
          checkOutAt: new Date('2026-12-29T15:30:00.000Z'),
          breaks: [],
        },
      ],
      thresholds: {
        shiftType: 'SPLIT',
        gracePeriodSeconds: 0,
        earlyExitToleranceSeconds: 0,
        requiredWorkingSeconds: 28800,
        minimumFullDaySeconds: 25200,
        minimumHalfDaySeconds: 14400,
        defaultBreakSeconds: 0,
        breakPaid: false,
      },
      isDutyWindowEnded: true,
    });
    expect(res.grossWorkingSeconds).toBe(28800);
    expect(res.netWorkingSeconds).toBe(28800);
    expect(res.attendanceStatus).toBe('PRESENT');
  });

  it('S111 Verify no credit for 4-hour split-shift off-duty gap', () => {
    const res = calculateDailyAttendance({
      dutyType: 'REGULAR',
      scheduledSegments: [
        {
          scheduledStartAt: new Date('2026-12-29T03:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T07:30:00.000Z'),
        },
        {
          scheduledStartAt: new Date('2026-12-29T11:30:00.000Z'),
          scheduledEndAt: new Date('2026-12-29T15:30:00.000Z'),
        },
      ],
      sessions: [
        {
          checkInAt: new Date('2026-12-29T03:30:00.000Z'),
          checkOutAt: new Date('2026-12-29T07:30:00.000Z'), // 14400s only
          breaks: [],
        },
        {
          checkInAt: new Date('2026-12-29T11:30:00.000Z'),
          checkOutAt: new Date('2026-12-29T15:30:00.000Z'), // 14400s only
          breaks: [],
        },
      ],
      thresholds: {
        shiftType: 'SPLIT',
        gracePeriodSeconds: 0,
        earlyExitToleranceSeconds: 0,
        requiredWorkingSeconds: 28800,
        minimumFullDaySeconds: 25200,
        minimumHalfDaySeconds: 14400,
        defaultBreakSeconds: 0,
        breakPaid: false,
      },
      isDutyWindowEnded: true,
    });
    // Span is 12h (43200s), credited MUST be 8h (28800s), NOT 12h
    expect(res.grossWorkingSeconds).toBe(28800);
    expect(res.grossWorkingSeconds).not.toBe(43200);
  });

  it('S112 Verify flexible shift ignores rigid late/early flags', () => {
    const late = calculateLateSeconds({
      shiftType: 'FLEXIBLE',
      scheduledStartAt: new Date('2026-12-29T03:30:00.000Z'),
      checkInAt: new Date('2026-12-29T06:30:00.000Z'),
      gracePeriodSeconds: 0,
    });
    const early = calculateEarlyExitSeconds({
      shiftType: 'FLEXIBLE',
      scheduledEndAt: new Date('2026-12-29T12:30:00.000Z'),
      checkOutAt: new Date('2026-12-29T11:00:00.000Z'),
      earlyExitToleranceSeconds: 0,
    });
    expect(late).toEqual({ lateSeconds: 0, isLate: false });
    expect(early).toEqual({ earlyExitSeconds: 0, isEarlyExit: false });
  });

  it('S113 Verify IANA timezone date resolution (Asia/Kolkata vs America/New_York)', () => {
    const utc = new Date('2026-12-29T20:00:00.000Z');
    expect(getDutyDateInTimezone(utc, 'Asia/Kolkata')).toBe('2026-12-30');
    expect(getDutyDateInTimezone(utc, 'America/New_York')).toBe('2026-12-29');
  });

  it('S139 Verify spreadsheet formula injection protection', () => {
    expect(sanitizeSpreadsheetCell('=CMD|"/c calc"!A0')).toBe("'=CMD|\"/c calc\"!A0");
    expect(sanitizeSpreadsheetCell('+1+1')).toBe("'+1+1");
    expect(sanitizeSpreadsheetCell('-10')).toBe("'-10");
    expect(sanitizeSpreadsheetCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    const csv = buildAttendanceCsvBuffer([
      {
        employeeCode: 'EMP-0001',
        employeeName: '=1+1',
        branchName: 'Main',
        departmentName: 'OPD',
        designationName: 'Nurse',
        dutyDate: '2026-12-29',
        shiftName: 'General',
        scheduledStart: '',
        scheduledEnd: '',
        actualCheckIn: '',
        actualCheckOut: '',
        grossHours: '08:00',
        paidBreakMinutes: 0,
        unpaidBreakMinutes: 0,
        netWorkingHours: '08:00',
        lateMinutes: 0,
        earlyExitMinutes: 0,
        extraWorkingMinutes: 0,
        attendanceStatus: 'PRESENT',
        reviewStatus: 'CLEAR',
      },
    ]).toString('utf8');
    expect(csv).toContain("'=1+1");
  });

  it('Geo helper validates Haversine accuracy and multiple locations', () => {
    const d = calculateHaversineDistanceMeters(23.3441, 85.3096, 23.3441, 85.3096);
    expect(d).toBe(0);
    const far = calculateHaversineDistanceMeters(23.3441, 85.3096, 23.3541, 85.3096);
    expect(far).toBeGreaterThan(1000);
    expect(far).toBeLessThan(1200);
    const res = evaluateGeofence(23.3441, 85.3096, 10, [
      { id: 'loc1', locationName: 'Gate A', latitude: 23.3441, longitude: 85.3096, allowedRadiusMeters: 50 },
    ]);
    expect(res.passed).toBe(true);
    expect(res.matchedLocationId).toBe('loc1');
  });
});
