import { describe, expect, it } from 'vitest';
import {
  MODULE_NAME_MAX_LENGTH,
  MODULE_NAME_MIN_LENGTH,
  createErpModuleBodySchema,
  listErpModulesQuerySchema,
  normalizeModuleName,
} from '../../src/modules/erp-modules/erp-module.validation.js';

describe('ERP Module Management Unit Tests', () => {
  describe('normalizeModuleName', () => {
    it('trims surrounding whitespace and collapses consecutive internal spaces', () => {
      expect(normalizeModuleName('   Doctor    Management   ')).toBe('Doctor Management');
      expect(normalizeModuleName('HRMS')).toBe('HRMS');
      expect(normalizeModuleName('  A   B   C  ')).toBe('A B C');
    });
  });

  describe('createErpModuleBodySchema', () => {
    it('accepts a valid module name and normalizes whitespace', () => {
      const parsed = createErpModuleBodySchema.parse({
        moduleName: '   Doctor   Management   ',
      });
      expect(parsed).toEqual({ moduleName: 'Doctor Management' });
    });

    it('supports meaningful Unicode names and standard punctuation', () => {
      const unicodeName = 'चिकित्सा प्रबंधन (OPD & IPD) - A/B';
      const parsed = createErpModuleBodySchema.parse({ moduleName: unicodeName });
      expect(parsed).toEqual({ moduleName: unicodeName });
    });

    it('accepts boundary lengths after normalization', () => {
      const minName = '  AB  ';
      expect(createErpModuleBodySchema.parse({ moduleName: minName })).toEqual({
        moduleName: 'AB',
      });
      expect(MODULE_NAME_MIN_LENGTH).toBe(2);

      const maxName = `  ${'A'.repeat(MODULE_NAME_MAX_LENGTH)}  `;
      expect(createErpModuleBodySchema.parse({ moduleName: maxName })).toEqual({
        moduleName: 'A'.repeat(MODULE_NAME_MAX_LENGTH),
      });
    });

    it('rejects missing moduleName', () => {
      const result = createErpModuleBodySchema.safeParse({});
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe('Module name is required');
      }
    });

    it('rejects empty moduleName', () => {
      const result = createErpModuleBodySchema.safeParse({ moduleName: '' });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe('Module name cannot be empty');
      }
    });

    it('rejects whitespace-only moduleName', () => {
      const result = createErpModuleBodySchema.safeParse({ moduleName: '     ' });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe('Module name cannot be empty');
      }
    });

    it('rejects moduleName shorter than minimum length after normalization', () => {
      const result = createErpModuleBodySchema.safeParse({ moduleName: '  A  ' });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe('Module name must be at least 2 characters long');
      }
    });

    it('rejects moduleName exceeding maximum length', () => {
      const result = createErpModuleBodySchema.safeParse({
        moduleName: 'M'.repeat(MODULE_NAME_MAX_LENGTH + 1),
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe('Module name must not exceed 100 characters');
      }
    });

    it('rejects non-string moduleName values', () => {
      for (const value of [123, null, true, false, [], {}]) {
        const result = createErpModuleBodySchema.safeParse({ moduleName: value });
        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0]?.message).toBe('Module name must be a string');
        }
      }
    });

    it('rejects invalid control characters', () => {
      for (const value of ['Doctor\x00Management', 'Doctor\nManagement', 'Doctor\tManagement', 'Lab\x7F']) {
        const result = createErpModuleBodySchema.safeParse({ moduleName: value });
        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0]?.message).toBe(
            'Module name contains invalid control characters',
          );
        }
      }
    });

    it('rejects unexpected request body fields including organizationId and createdBy', () => {
      const resultUnexpected = createErpModuleBodySchema.safeParse({
        moduleName: 'Doctor Management',
        moduleCode: 'DOC',
        description: 'Unexpected field',
      });
      expect(resultUnexpected.success).toBe(false);

      const resultOrg = createErpModuleBodySchema.safeParse({
        moduleName: 'Doctor Management',
        organizationId: '11111111-2222-4333-8444-555555555555',
      });
      expect(resultOrg.success).toBe(false);

      const resultCreatedBy = createErpModuleBodySchema.safeParse({
        moduleName: 'Doctor Management',
        createdBy: '11111111-2222-4333-8444-555555555555',
      });
      expect(resultCreatedBy.success).toBe(false);
    });
  });

  describe('listErpModulesQuerySchema', () => {
    it('accepts empty query and normalizes optional search', () => {
      expect(listErpModulesQuerySchema.parse({})).toEqual({ search: undefined });
      expect(listErpModulesQuerySchema.parse({ search: '   ' })).toEqual({ search: undefined });
      expect(listErpModulesQuerySchema.parse({ search: '  Doctor   Mgmt  ' })).toEqual({
        search: 'Doctor Mgmt',
      });
    });

    it('rejects search exceeding maximum length', () => {
      const result = listErpModulesQuerySchema.safeParse({
        search: 's'.repeat(MODULE_NAME_MAX_LENGTH + 1),
      });
      expect(result.success).toBe(false);
    });
  });
});
