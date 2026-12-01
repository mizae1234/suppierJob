import { describe, expect, it } from 'vitest';
import {
  calculateSlideJobCost,
  getRecommendedSlideSupplier,
  parseSlidePricingTiers,
  type SlidePricingConfigData,
} from '@/lib/vehicle-slide-rates';

const BRACKET_SUPPLIER_CONFIG: SlidePricingConfigData = {
  pricingStrategy: 'BRACKET_AND_PER_KM',
  shortName: 'Regional Carrier A',
  recommendedZones: 'ZONE_NORTH',
  recommendReason: 'แนะนำสำหรับเส้นทางในโซน ZONE_NORTH',
  tiersJson: JSON.stringify([
    { minKm: 0, maxKm: 15, cost: 1500 },
    { minKm: 16, maxKm: 30, cost: 2000 },
    { minKm: 31, maxKm: 50, cost: 2500 },
    { minKm: 51, maxKm: 80, cost: 3000 },
    { minKm: 81, maxKm: 100, cost: 3500 },
    { minKm: 101, maxKm: 300, perKmRate: 30 },
    { minKm: 301, maxKm: 500, perKmRate: 25 },
    { minKm: 501, maxKm: null, perKmRate: 23 },
  ]),
  isActive: true,
};

const BRACKET_SUPPLIER_B_CONFIG: SlidePricingConfigData = {
  pricingStrategy: 'BRACKET_AND_PER_KM',
  shortName: 'Regional Carrier B',
  recommendedZones: 'ZONE_CENTRAL',
  recommendReason: 'แนะนำสำหรับเส้นทางในโซน ZONE_CENTRAL',
  tiersJson: JSON.stringify([
    { minKm: 0, maxKm: 50, cost: 1500 },
    { minKm: 51, maxKm: 100, cost: 3000 },
    { minKm: 101, maxKm: 150, cost: 4000 },
    { minKm: 151, maxKm: 200, cost: 5000 },
    { minKm: 201, maxKm: null, perKmRate: 25 },
  ]),
  isActive: true,
};

const FLAT_AND_TIER_CONFIG: SlidePricingConfigData = {
  pricingStrategy: 'FLAT_BRANCH_AND_TIER_TABLE',
  shortName: 'Metro Carrier C',
  recommendedZones: 'METRO,DEFAULT',
  recommendReason: 'แนะนำสำหรับเส้นทางทั่วไปและส่งมอบลูกค้า',
  branchFlatRate: 2000,
  specialZoneCode: 'ZONE_CENTRAL',
  specialZoneLabel: 'โซนพิเศษกลาง',
  specialZoneFlatRate: 3500,
  maxTierKm: 1000,
  overMaxFallbackCost: 23000,
  tiersJson: JSON.stringify([
    { minKm: 0, maxKm: 20, cost: 1800 },
    { minKm: 21, maxKm: 40, cost: 2200 },
    { minKm: 41, maxKm: 100, cost: 3200 },
    { minKm: 101, maxKm: 1000, cost: 23000 },
  ]),
  isActive: true,
};

describe('vehicle-slide-rates: calculateSlideJobCost', () => {
  describe('Strategy: BRACKET_AND_PER_KM (Carrier A)', () => {
    it('คำนวณช่วงเหมาจ่าย (0-100 กม.) และคูณจำนวนคันถูกต้อง', () => {
      const r1 = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-01',
        supplierName: 'Carrier A',
        pricingConfig: BRACKET_SUPPLIER_CONFIG,
        distanceKm: 10,
        originMode: 'branch',
        destMode: 'custom',
        carCount: 2,
      });
      expect(r1.supplierCode).toBe('SP-TEST-01');
      expect(r1.pricingType).toBe('BRACKET_FIXED');
      expect(r1.costPerCar).toBe(1500);
      expect(r1.totalCost).toBe(3000);

      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-01',
          pricingConfig: BRACKET_SUPPLIER_CONFIG,
          distanceKm: 25,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(2000);

      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-01',
          pricingConfig: BRACKET_SUPPLIER_CONFIG,
          distanceKm: 45,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(2500);

      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-01',
          pricingConfig: BRACKET_SUPPLIER_CONFIG,
          distanceKm: 75,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(3000);

      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-01',
          pricingConfig: BRACKET_SUPPLIER_CONFIG,
          distanceKm: 100,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(3500);
    });

    it('คำนวณเรทรายกิโลเมตรเมื่อเกิน 100 กม. (30 / 25 / 23 บาท/กม.)', () => {
      const r200 = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-01',
        pricingConfig: BRACKET_SUPPLIER_CONFIG,
        distanceKm: 200,
        originMode: 'branch',
        destMode: 'branch',
      });
      expect(r200.pricingType).toBe('PER_KM');
      expect(r200.costPerCar).toBe(6000);

      const r400 = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-01',
        pricingConfig: BRACKET_SUPPLIER_CONFIG,
        distanceKm: 400,
        originMode: 'branch',
        destMode: 'branch',
      });
      expect(r400.costPerCar).toBe(10000);

      const r600 = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-01',
        pricingConfig: BRACKET_SUPPLIER_CONFIG,
        distanceKm: 600,
        originMode: 'branch',
        destMode: 'branch',
      });
      expect(r600.costPerCar).toBe(13800);
    });
  });

  describe('Strategy: BRACKET_AND_PER_KM (Carrier B)', () => {
    it('คำนวณช่วงเหมาจ่ายและเรท >= 201 กม. (25 บาท/กม.)', () => {
      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-02',
          pricingConfig: BRACKET_SUPPLIER_B_CONFIG,
          distanceKm: 50,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(1500);

      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-02',
          pricingConfig: BRACKET_SUPPLIER_B_CONFIG,
          distanceKm: 90,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(3000);

      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-02',
          pricingConfig: BRACKET_SUPPLIER_B_CONFIG,
          distanceKm: 130,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(4000);

      expect(
        calculateSlideJobCost({
          supplierCodeOrId: 'SP-TEST-02',
          pricingConfig: BRACKET_SUPPLIER_B_CONFIG,
          distanceKm: 200,
          originMode: 'branch',
          destMode: 'custom',
        }).costPerCar
      ).toBe(5000);

      const r250 = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-02',
        pricingConfig: BRACKET_SUPPLIER_B_CONFIG,
        distanceKm: 250,
        originMode: 'branch',
        destMode: 'custom',
      });
      expect(r250.pricingType).toBe('PER_KM');
      expect(r250.costPerCar).toBe(6250);
    });
  });

  describe('Strategy: FLAT_BRANCH_AND_TIER_TABLE (Carrier C)', () => {
    it('สไลด์ระหว่างสาขาทั่วไป (ไม่ใช่โซนพิเศษ) เหมาจ่ายตาม branchFlatRate', () => {
      const res = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-03',
        pricingConfig: FLAT_AND_TIER_CONFIG,
        distanceKm: 35,
        originMode: 'branch',
        destMode: 'branch',
        originZoneCode: 'METRO',
        destZoneCode: 'METRO',
        carCount: 3,
      });
      expect(res.pricingType).toBe('FLAT_BRANCH');
      expect(res.isSpecialZoneInvolved).toBe(false);
      expect(res.costPerCar).toBe(2000);
      expect(res.totalCost).toBe(6000);
    });

    it('สไลด์ระหว่างสาขาที่มีโซนพิเศษเกี่ยวข้อง เหมาจ่ายตาม specialZoneFlatRate', () => {
      const res = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-03',
        pricingConfig: FLAT_AND_TIER_CONFIG,
        distanceKm: 75,
        originMode: 'branch',
        destMode: 'branch',
        originZoneCode: 'METRO',
        destZoneCode: 'ZONE_CENTRAL',
      });
      expect(res.pricingType).toBe('FLAT_BRANCH');
      expect(res.isSpecialZoneInvolved).toBe(true);
      expect(res.costPerCar).toBe(3500);
    });

    it('ส่งมอบปลายทางอิสระ ใช้ตารางขั้นบันได และเกิน maxTierKm เป็น SPECIAL_QUOTE', () => {
      const tier35 = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-03',
        pricingConfig: FLAT_AND_TIER_CONFIG,
        distanceKm: 35,
        originMode: 'branch',
        destMode: 'custom',
      });
      expect(tier35.pricingType).toBe('BRACKET_FIXED');
      expect(tier35.costPerCar).toBe(2200);
      expect(tier35.isSpecialQuote).toBe(false);

      const overMax = calculateSlideJobCost({
        supplierCodeOrId: 'SP-TEST-03',
        pricingConfig: FLAT_AND_TIER_CONFIG,
        distanceKm: 1200,
        originMode: 'branch',
        destMode: 'custom',
      });
      expect(overMax.pricingType).toBe('SPECIAL_QUOTE');
      expect(overMax.isSpecialQuote).toBe(true);
      expect(overMax.costPerCar).toBe(23000);
    });
  });

  describe('Strategy: PER_KM, Fallback & Helpers', () => {
    it('คำนวณ fallback 50 บาท/กม. ขั้นต่ำ 1,000 บาท เมื่อไม่มี pricingConfig', () => {
      const low = calculateSlideJobCost({
        supplierCodeOrId: 'SP-UNKNOWN',
        distanceKm: 5,
        originMode: 'custom',
        destMode: 'custom',
      });
      expect(low.supplierCode).toBe('CUSTOM');
      expect(low.costPerCar).toBe(1000);

      const high = calculateSlideJobCost({
        supplierCodeOrId: 'SP-UNKNOWN',
        distanceKm: 60,
        originMode: 'custom',
        destMode: 'custom',
      });
      expect(high.costPerCar).toBe(3000);
    });

    it('คำนวณ PER_KM ตาม config ที่กำหนดได้ถูกต้อง', () => {
      const res = calculateSlideJobCost({
        supplierCodeOrId: 'SP-PERKM',
        pricingConfig: {
          pricingStrategy: 'PER_KM',
          defaultPerKmRate: 40,
          minCost: 1200,
          isActive: true,
        },
        distanceKm: 50,
        originMode: 'custom',
        destMode: 'custom',
      });
      expect(res.supplierCode).toBe('SP-PERKM');
      expect(res.pricingType).toBe('PER_KM');
      expect(res.costPerCar).toBe(2000);
    });

    it('parseSlidePricingTiers จัดการ JSON เสียหายได้อย่างปลอดภัย', () => {
      expect(parseSlidePricingTiers({ pricingStrategy: 'PER_KM', tiersJson: 'not-json' })).toEqual([]);
      expect(parseSlidePricingTiers(null)).toEqual([]);
    });

    it('getRecommendedSlideSupplier แนะนำ Supplier ตาม zoneCode จาก DB config ได้ถูกต้อง', () => {
      const suppliers = [
        { code: 'SP-TEST-01', name: 'Carrier A', slidePricingConfig: BRACKET_SUPPLIER_CONFIG },
        { code: 'SP-TEST-02', name: 'Carrier B', slidePricingConfig: BRACKET_SUPPLIER_B_CONFIG },
        { code: 'SP-TEST-03', name: 'Carrier C', slidePricingConfig: FLAT_AND_TIER_CONFIG },
      ];

      expect(getRecommendedSlideSupplier('ZONE_NORTH', 'METRO', suppliers)?.recommendedCode).toBe(
        'SP-TEST-01'
      );
      expect(getRecommendedSlideSupplier('ZONE_CENTRAL', 'METRO', suppliers)?.recommendedCode).toBe(
        'SP-TEST-02'
      );
      expect(getRecommendedSlideSupplier('METRO', 'METRO', suppliers)?.recommendedCode).toBe(
        'SP-TEST-03'
      );
      expect(getRecommendedSlideSupplier(null, null, suppliers)?.recommendedCode).toBe('SP-TEST-03');
      expect(getRecommendedSlideSupplier('METRO', 'METRO', [])).toBeNull();
    });
  });
});
