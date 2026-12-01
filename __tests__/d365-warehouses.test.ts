import { describe, expect, it } from 'vitest';
import {
  resolveJobDestWarehouse,
  getBranchCodeFromD365Warehouse,
  sortWarehouseOptionsForBranch,
  normalizeWarehouseId,
  isValidWarehouseId,
} from '@/lib/d365/warehouses';
import { normalizeD365WarehouseRows } from '@/lib/d365/warehouse-sync';

describe('d365/warehouses', () => {
  describe('resolveJobDestWarehouse', () => {
    it('ใช้ destWarehouseId ที่ผู้สั่งงานระบุก่อนเสมอ (พร้อม trim)', () => {
      expect(
        resolveJobDestWarehouse({
          destWarehouseId: ' WH-201 ',
          destBranch: { code: 'BR02', defaultWarehouseId: 'WH-200' },
        })
      ).toBe('WH-201');
    });

    it('หากไม่มี destWarehouseId (ใบงานเก่า) ให้ fallback เป็น defaultWarehouseId จาก DB ของสาขาปลายทาง', () => {
      expect(
        resolveJobDestWarehouse({
          destWarehouseId: null,
          destBranch: { code: 'BR01', defaultWarehouseId: 'WH-100' },
        })
      ).toBe('WH-100');

      expect(
        resolveJobDestWarehouse({
          destWarehouseId: '   ',
          destBranch: { code: 'BR02', defaultWarehouseId: ' WH-200 ' },
        })
      ).toBe('WH-200');
    });

    it('คืน null เมื่อไม่พบทั้ง destWarehouseId และ defaultWarehouseId ของสาขา', () => {
      expect(resolveJobDestWarehouse({ destWarehouseId: null, destBranch: null })).toBeNull();
      expect(resolveJobDestWarehouse({ destBranch: { code: 'BR99', defaultWarehouseId: null } })).toBeNull();
    });
  });

  describe('getBranchCodeFromD365Warehouse', () => {
    const showroomMap = new Map<string, string>([
      ['WH-100', 'BR01'],
      ['WH-200', 'BR02'],
      ['WH-201', 'BR02'],
    ]);

    it('แปลงคลังโชว์รูมเป็นรหัสสาขาจาก showroomMap ที่โหลดจาก DB ได้ถูกต้อง', () => {
      expect(getBranchCodeFromD365Warehouse('WH-100', showroomMap)).toBe('BR01');
      expect(getBranchCodeFromD365Warehouse(' WH-200 ', showroomMap)).toBe('BR02');
      expect(getBranchCodeFromD365Warehouse('WH-201', showroomMap)).toBe('BR02');
    });

    it('รองรับ showroomMap แบบ Record<string, string>', () => {
      expect(getBranchCodeFromD365Warehouse('WH-100', { 'WH-100': 'BR01' })).toBe('BR01');
    });

    it('คืน null สำหรับค่าว่าง, ไม่มี map หรือคลังที่ไม่รู้จัก', () => {
      expect(getBranchCodeFromD365Warehouse(null, showroomMap)).toBeNull();
      expect(getBranchCodeFromD365Warehouse('', showroomMap)).toBeNull();
      expect(getBranchCodeFromD365Warehouse('WH-999', showroomMap)).toBeNull();
      expect(getBranchCodeFromD365Warehouse('WH-100', null)).toBeNull();
    });
  });

  describe('sortWarehouseOptionsForBranch', () => {
    it('กรองเฉพาะคลังของสาขานั้นตาม showroomBranchCode / isPrimary และเรียงคลังหลักขึ้นก่อน', () => {
      const items = [
        { warehouseId: 'WH-100', warehouseName: 'Branch 1 Main', dataAreaId: 'BR01', showroomBranchCode: 'BR01' },
        { warehouseId: 'WH-203', warehouseName: '', dataAreaId: 'BR02', showroomBranchCode: 'BR02' },
        { warehouseId: 'WH-201', warehouseName: 'Branch 2 Sub A', dataAreaId: 'BR02', showroomBranchCode: 'BR02' },
        { warehouseId: 'WH-204', warehouseName: 'Branch 2 Main', dataAreaId: 'BR02', showroomBranchCode: 'BR02', isPrimary: true },
        { warehouseId: 'WH-202', warehouseName: 'Branch 2 Sub B', dataAreaId: 'BR02', showroomBranchCode: 'BR02' },
      ];

      const sorted = sortWarehouseOptionsForBranch('br02', items, 'WH-204');
      expect(sorted.map((w) => w.warehouseId)).toEqual(['WH-204', 'WH-201', 'WH-202', 'WH-203']);
      expect(sorted.find((w) => w.warehouseId === 'WH-203')?.warehouseName).toBe('WH-203');
      expect(sorted[0].isPrimary).toBe(true);
      expect(sorted[1].isPrimary).toBe(false);
    });

    it('หากยังไม่มี mapping showroomBranchCode เลย จะคืนทุกคลังโดยเรียง primaryWarehouseId ขึ้นก่อน', () => {
      const items = [
        { warehouseId: 'WH-302', warehouseName: 'Sub Warehouse', dataAreaId: 'BR03' },
        { warehouseId: 'WH-301', warehouseName: 'Main Warehouse', dataAreaId: 'BR03' },
      ];
      const sorted = sortWarehouseOptionsForBranch('BR03', items, 'WH-301');
      expect(sorted.map((w) => w.warehouseId)).toEqual(['WH-301', 'WH-302']);
      expect(sorted[0].isPrimary).toBe(true);
    });
  });

  describe('normalizeWarehouseId & isValidWarehouseId', () => {
    it('ตรวจสอบและทำความสะอาดรหัสคลังได้ถูกต้อง', () => {
      expect(normalizeWarehouseId(' WH-100 ')).toBe('WH-100');
      expect(normalizeWarehouseId(null)).toBe('');
      expect(isValidWarehouseId('WH-100')).toBe(true);
      expect(isValidWarehouseId('WH_01-A')).toBe(true);
      expect(isValidWarehouseId('')).toBe(false);
      expect(isValidWarehouseId('A'.repeat(21))).toBe(false);
      expect(isValidWarehouseId('WH 100')).toBe(false);
    });
  });

  describe('normalizeD365WarehouseRows', () => {
    it('deduplicates, trims, uppercases dataAreaId, and falls back warehouseName to warehouseId', () => {
      const normalized = normalizeD365WarehouseRows(
        [
          { WarehouseId: ' WH-900 ', WarehouseName: ' CENTRAL WAREHOUSE ', dataAreaId: 'br01' },
          { WarehouseId: 'WH-900', WarehouseName: 'CENTRAL WAREHOUSE UPDATED', dataAreaId: 'BR01' },
          { WarehouseId: 'WH-100', WarehouseName: '   ', dataAreaId: 'br01' },
          { WarehouseId: '', WarehouseName: 'Empty ID', dataAreaId: 'BR01' },
        ],
        'br01'
      );

      expect(normalized).toEqual([
        { warehouseId: 'WH-100', warehouseName: 'WH-100', dataAreaId: 'BR01' },
        { warehouseId: 'WH-900', warehouseName: 'CENTRAL WAREHOUSE UPDATED', dataAreaId: 'BR01' },
      ]);
    });
  });
});
