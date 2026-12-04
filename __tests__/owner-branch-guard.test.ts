import { describe, expect, it } from 'vitest';
import {
  buildAddMixedOwnerBranchError,
  buildMixedOwnerBranchError,
  normalizeBranchCode,
  resolveEffectiveOwnerBranchCode,
  validateSameOwnerBranch,
} from '@/lib/job-owner-branch';

describe('lib/job-owner-branch', () => {
  it('normalizes branch codes consistently', () => {
    expect(normalizeBranchCode(' gi01 ')).toBe('GI01');
    expect(normalizeBranchCode('')).toBeNull();
    expect(normalizeBranchCode('   ')).toBeNull();
    expect(normalizeBranchCode(null)).toBeNull();
    expect(normalizeBranchCode(undefined)).toBeNull();
  });

  it('resolves owner branch code with priority: d365SiteId > ownerBranchCode > currentBranchCode > fallbackBranchCode', () => {
    expect(
      resolveEffectiveOwnerBranchCode({
        d365SiteId: 'gi01',
        ownerBranchCode: 'GI02',
        currentBranchCode: 'GI',
        fallbackBranchCode: 'GI03',
      })
    ).toBe('GI01');

    expect(
      resolveEffectiveOwnerBranchCode({
        d365SiteId: null,
        ownerBranchCode: 'gi02',
        currentBranchCode: 'GI',
        fallbackBranchCode: 'GI03',
      })
    ).toBe('GI02');

    expect(
      resolveEffectiveOwnerBranchCode({
        d365SiteId: '',
        currentBranchCode: 'gi',
        fallbackBranchCode: 'GI03',
      })
    ).toBe('GI');

    // รถลูกค้า Service นอกสต็อกที่ยังไม่มีข้อมูลใน DB → fallback ไปสาขาที่สั่งงาน
    expect(
      resolveEffectiveOwnerBranchCode({
        d365SiteId: null,
        currentBranchCode: null,
        fallbackBranchCode: 'gi',
      })
    ).toBe('GI');
  });

  it('allows multiple parked cars at branch GI when all belong to the same owner branch GI01', () => {
    const res = validateSameOwnerBranch([
      { vin: 'VIN1', d365SiteId: 'GI01', currentBranchCode: 'GI', fallbackBranchCode: 'GI' },
      { vin: 'VIN2', d365SiteId: 'gi01 ', currentBranchCode: 'GI', fallbackBranchCode: 'GI' },
    ]);
    expect(res).toEqual({
      valid: true,
      ownerBranchCode: 'GI01',
      ownerBranchCodes: ['GI01'],
    });
  });

  it('blocks mixing cars parked at GI whose original owner branches differ (GI01 vs GI02)', () => {
    const res = validateSameOwnerBranch([
      { vin: 'VIN1', d365SiteId: 'GI01', currentBranchCode: 'GI', fallbackBranchCode: 'GI' },
      { vin: 'VIN2', d365SiteId: 'GI02', currentBranchCode: 'GI', fallbackBranchCode: 'GI' },
    ]);
    expect(res.valid).toBe(false);
    expect(res.ownerBranchCode).toBeNull();
    expect(res.ownerBranchCodes).toEqual(['GI01', 'GI02']);
    expect(buildMixedOwnerBranchError('CAR_WASH', res.ownerBranchCodes)).toContain('(GI01, GI02)');
    expect(buildMixedOwnerBranchError('CAR_WASH', res.ownerBranchCodes)).toContain('สั่งล้างรถ');
  });

  it('allows mixing a D365 stock car (d365SiteId=GI01) and a manual/service car at GI01 (no false UUID mismatch)', () => {
    const res = validateSameOwnerBranch([
      { vin: 'VIN-STOCK', d365SiteId: 'GI01', currentBranchCode: 'GI01', fallbackBranchCode: 'GI01' },
      { vin: 'SVC-CAR-1', d365SiteId: null, currentBranchCode: null, fallbackBranchCode: 'GI01' },
    ]);
    expect(res).toEqual({
      valid: true,
      ownerBranchCode: 'GI01',
      ownerBranchCodes: ['GI01'],
    });
  });

  it('blocks mixing a custom service car at GI with a stock car owned by GI01', () => {
    const res = validateSameOwnerBranch([
      { vin: 'SVC-CAR-1', d365SiteId: null, currentBranchCode: null, fallbackBranchCode: 'GI' },
      { vin: 'VIN-GI01', d365SiteId: 'GI01', currentBranchCode: 'GI', fallbackBranchCode: 'GI' },
    ]);
    expect(res.valid).toBe(false);
    expect(res.ownerBranchCodes).toEqual(['GI', 'GI01']);
  });

  it('blocks adding a GI02 vehicle into an existing GI01 job', () => {
    const existing = [
      { vin: 'VIN-1', d365SiteId: 'GI01', currentBranchCode: 'GI', fallbackBranchCode: 'GI' },
    ];
    const incoming = [
      { vin: 'VIN-2', d365SiteId: 'GI02', currentBranchCode: 'GI', fallbackBranchCode: 'GI' },
    ];
    const existingCheck = validateSameOwnerBranch(existing);
    const combinedCheck = validateSameOwnerBranch([...existing, ...incoming]);

    expect(existingCheck.ownerBranchCode).toBe('GI01');
    expect(combinedCheck.valid).toBe(false);
    expect(combinedCheck.ownerBranchCodes).toEqual(['GI01', 'GI02']);

    const msg = buildAddMixedOwnerBranchError(
      existingCheck.ownerBranchCode,
      combinedCheck.ownerBranchCodes
    );
    expect(msg).toContain('GI01');
    expect(msg).toContain('(GI01, GI02)');
  });
});
