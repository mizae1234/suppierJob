/**
 * Mapping แผนก / หมวดค่าใช้จ่าย (Cost Center) กับรหัสสินค้าบริการ (ItemNumber) ใน D365
 * ใช้ร่วมกันได้ทั้ง Client UI และ Server (API / D365 PO)
 */

export const JOB_COST_CENTERS = ['STORE', 'SALES', 'MARKETING', 'SERVICE'] as const;
export type JobCostCenter = (typeof JOB_COST_CENTERS)[number];

export const VEHICLE_SLIDE_COST_CENTERS = ['STORE', 'SALES', 'MARKETING', 'SERVICE'] as const;
export type VehicleSlideCostCenter = (typeof VEHICLE_SLIDE_COST_CENTERS)[number];

export const CAR_WASH_COST_CENTERS = ['SALES', 'MARKETING', 'SERVICE'] as const;
export type CarWashCostCenter = (typeof CAR_WASH_COST_CENTERS)[number];

export const WINDOW_FILM_COST_CENTERS = ['SALES', 'MARKETING', 'SERVICE'] as const;
export type WindowFilmCostCenter = (typeof WINDOW_FILM_COST_CENTERS)[number];

/** รหัสสินค้าบริการ (Lines[].ItemNumber) ใน D365 แยกตามประเภทงานและแผนก/หมวดค่าใช้จ่าย */
export const D365_SERVICE_ITEMS = {
  VEHICLE_SLIDE: {
    STORE: 'Slide-Car-Store',
    SALES: 'Slide-Car-Sales',
    MARKETING: 'Slide-Car-Marketing',
    SERVICE: 'Slide-Car-Service',
  },
  CAR_WASH: {
    SALES: 'Car-Wash-Sales',
    MARKETING: 'Car-Wash-Marketing',
    SERVICE: 'Car-Wash-Service',
  },
  WINDOW_FILM: {
    SALES: 'Tinting-Sales',
    MARKETING: 'Tinting-Marketing',
    SERVICE: 'Tinting-Service',
  },
} as const;

/** คำอธิบายหมวดบัญชี (Expense Account / Description) ใน D365 แยกตามประเภทงานและแผนก */
export const D365_SERVICE_ITEM_DESCRIPTIONS = {
  VEHICLE_SLIDE: {
    STORE: 'Delivery to store',
    SALES: 'Delivery to customer',
    MARKETING: 'Booth expenses',
    SERVICE: 'Delivery to customer',
  },
  CAR_WASH: {
    SALES: 'Cost of goods sold - other',
    MARKETING: 'Booth expenses',
    SERVICE: 'Cost of service',
  },
  WINDOW_FILM: {
    SALES: 'Accrued other expenses',
    MARKETING: 'Accrued other expenses',
    SERVICE: 'Cost of service',
  },
} as const;

export const COST_CENTER_META: Record<
  JobCostCenter,
  {
    code: JobCostCenter;
    label: string;
    shortLabel: string;
    description: string;
  }
> = {
  STORE: {
    code: 'STORE',
    label: 'คลังสินค้า / สต็อก (Store)',
    shortLabel: 'Store',
    description: 'โอนย้ายรถระหว่างสาขาหรือคลังสต็อก',
  },
  SALES: {
    code: 'SALES',
    label: 'ฝ่ายขาย (Sales)',
    shortLabel: 'Sales',
    description: 'รถใหม่ / ส่งมอบลูกค้า / งานฝ่ายขาย',
  },
  MARKETING: {
    code: 'MARKETING',
    label: 'การตลาด (Marketing)',
    shortLabel: 'Marketing',
    description: 'รถจัดแสดง อีเวนต์ ทดลองขับ หรือสื่อโฆษณา',
  },
  SERVICE: {
    code: 'SERVICE',
    label: 'ศูนย์บริการ (Service)',
    shortLabel: 'Service',
    description: 'รถเข้าศูนย์บริการ ซ่อมบำรุง หรือรถบริการ',
  },
};

export interface CostCenterOption {
  value: JobCostCenter;
  label: string;
  shortLabel: string;
  description: string;
  itemNumber: string;
}

export interface CostCenterResolveContext {
  /** สำหรับ CAR_WASH: ประเภทรถที่เลือกในหน้าสร้างใบงาน */
  carCategory?: 'NEW_CAR' | 'SERVICE' | null;
  /** สำหรับ VEHICLE_SLIDE: โหมดปลายทางหรือรหัสสาขาปลายทาง */
  destMode?: 'branch' | 'custom' | null;
  destBranchId?: string | null;
  customDestAddress?: string | null;
  /** เหตุผลใบงาน (ใช้เป็น fallback สำหรับใบงานเก่า) */
  transferReason?: string | null;
  /** รายการรถในใบงาน (ใช้เป็น fallback สำหรับใบงานเก่า) */
  carWashItems?: Array<{
    washType?: string | null;
    vehicle?: { vehicleType?: string | null } | null;
  }> | null;
}

const SERVICE_WASH_TYPES = new Set(['VACUUM_CENTER', 'VACUUM_CUSTOMER']);

export function normalizeCostCenter(value?: string | null): JobCostCenter | null {
  const upper = (value || '').trim().toUpperCase();
  if ((JOB_COST_CENTERS as readonly string[]).includes(upper)) {
    return upper as JobCostCenter;
  }
  return null;
}

export function isValidCostCenterForJobType(jobType: string, costCenter?: string | null): boolean {
  const normalized = normalizeCostCenter(costCenter);
  if (!normalized) return false;
  const map = D365_SERVICE_ITEMS[jobType as keyof typeof D365_SERVICE_ITEMS];
  return Boolean(map && normalized in map);
}

export function getCostCenterOptionsForJobType(jobType: string): CostCenterOption[] {
  const map = D365_SERVICE_ITEMS[jobType as keyof typeof D365_SERVICE_ITEMS];
  const descMap = D365_SERVICE_ITEM_DESCRIPTIONS[
    jobType as keyof typeof D365_SERVICE_ITEM_DESCRIPTIONS
  ] as Record<string, string> | undefined;
  if (!map) return [];
  return (Object.entries(map) as Array<[JobCostCenter, string]>).map(([code, itemNumber]) => ({
    value: code,
    label: COST_CENTER_META[code].label,
    shortLabel: COST_CENTER_META[code].shortLabel,
    description: descMap?.[code] || COST_CENTER_META[code].description,
    itemNumber,
  }));
}

/**
 * คำนวณแผนก/หมวดค่าใช้จ่ายตั้งต้น (Default) และค่า Fallback สำหรับใบงานเก่าที่ยังไม่มี `costCenter`
 * - VEHICLE_SLIDE: ย้ายระหว่างสาขา = STORE (`Slide-Car-Store`), ส่งจุดนอกสาขา = SALES (`Slide-Car-Sales`)
 * - CAR_WASH: งาน Service (carCategory='SERVICE' หรือ washType กลุ่ม Service) = SERVICE (`Car-Wash-Service`), อื่นๆ = SALES (`Car-Wash-Sales`)
 * - WINDOW_FILM: ค่าเริ่มต้น = SALES (`Tinting-Sales`)
 */
export function resolveDefaultCostCenter(
  jobType: string,
  context?: CostCenterResolveContext | null
): JobCostCenter {
  if (jobType === 'VEHICLE_SLIDE') {
    if (context?.destMode === 'branch') return 'STORE';
    if (context?.destMode === 'custom') return 'SALES';
    const isBranchToBranch = Boolean(context?.destBranchId) && !context?.customDestAddress?.trim();
    return isBranchToBranch ? 'STORE' : 'SALES';
  }

  if (jobType === 'CAR_WASH') {
    if (context?.carCategory === 'SERVICE') return 'SERVICE';
    if (context?.carCategory === 'NEW_CAR') return 'SALES';
    if (context?.transferReason && /service/i.test(context.transferReason)) {
      return 'SERVICE';
    }
    const items = context?.carWashItems || [];
    if (
      items.length > 0 &&
      items.every(
        (it) =>
          (it.washType && SERVICE_WASH_TYPES.has(it.washType.trim().toUpperCase())) ||
          it.vehicle?.vehicleType === 'CUSTOMER_SERVICE'
      )
    ) {
      return 'SERVICE';
    }
    return 'SALES';
  }

  return 'SALES';
}

/**
 * คืนค่าแผนก/หมวดค่าใช้จ่ายที่จะใช้งานจริง (ใช้ค่าที่ระบุหากรองรับกับ jobType นั้น มิฉะนั้น fallback ตามบริบท)
 */
export function resolveJobCostCenter(
  jobType: string,
  costCenter?: string | null,
  context?: CostCenterResolveContext | null
): JobCostCenter {
  const normalized = normalizeCostCenter(costCenter);
  if (normalized && isValidCostCenterForJobType(jobType, normalized)) {
    return normalized;
  }
  return resolveDefaultCostCenter(jobType, context);
}

/**
 * คืนรหัสสินค้า/บริการใน D365 (`Lines[].ItemNumber`) ตามประเภทงานและแผนก/หมวดค่าใช้จ่าย
 */
export function getD365ServiceItem(
  jobType: string,
  costCenter?: string | null,
  context?: CostCenterResolveContext | null
): string | null {
  const map = D365_SERVICE_ITEMS[jobType as keyof typeof D365_SERVICE_ITEMS] as
    | Record<string, string>
    | undefined;
  if (!map) return null;
  const resolved = resolveJobCostCenter(jobType, costCenter, context);
  return map[resolved] ?? null;
}
