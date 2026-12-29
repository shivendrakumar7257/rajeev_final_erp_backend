import { describe, expect, it } from 'vitest';
import {
  generatePhase14Code,
  sanitizeRichText,
} from '../../src/modules/hrms/phase14/phase14.helpers.js';
import { sanitizeSpreadsheetCell } from '../../src/modules/hrms/attendance/attendance-export.service.js';

describe('Phase 14 Unit — Helpers, Sanitization & Code Generation', () => {
  it('P14-U01: generates unique TRN, CERT, ANN, DSC, NTC codes', () => {
    expect(generatePhase14Code('TRN')).toMatch(/^TRN-\d{8}-[0-9A-F]{6}$/);
    expect(generatePhase14Code('CERT')).toMatch(/^CERT-\d{8}-[0-9A-F]{6}$/);
    expect(generatePhase14Code('ANN')).toMatch(/^ANN-\d{8}-[0-9A-F]{6}$/);
    expect(generatePhase14Code('DSC')).toMatch(/^DSC-\d{8}-[0-9A-F]{6}$/);
    expect(generatePhase14Code('NTC')).toMatch(/^NTC-\d{8}-[0-9A-F]{6}$/);
  });

  it('P14-U02: strips script tags from announcement rich text', () => {
    expect(sanitizeRichText('<p>Hello</p><script>alert(1)</script>')).toBe('<p>Hello</p>');
  });

  it('P14-U03: strips iframe and style tags from announcement rich text', () => {
    expect(sanitizeRichText('Hi<iframe src="http://x"></iframe><style>body{}</style>!')).toBe('Hi!');
  });

  it('P14-U04: strips inline event handlers and javascript: URIs', () => {
    expect(sanitizeRichText('<a href="javascript:alert(1)" onclick="steal()">link</a>')).not.toContain('onclick');
    expect(sanitizeRichText('<a href="javascript:alert(1)">link</a>')).not.toContain('javascript:');
  });

  it('P14-U05: preserves harmless announcement prose', () => {
    expect(sanitizeRichText('Annual safety drill on Friday at 10:00 AM.')).toBe(
      'Annual safety drill on Friday at 10:00 AM.',
    );
  });

  it('P14-U06: neutralizes Excel formula injection in asset exports', () => {
    expect(String(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0')).startsWith("'")).toBe(true);
    expect(String(sanitizeSpreadsheetCell('+1+1')).startsWith("'")).toBe(true);
    expect(String(sanitizeSpreadsheetCell('-1+1')).startsWith("'")).toBe(true);
    expect(String(sanitizeSpreadsheetCell('@SUM(A1:A2)')).startsWith("'")).toBe(true);
    expect(sanitizeSpreadsheetCell('AST-000001')).toBe('AST-000001');
  });

  it('P14-U07: generates non-colliding sequential codes across rapid calls', () => {
    const set = new Set<string>();
    for (let i = 0; i < 50; i++) set.add(generatePhase14Code('ANN'));
    expect(set.size).toBe(50);
  });

  it('P14-U08: sanitizes multi-line script blocks safely', () => {
    const clean = sanitizeRichText('Notice\n<SCRIPT type="text/javascript">\nfetch("evil")\n</SCRIPT>\nEnd');
    expect(clean.toLowerCase()).not.toContain('<script');
    expect(clean).toContain('Notice');
    expect(clean).toContain('End');
  });

  it('P14-U09: strips onload / onerror attributes case-insensitively', () => {
    const clean = sanitizeRichText('<img src="x" ONERROR=alert(1) />');
    expect(clean.toLowerCase()).not.toContain('onerror');
  });

  it('P14-U10: trims surrounding whitespace after sanitization', () => {
    expect(sanitizeRichText('   <script>x</script>  Hello  ')).toBe('Hello');
  });

  it('P14-U11: preserves numeric values untouched in Excel sanitization', () => {
    expect(sanitizeSpreadsheetCell(42500)).toBe(42500);
  });

  it('P14-U12: neutralizes tab/newline-prefixed formula payloads', () => {
    expect(String(sanitizeSpreadsheetCell('\t=1+1')).startsWith("'")).toBe(true);
    expect(String(sanitizeSpreadsheetCell('\r=1+1')).startsWith("'")).toBe(true);
  });

  it('P14-U13: preserves clean multiline announcement text', () => {
    expect(sanitizeRichText('Line 1\nLine 2')).toBe('Line 1\nLine 2');
  });

  it('P14-U14: strips mixed-case javascript protocol payloads', () => {
    expect(sanitizeRichText('<a href="JaVaScRiPt:void(0)">click</a>')).not.toMatch(/javascript:/i);
  });

  it('P14-U15: strips multiple script blocks in a single payload', () => {
    expect(sanitizeRichText('<script>a()</script>Safe<script>b()</script>')).toBe('Safe');
  });

  it('P14-U16: strips onclick with single quotes', () => {
    expect(sanitizeRichText("<b onclick='bad()'>Hi</b>")).not.toContain('onclick');
  });

  it('P14-U17: strips onmouseover without quotes', () => {
    expect(sanitizeRichText('<div onmouseover=bad()>Hi</div>')).not.toContain('onmouseover');
  });

  it('P14-U18: generates distinct AST/TRN/CERT/ANN prefixes', () => {
    const prefixes = ['TRN', 'CERT', 'ANN', 'DSC', 'NTC'];
    const codes = prefixes.map((p) => generatePhase14Code(p));
    for (let i = 0; i < prefixes.length; i++) {
      expect(codes[i]!.startsWith(`${prefixes[i]}-`)).toBe(true);
    }
  });

  it('P14-U19: preserves empty string cleanly in sanitizeRichText', () => {
    expect(sanitizeRichText('   ')).toBe('');
  });

  it('P14-U20: handles iframe with attributes safely', () => {
    expect(sanitizeRichText('A<iframe width="10" src="https://evil.test">x</iframe>B')).toBe('AB');
  });

  it('P14-U21: handles style tags with CSS rules safely', () => {
    expect(sanitizeRichText('<style>body{display:none}</style>Visible')).toBe('Visible');
  });

  it('P14-U22: handles normal punctuation in asset names', () => {
    expect(sanitizeSpreadsheetCell('Dell Latitude 5440 (16GB)')).toBe('Dell Latitude 5440 (16GB)');
  });

  it('P14-U23: handles empty string in spreadsheet sanitizer', () => {
    expect(sanitizeSpreadsheetCell('')).toBe('');
  });

  it('P14-U24: handles zero in spreadsheet sanitizer', () => {
    expect(sanitizeSpreadsheetCell(0)).toBe(0);
  });

  it('P14-U25: generates uppercase hex suffix in Phase 14 codes', () => {
    expect(generatePhase14Code('DSC')).toMatch(/^DSC-\d{8}-[0-9A-F]{6}$/);
  });
});
