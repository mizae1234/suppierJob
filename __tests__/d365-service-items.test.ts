import { describe, expect, it } from 'vitest';
import {
  D365_SERVICE_ITEMS,
  getCostCenterOptionsForJobType,
  getD365ServiceItem,
  isValidCostCenterForJobType,
  resolveDefaultCostCenter,
  resolveJobCostCenter,
} from '@/lib/d365/service-items';
import { createJobSchema } from '@/lib/validation/jobs';

describe('d365/service-items: D365 ItemNumber mapping', () => {
  it('คืนค่า ItemNumber ครบทั้ง 4 แผนกสำหรับงานรถสไลด์ (VEHICLE_SLIDE)', () => {
    expect(getD365ServiceItem('VEHICLE_SLIDE', 'STORE')).toBe('Slide-Car-Store');
    expect(getD365ServiceItem('VEHICLE_SLIDE', 'SALES')).toBe('Slide-Car-Sales');
    expect(getD365ServiceItem('VEHICLE_SLIDE', 'MARKETING')).toBe('Slide-Car-Marketing');
    expect(getD365ServiceItem('VEHICLE_SLIDE', 'SERVICE')).toBe('Slide-Car-Service');
  });

  it('คืนค่า ItemNumber ครบทั้ง 3 แผนกสำหรับงานล้างรถ (CAR_WASH)', () => {
    expect(getD365ServiceItem('CAR_WASH', 'SALES')).toBe('Car-Wash-Sales');
    expect(getD365ServiceItem('CAR_WASH', 'MARKETING')).toBe('Car-Wash-Marketing');
    expect(getD365ServiceItem('CAR_WASH', 'SERVICE')).toBe('Car-Wash-Service');
  });

  it('คืนค่า ItemNumber ครบทั้ง 3 แผนกสำหรับงานติดฟิล์ม (WINDOW_FILM)', () => {
    expect(getD365ServiceItem('WINDOW_FILM', 'SALES')).toBe('Tinting-Sales');
    expect(getD365ServiceItem('WINDOW_FILM', 'MARKETING')).toBe('Tinting-Marketing');
    expect(getD365ServiceItem('WINDOW_FILM', 'SERVICE')).toBe('Tinting-Service');
  });

  it('คำนวณค่าเริ่มต้น / Fallback ของงานรถสไลด์ (ย้ายระหว่างสาขา=STORE, ส่งจุดนอกสาขา=SALES)', () => {
    expect(resolveDefaultCostCenter('VEHICLE_SLIDE', { destMode: 'branch' })).toBe('STORE');
    expect(resolveDefaultCostCenter('VEHICLE_SLIDE', { destMode: 'custom' })).toBe('SALES');

    // Legacy job fallback from DB columns
    expect(
      getD365ServiceItem('VEHICLE_SLIDE', null, {
        destBranchId: 'br-02',
        customDestAddress: null,
      })
    ).toBe('Slide-Car-Store');

    expect(
      getD365ServiceItem('VEHICLE_SLIDE', null, {
        destBranchId: null,
        customDestAddress: 'บ้านลูกค้า',
      })
    ).toBe('Slide-Car-Sales');
  });

  it('คำนวณค่าเริ่มต้น / Fallback ของงานล้างรถ (Service=Car-Wash-Service, อื่นๆ=Car-Wash-Sales)', () => {
    expect(resolveDefaultCostCenter('CAR_WASH', { carCategory: 'SERVICE' })).toBe('SERVICE');
    expect(resolveDefaultCostCenter('CAR_WASH', { carCategory: 'NEW_CAR' })).toBe('SALES');

    // Legacy job fallback from transferReason / washType
    expect(
      getD365ServiceItem('CAR_WASH', null, {
        transferReason: 'รถ Service (ศูนย์บริการ)',
      })
    ).toBe('Car-Wash-Service');

    expect(
      getD365ServiceItem('CAR_WASH', null, {
        carWashItems: [{ washType: 'VACUUM_CUSTOMER' }],
      })
    ).toBe('Car-Wash-Service');

    expect(
      getD365ServiceItem('CAR_WASH', null, {
        transferReason: 'รถใหม่ (Stock / PDI)',
        carWashItems: [{ washType: 'WASH_AND_COAT' }],
      })
    ).toBe('Car-Wash-Sales');
  });

  it('หากส่ง costCenter ที่ไม่รองรับกับ jobType (เช่น STORE กับ CAR_WASH) จะ fallback อย่างปลอดภัย', () => {
    expect(isValidCostCenterForJobType('CAR_WASH', 'STORE')).toBe(false);
    expect(isValidCostCenterForJobType('VEHICLE_SLIDE', 'STORE')).toBe(true);
    expect(resolveJobCostCenter('CAR_WASH', 'STORE', { carCategory: 'NEW_CAR' })).toBe('SALES');
    expect(getD365ServiceItem('CAR_WASH', 'STORE', { carCategory: 'NEW_CAR' })).toBe('Car-Wash-Sales');
    expect(getD365ServiceItem('UNKNOWN_TYPE', 'SALES')).toBeNull();
  });

  it('คืนรายการตัวเลือกสำหรับ UI ได้ครบถ้วน', () => {
    expect(getCostCenterOptionsForJobType('VEHICLE_SLIDE').map((o) => o.itemNumber)).toEqual([
      D365_SERVICE_ITEMS.VEHICLE_SLIDE.STORE,
      D365_SERVICE_ITEMS.VEHICLE_SLIDE.SALES,
      D365_SERVICE_ITEMS.VEHICLE_SLIDE.MARKETING,
      D365_SERVICE_ITEMS.VEHICLE_SLIDE.SERVICE,
    ]);
    expect(getCostCenterOptionsForJobType('CAR_WASH').map((o) => o.itemNumber)).toEqual([
      D365_SERVICE_ITEMS.CAR_WASH.SALES,
      D365_SERVICE_ITEMS.CAR_WASH.MARKETING,
      D365_SERVICE_ITEMS.CAR_WASH.SERVICE,
    ]);
  });

  it('createJobSchema ปฏิเสธ costCenter=STORE สำหรับ CAR_WASH และยอมรับสำหรับ VEHICLE_SLIDE', () => {
    const washInvalid = createJobSchema.safeParse({
      jobType: 'CAR_WASH',
      companyId: 'comp-1',
      supplierId: 'sup-1',
      costCenter: 'STORE',
      items: [{ vin: 'VIN123456', actualWashDate: '2026-12-01' }],
    });
    expect(washInvalid.success).toBe(false);

    const washValid = createJobSchema.safeParse({
      jobType: 'CAR_WASH',
      companyId: 'comp-1',
      supplierId: 'sup-1',
      costCenter: 'MARKETING',
      items: [{ vin: 'VIN123456', actualWashDate: '2026-12-01' }],
    });
    expect(washValid.success).toBe(true);

    const slideValid = createJobSchema.safeParse({
      jobType: 'VEHICLE_SLIDE',
      companyId: 'comp-1',
      supplierId: 'sup-1',
      pickupBranchId: 'br-1',
      destBranchId: 'br-2',
      costCenter: 'STORE',
      vins: ['VIN123456'],
    });
    expect(slideValid.success).toBe(true);
  });
});
