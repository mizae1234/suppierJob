import { describe, expect, it } from 'vitest';
import {
  canViewJob,
  canMutateJob,
  assertCanMutateJob,
  type JobScope,
} from '@/lib/job-access';
import type { SessionUser } from '@/lib/session';

function makeUser(overrides: Partial<SessionUser>): SessionUser {
  return {
    id: 'user-1',
    username: 'tester',
    displayName: 'Test User',
    firstName: null,
    lastName: null,
    position: null,
    phone: null,
    role: 'ADMIN',
    companyId: 'comp-gi',
    companyCode: 'GI',
    branchId: 'br-gi01',
    branchName: 'Branch GI01',
    branchCode: 'GI01',
    supplierId: null,
    supplierName: null,
    ...overrides,
  };
}

const baseJob: JobScope = {
  companyId: 'comp-gi',
  branchId: 'br-gi01',
  pickupBranchId: 'br-gi01',
  destBranchId: 'br-gi02',
  pickupBranch: { companyId: 'comp-gi' },
  destBranch: { companyId: 'comp-gi' },
  requestedById: 'user-creator',
  supplierId: 'sup-1',
};

describe('job-access: canViewJob / canMutateJob / assertCanMutateJob', () => {
  describe('MASTER', () => {
    it('เข้าถึงและแก้ไขงานได้ทุกบริษัท ทุกสาขา', () => {
      const master = makeUser({ role: 'MASTER', companyId: null, branchId: null });
      expect(canViewJob(master, baseJob)).toBe(true);
      expect(canMutateJob(master, baseJob)).toBe(true);
      expect(assertCanMutateJob(master, baseJob)).toBeNull();
    });
  });

  describe('GM', () => {
    it('เข้าถึงงานในบริษัทตนเองได้', () => {
      const gmGi = makeUser({ role: 'GM', companyId: 'comp-gi', branchId: null });
      expect(canViewJob(gmGi, baseJob)).toBe(true);
      expect(canMutateJob(gmGi, baseJob)).toBe(true);
      expect(assertCanMutateJob(gmGi, baseJob)).toBeNull();
    });

    it('ป้องกัน Cross-Company IDOR: GM บริษัท EV7 ห้ามดูหรือแก้ไขงานของบริษัท GI ที่ไม่เกี่ยวข้อง', () => {
      const gmEv7 = makeUser({
        role: 'GM',
        companyId: 'comp-ev7',
        companyCode: 'EV7',
        branchId: null,
      });
      expect(canViewJob(gmEv7, baseJob)).toBe(false);
      expect(canMutateJob(gmEv7, baseJob)).toBe(false);
      const res = assertCanMutateJob(gmEv7, baseJob);
      expect(res?.status).toBe(403);
    });

    it('อนุญาตงานสไลด์ข้ามบริษัทหากสาขาต้นทางหรือปลายทางสังกัดบริษัทของ GM', () => {
      const gmEv7 = makeUser({
        role: 'GM',
        companyId: 'comp-ev7',
        companyCode: 'EV7',
        branchId: null,
      });

      const crossDestJob: JobScope = {
        ...baseJob,
        destBranchId: 'br-ev7',
        destBranch: { companyId: 'comp-ev7' },
      };
      expect(canViewJob(gmEv7, crossDestJob)).toBe(true);
      expect(canMutateJob(gmEv7, crossDestJob)).toBe(true);

      const crossPickupJob: JobScope = {
        ...baseJob,
        pickupBranchId: 'br-ev7',
        pickupBranchCompanyId: 'comp-ev7',
        pickupBranch: null,
      };
      expect(canViewJob(gmEv7, crossPickupJob)).toBe(true);
    });

    it('GM ที่ไม่ผูก companyId เข้าถึงได้ทั้งหมด', () => {
      const globalGm = makeUser({ role: 'GM', companyId: null, branchId: null });
      expect(canViewJob(globalGm, baseJob)).toBe(true);
    });

    it('Multi-Branch GM: เข้าถึงได้เฉพาะสาขาที่ดูแลรับผิดชอบ (ห้ามดู/แก้งานสาขาอื่นในบริษัทเดียวกัน)', () => {
      const multiBranchGm = makeUser({
        id: 'gm-mahachai-salaya',
        role: 'GM',
        companyId: 'comp-gi',
        branchId: null,
        managedBranchIds: ['br-gi07', 'br-gi08'],
      });

      // งานของสาขา GI01 -> GI02 (บริษัท GI เหมือนกัน แต่ไม่อยู่ในสาขาที่ดูแล) → ห้ามเข้าถึง
      expect(canViewJob(multiBranchGm, baseJob)).toBe(false);
      expect(canMutateJob(multiBranchGm, baseJob)).toBe(false);
      const denied = assertCanMutateJob(multiBranchGm, baseJob);
      expect(denied?.status).toBe(403);

      // งานที่เกี่ยวข้องกับสาขาใดสาขาหนึ่งที่ดูแล (GI07 หรือ GI08) → เข้าถึงได้
      expect(
        canViewJob(multiBranchGm, { ...baseJob, branchId: 'br-gi07', pickupBranchId: 'br-gi07' })
      ).toBe(true);
      expect(
        canViewJob(multiBranchGm, { ...baseJob, destBranchId: 'br-gi08' })
      ).toBe(true);
    });
  });

  describe('ADMIN (แอดมินสาขา)', () => {
    it('เข้าถึงได้เมื่อเป็นสาขาเจ้าของงาน / สาขาต้นทาง / สาขาปลายทาง / ผู้สั่งงาน', () => {
      // เจ้าของ/ต้นทาง
      expect(canViewJob(makeUser({ role: 'ADMIN', branchId: 'br-gi01' }), baseJob)).toBe(true);
      // ปลายทาง
      expect(canViewJob(makeUser({ role: 'ADMIN', branchId: 'br-gi02' }), baseJob)).toBe(true);
      // ต้นทางแยกจาก branchId (owner)
      const slideJob: JobScope = {
        ...baseJob,
        branchId: 'br-owner',
        pickupBranchId: 'br-pickup',
        destBranchId: 'br-dest',
      };
      expect(canViewJob(makeUser({ role: 'ADMIN', branchId: 'br-pickup' }), slideJob)).toBe(true);
      // ผู้สั่งงานเอง
      expect(
        canViewJob(
          makeUser({ id: 'user-creator', role: 'ADMIN', branchId: 'br-other' }),
          baseJob
        )
      ).toBe(true);
    });

    it('ห้ามสาขาอื่นที่ไม่เกี่ยวข้องดูหรือแก้ไข (403)', () => {
      const otherBranch = makeUser({
        id: 'user-other',
        role: 'ADMIN',
        companyId: 'comp-gi',
        branchId: 'br-gi09',
      });
      expect(canViewJob(otherBranch, baseJob)).toBe(false);
      expect(canMutateJob(otherBranch, baseJob)).toBe(false);
      const res = assertCanMutateJob(otherBranch, baseJob);
      expect(res?.status).toBe(403);
    });

    it('กรณีผู้ใช้ ADMIN (แอดมินสาขา) ไม่มี branchId: ตรวจด้วย companyId แทน (ไม่มี companyId → false)', () => {
      const sameCompany = makeUser({ role: 'ADMIN', branchId: null, companyId: 'comp-gi' });
      const diffCompany = makeUser({ role: 'ADMIN', branchId: null, companyId: 'comp-ev7' });
      const noCompany = makeUser({ role: 'ADMIN', branchId: null, companyId: null });

      expect(canViewJob(sameCompany, baseJob)).toBe(true);
      expect(canViewJob(diffCompany, baseJob)).toBe(false);
      expect(canViewJob(noCompany, baseJob)).toBe(false);
    });
  });

  describe('SUPPLIER', () => {
    it('เข้าถึงและแก้ไขได้เฉพาะงานที่ตรงกับ supplierId ของตนเท่านั้น', () => {
      const ownSupplier = makeUser({
        role: 'SUPPLIER',
        companyId: null,
        branchId: null,
        supplierId: 'sup-1',
      });
      const otherSupplier = makeUser({
        role: 'SUPPLIER',
        companyId: null,
        branchId: null,
        supplierId: 'sup-2',
      });
      const unboundSupplier = makeUser({
        role: 'SUPPLIER',
        companyId: null,
        branchId: null,
        supplierId: null,
      });

      expect(canViewJob(ownSupplier, baseJob)).toBe(true);
      expect(canMutateJob(ownSupplier, baseJob)).toBe(true);
      expect(assertCanMutateJob(ownSupplier, baseJob)).toBeNull();

      expect(canViewJob(otherSupplier, baseJob)).toBe(false);
      expect(assertCanMutateJob(otherSupplier, baseJob)?.status).toBe(403);

      expect(canViewJob(unboundSupplier, baseJob)).toBe(false);
    });
  });
});
