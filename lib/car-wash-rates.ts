/**
 * Master Catalog & Financial Calculator สำหรับบริการล้างรถ
 * ข้อมูลราคาและเงื่อนไขของแต่ละ Supplier อ่านจากฐานข้อมูล (`Supplier` + `SupplierRateItem`) 100%
 */

export type WashServiceCode =
  | 'WASH_INSPECTION'   // ล้างตรวจรอย
  | 'WASH_NORMAL'       // ล้างรถ
  | 'POLISH_STAINS'     // ขัดคราบฝังแน่น รอยต่างๆ
  | 'WASH_AND_COAT'     // ล้าง+ขัดเคลือบ
  | 'COATING'           // เคลือบสี
  | 'BIG_SIZE_M8'       // รถไซส์ใหญ่ (M8)
  | 'VACUUM_CENTER'     // ล้างดูดฝุ่น (รถของศูนย์)
  | 'VACUUM_CUSTOMER';  // ล้างดูดฝุ่น (รถลูกค้า)

export type WashCategory = 'NEW_CAR' | 'SERVICE';
export type VatType = 'VAT_7' | 'NO_VAT';

export interface WashServiceMeta {
  code: WashServiceCode;
  name: string;
  category: WashCategory;
  categoryName: string;
  defaultRemarks?: string;
}

export const WASH_SERVICE_CATALOG: Record<WashServiceCode, WashServiceMeta> = {
  WASH_INSPECTION: {
    code: 'WASH_INSPECTION',
    name: 'ล้างตรวจรอย',
    category: 'NEW_CAR',
    categoryName: 'รถใหม่ (Stock / PDI)',
    defaultRemarks: 'ล้างทำความสะอาดเพื่อตรวจสภาพตัวถัง/รอย',
  },
  WASH_NORMAL: {
    code: 'WASH_NORMAL',
    name: 'ล้างรถ',
    category: 'NEW_CAR',
    categoryName: 'รถใหม่ (Stock / PDI)',
    defaultRemarks: 'ล้างภายนอกทำความสะอาดทั่วไป',
  },
  POLISH_STAINS: {
    code: 'POLISH_STAINS',
    name: 'ขัดคราบฝังแน่น รอยต่างๆ',
    category: 'NEW_CAR',
    categoryName: 'รถใหม่ (Stock / PDI)',
    defaultRemarks: 'ขัดลบรอย/ขจัดคราบฝังแน่นตามสภาพ',
  },
  WASH_AND_COAT: {
    code: 'WASH_AND_COAT',
    name: 'ล้าง+ขัดเคลือบ',
    category: 'NEW_CAR',
    categoryName: 'รถใหม่ (Stock / PDI)',
    defaultRemarks: 'ล้างทำความสะอาด ขัดสีและเคลือบเงา',
  },
  COATING: {
    code: 'COATING',
    name: 'เคลือบสี',
    category: 'NEW_CAR',
    categoryName: 'รถใหม่ (Stock / PDI)',
    defaultRemarks: 'เคลือบสีปกป้องผิวรถ',
  },
  BIG_SIZE_M8: {
    code: 'BIG_SIZE_M8',
    name: 'รถไซส์ใหญ่ (M8)',
    category: 'NEW_CAR',
    categoryName: 'รถใหม่ (Stock / PDI)',
    defaultRemarks: 'ล้าง+ขัดเคลือบสำหรับรถไซส์ใหญ่พิเศษ (M8)',
  },
  VACUUM_CENTER: {
    code: 'VACUUM_CENTER',
    name: 'ล้างดูดฝุ่น (รถของศูนย์)',
    category: 'SERVICE',
    categoryName: 'ศูนย์บริการ (Service)',
    defaultRemarks: 'ล้างทำความสะอาดภายนอก + ดูดฝุ่นภายใน (รถของศูนย์)',
  },
  VACUUM_CUSTOMER: {
    code: 'VACUUM_CUSTOMER',
    name: 'ล้างดูดฝุ่น (รถลูกค้า)',
    category: 'SERVICE',
    categoryName: 'ศูนย์บริการ (Service)',
    defaultRemarks: 'ล้างทำความสะอาดภายนอก + ดูดฝุ่นภายใน (รถลูกค้า)',
  },
};

export interface SupplierServiceRate {
  serviceCode: WashServiceCode;
  priceType: 'FIXED' | 'RANGE';
  price: number;       // ราคาตั้งต้น (Default Unit Price)
  minPrice?: number;   // ราคาต่ำสุด (กรณีเป็นช่วง)
  maxPrice?: number;   // ราคาสูงสุด (กรณีเป็นช่วง)
}

export interface SupplierWashConfig {
  supplierCode: string;
  name: string;
  showrooms: string[];
  showroomLabel: string;
  vatType: VatType;
  vatRate: number; // 0.07 หรือ 0
  services: SupplierServiceRate[];
}

// Fallback configuration กรณี Supplier ยังไม่ได้กำหนดตารางราคาในฐานข้อมูล
export const DEFAULT_WASH_CONFIG: SupplierWashConfig = {
  supplierCode: 'DEFAULT',
  name: 'มาตรฐานทั่วไป',
  showrooms: [],
  showroomLabel: 'ทุกสาขา',
  vatType: 'NO_VAT',
  vatRate: 0,
  services: [
    { serviceCode: 'WASH_NORMAL', priceType: 'FIXED', price: 150 },
    { serviceCode: 'WASH_AND_COAT', priceType: 'FIXED', price: 350 },
    { serviceCode: 'POLISH_STAINS', priceType: 'RANGE', price: 500, minPrice: 200, maxPrice: 1000 },
    { serviceCode: 'VACUUM_CENTER', priceType: 'FIXED', price: 90 },
    { serviceCode: 'VACUUM_CUSTOMER', priceType: 'FIXED', price: 90 },
  ],
};

export interface DbWashSupplierInput {
  code?: string;
  name?: string;
  vatType?: string | null;
  vatRate?: number | null;
  showroomLabel?: string | null;
  rateItems?: Array<{
    serviceCode: string;
    priceType: string;
    price: number;
    minPrice?: number | null;
    maxPrice?: number | null;
    isActive?: boolean;
  }>;
}

/**
 * สร้างคอนฟิกตารางราคาล้างรถของ Supplier จากข้อมูลฐานข้อมูล (`dbSupplier`)
 * หากยังไม่มี `rateItems` ใน DB จะใช้ `DEFAULT_WASH_CONFIG` เป็นค่าตั้งต้น
 */
export function getSupplierWashConfig(
  supplierCodeOrId?: string,
  supplierName?: string,
  dbSupplier?: DbWashSupplierInput
): SupplierWashConfig {
  const vatType: VatType = dbSupplier?.vatType === 'VAT_7' ? 'VAT_7' : 'NO_VAT';
  const vatRate =
    typeof dbSupplier?.vatRate === 'number'
      ? dbSupplier.vatRate
      : vatType === 'VAT_7'
        ? 0.07
        : 0;

  if (dbSupplier?.rateItems && dbSupplier.rateItems.length > 0) {
    const activeItems = dbSupplier.rateItems.filter((it) => it.isActive !== false);
    if (activeItems.length > 0) {
      return {
        supplierCode: dbSupplier.code || supplierCodeOrId || 'CUSTOM',
        name: dbSupplier.name || supplierName || 'ซัพพลายเออร์',
        showrooms: [],
        showroomLabel: dbSupplier.showroomLabel || '',
        vatType,
        vatRate,
        services: activeItems.map((it) => ({
          serviceCode: it.serviceCode as WashServiceCode,
          priceType: it.priceType === 'RANGE' ? 'RANGE' : 'FIXED',
          price: it.price,
          minPrice: it.minPrice ?? undefined,
          maxPrice: it.maxPrice ?? undefined,
        })),
      };
    }
  }

  if (dbSupplier) {
    return {
      ...DEFAULT_WASH_CONFIG,
      supplierCode: dbSupplier.code || supplierCodeOrId || 'DEFAULT',
      name: dbSupplier.name || supplierName || DEFAULT_WASH_CONFIG.name,
      showroomLabel: dbSupplier.showroomLabel || DEFAULT_WASH_CONFIG.showroomLabel,
      vatType,
      vatRate,
    };
  }

  return DEFAULT_WASH_CONFIG;
}

/**
 * ดึงชื่อภาษาไทยและรายละเอียดของบริการ
 */
export function getWashServiceDisplay(serviceCode: string): WashServiceMeta {
  const meta = WASH_SERVICE_CATALOG[serviceCode as WashServiceCode];
  if (meta) return meta;

  // Fallback map สำหรับโค้ดเก่า
  if (serviceCode === 'STANDARD') {
    return {
      code: 'WASH_NORMAL',
      name: 'ล้างทำความสะอาดทั่วไป (Standard)',
      category: 'NEW_CAR',
      categoryName: 'รถใหม่ (Stock / PDI)',
      defaultRemarks: 'ล้างทำความสะอาดทั่วไป',
    };
  }
  if (serviceCode === 'DEEP_CLEAN') {
    return {
      code: 'POLISH_STAINS',
      name: 'ขัดคราบฝังแน่น (Deep Clean)',
      category: 'NEW_CAR',
      categoryName: 'รถใหม่ (Stock / PDI)',
      defaultRemarks: 'ขัดคราบฝังแน่น',
    };
  }
  if (serviceCode === 'POLISH') {
    return {
      code: 'WASH_AND_COAT',
      name: 'ล้าง+ขัดเคลือบเงา (Polish & Coat)',
      category: 'NEW_CAR',
      categoryName: 'รถใหม่ (Stock / PDI)',
      defaultRemarks: 'ล้าง+ขัดเคลือบเงา',
    };
  }

  return {
    code: serviceCode as WashServiceCode,
    name: serviceCode,
    category: 'NEW_CAR',
    categoryName: 'ทั่วไป',
  };
}

/**
 * คำนวณสรุปยอดเงินและภาษี (Order Financial Summary)
 */
export function calculateWashOrderFinancials(
  items: Array<{ unitPrice: number }>,
  vatType: VatType
) {
  const subtotal = items.reduce((sum, it) => sum + (Number(it.unitPrice) || 0), 0);
  const vatRate = vatType === 'VAT_7' ? 0.07 : 0;
  const vatAmount = subtotal * vatRate;
  const grandTotal = subtotal + vatAmount;

  return {
    subtotal,
    vatType,
    vatRate,
    vatAmount: Math.round(vatAmount * 100) / 100,
    grandTotal: Math.round(grandTotal * 100) / 100,
  };
}
