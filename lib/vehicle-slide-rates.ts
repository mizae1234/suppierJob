/**
 * Generic Pricing Engine สำหรับบริการรถสไลด์ขนส่งรถยนต์ (Vehicle Slide)
 * สูตรราคา, ขั้นบันไดระยะทาง, โซนสาขา และคำแนะนำคู่ค้าทั้งหมดอ่านจากฐานข้อมูล (`SlidePricingConfig` + `Branch.zoneCode`)
 */

export type SlidePricingStrategy =
  | 'BRACKET_AND_PER_KM'
  | 'FLAT_BRANCH_AND_TIER_TABLE'
  | 'PER_KM';

export interface SlidePricingTier {
  minKm: number;
  maxKm: number | null;
  cost?: number;
  perKmRate?: number;
  badge?: string;
  detail?: string;
}

export interface SlidePricingConfigData {
  pricingStrategy: SlidePricingStrategy | string;
  shortName?: string | null;
  areaDescription?: string | null;
  recommendedZones?: string | null;
  recommendReason?: string | null;
  branchFlatRate?: number | null;
  specialZoneCode?: string | null;
  specialZoneLabel?: string | null;
  specialZoneFlatRate?: number | null;
  maxTierKm?: number | null;
  overMaxFallbackCost?: number | null;
  defaultPerKmRate?: number | null;
  minCost?: number | null;
  tiersJson?: string | null;
  tiers?: SlidePricingTier[];
  isActive?: boolean;
}

export interface SlideCalculationInput {
  supplierCodeOrId?: string | null;
  supplierName?: string | null;
  pricingConfig?: SlidePricingConfigData | null;
  distanceKm: number;
  originMode: 'branch' | 'custom';
  destMode: 'branch' | 'custom';
  originZoneCode?: string | null;
  destZoneCode?: string | null;
  carCount?: number;
}

export interface SlideCalculationResult {
  supplierCode: string;
  supplierName: string;
  costPerCar: number;
  totalCost: number;
  formulaBadge: string;
  formulaDetail: string;
  pricingType: 'FLAT_BRANCH' | 'BRACKET_FIXED' | 'PER_KM' | 'SPECIAL_QUOTE';
  isSpecialQuote: boolean;
  isSpecialZoneInvolved: boolean;
  isBranchToBranch: boolean;
  distanceKm: number;
  carCount: number;
}

export interface RecommendableSlideSupplier {
  code: string;
  name: string;
  slidePricingConfig?: SlidePricingConfigData | null;
}

const DEFAULT_FALLBACK_PER_KM = 50;
const DEFAULT_FALLBACK_MIN_COST = 1000;

/**
 * แปลง `tiers` หรือ `tiersJson` จาก `SlidePricingConfig` เป็นอาร์เรย์ของขั้นบันไดระยะทาง
 */
export function parseSlidePricingTiers(config?: SlidePricingConfigData | null): SlidePricingTier[] {
  if (!config) return [];
  if (Array.isArray(config.tiers) && config.tiers.length > 0) {
    return config.tiers;
  }
  if (!config.tiersJson) return [];
  try {
    const parsed = JSON.parse(config.tiersJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SlidePricingTier =>
        item &&
        typeof item === 'object' &&
        typeof item.minKm === 'number' &&
        (item.maxKm === null || typeof item.maxKm === 'number')
    );
  } catch {
    return [];
  }
}

function normalizeZone(zone?: string | null): string {
  return (zone || '').trim().toUpperCase();
}

function parseZoneList(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((z) => z.trim().toUpperCase())
    .filter(Boolean);
}

/**
 * คำนวณอัตราค่าบริการรถสไลด์จากกฎในฐานข้อมูล (`pricingConfig`) และโซนของสาขา (`originZoneCode` / `destZoneCode`)
 */
export function calculateSlideJobCost(input: SlideCalculationInput): SlideCalculationResult {
  const dist = Math.max(0, Number(input.distanceKm) || 0);
  const cars = Math.max(1, input.carCount || 1);
  const cfg = input.pricingConfig && input.pricingConfig.isActive !== false ? input.pricingConfig : null;
  const supplierCode = (input.supplierCodeOrId || 'CUSTOM').trim() || 'CUSTOM';
  const supplierName = input.supplierName || cfg?.shortName || 'ซัพพลายเออร์ทั่วไป';

  const isBranchToBranch = input.originMode === 'branch' && input.destMode === 'branch';
  const originZone = input.originMode === 'branch' ? normalizeZone(input.originZoneCode) : '';
  const destZone = input.destMode === 'branch' ? normalizeZone(input.destZoneCode) : '';
  const specialZone = normalizeZone(cfg?.specialZoneCode);
  const isSpecialZoneInvolved = Boolean(
    specialZone && (originZone === specialZone || destZone === specialZone)
  );

  // ─────────────────────────────────────────────────────────────
  // Strategy 1: BRACKET_AND_PER_KM (ขั้นบันไดเหมาจ่าย + เกินช่วงคิดราย กม.)
  // ─────────────────────────────────────────────────────────────
  if (cfg?.pricingStrategy === 'BRACKET_AND_PER_KM') {
    const tiers = parseSlidePricingTiers(cfg);
    if (tiers.length > 0) {
      const matched =
        tiers.find((t) => t.maxKm === null || dist <= t.maxKm) || tiers[tiers.length - 1];

      if (typeof matched.perKmRate === 'number') {
        const rate = matched.perKmRate;
        const costPerCar = Math.round(dist * rate);
        const formulaBadge =
          matched.badge || `กม.ละ ${rate.toLocaleString()} บาท (${dist.toFixed(0)} กม.)`;
        const formulaDetail = matched.detail
          ? `${matched.detail} (${dist.toFixed(1)} กม. × ${rate})`
          : `คิดอัตรากิโลเมตรละ ${rate.toLocaleString()} บาท (${dist.toFixed(1)} กม. × ${rate})`;

        return {
          supplierCode,
          supplierName,
          costPerCar,
          totalCost: costPerCar * cars,
          formulaBadge,
          formulaDetail,
          pricingType: 'PER_KM',
          isSpecialQuote: false,
          isSpecialZoneInvolved,
          isBranchToBranch,
          distanceKm: dist,
          carCount: cars,
        };
      }

      const costPerCar = Math.round(matched.cost ?? 0);
      const rangeText =
        matched.maxKm !== null ? `${matched.minKm}-${matched.maxKm} กม.` : `>${matched.minKm} กม.`;
      const formulaBadge = matched.badge || `เหมา ${rangeText} ฿${costPerCar.toLocaleString()}`;
      const formulaDetail =
        matched.detail || `ระยะทาง ${rangeText} คิดเหมาจ่ายตามสัญญา ${costPerCar.toLocaleString()} บาท/คัน`;

      return {
        supplierCode,
        supplierName,
        costPerCar,
        totalCost: costPerCar * cars,
        formulaBadge,
        formulaDetail,
        pricingType: 'BRACKET_FIXED',
        isSpecialQuote: false,
        isSpecialZoneInvolved,
        isBranchToBranch,
        distanceKm: dist,
        carCount: cars,
      };
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Strategy 2: FLAT_BRANCH_AND_TIER_TABLE (เหมาสาขา/โซนพิเศษ + ตารางขั้นบันไดส่งมอบ)
  // ─────────────────────────────────────────────────────────────
  if (cfg?.pricingStrategy === 'FLAT_BRANCH_AND_TIER_TABLE') {
    if (isBranchToBranch) {
      if (isSpecialZoneInvolved && typeof cfg.specialZoneFlatRate === 'number') {
        const cost = cfg.specialZoneFlatRate;
        const zoneText = cfg.specialZoneLabel || specialZone;
        return {
          supplierCode,
          supplierName,
          costPerCar: cost,
          totalCost: cost * cars,
          formulaBadge: `ย้ายระหว่างสาขา (${zoneText}) ฿${cost.toLocaleString()}`,
          formulaDetail: `เหมาจ่ายย้ายระหว่างสาขา (${zoneText}) ${cost.toLocaleString()} บาท/เที่ยว/คัน`,
          pricingType: 'FLAT_BRANCH',
          isSpecialQuote: false,
          isSpecialZoneInvolved: true,
          isBranchToBranch: true,
          distanceKm: dist,
          carCount: cars,
        };
      }

      if (typeof cfg.branchFlatRate === 'number') {
        const cost = cfg.branchFlatRate;
        return {
          supplierCode,
          supplierName,
          costPerCar: cost,
          totalCost: cost * cars,
          formulaBadge: `ย้ายระหว่างสาขา (มาตรฐาน) ฿${cost.toLocaleString()}`,
          formulaDetail: `เหมาจ่ายย้ายระหว่างสาขาทั่วไป ${cost.toLocaleString()} บาท/เที่ยว/คัน`,
          pricingType: 'FLAT_BRANCH',
          isSpecialQuote: false,
          isSpecialZoneInvolved: false,
          isBranchToBranch: true,
          distanceKm: dist,
          carCount: cars,
        };
      }
    }

    const tiers = parseSlidePricingTiers(cfg);
    if (typeof cfg.maxTierKm === 'number' && dist > cfg.maxTierKm) {
      const baseCost = cfg.overMaxFallbackCost ?? tiers[tiers.length - 1]?.cost ?? 0;
      return {
        supplierCode,
        supplierName,
        costPerCar: baseCost,
        totalCost: baseCost * cars,
        formulaBadge: `ระยะทางเกิน ${cfg.maxTierKm.toLocaleString()} กม. (ติดต่อราคาพิเศษ)`,
        formulaDetail: `ระยะทางขนส่งมากกว่า ${cfg.maxTierKm.toLocaleString()} กม. ตามสัญญาต้องติดต่อขอราคาพิเศษ (แสดงราคาฐาน ฿${baseCost.toLocaleString()})`,
        pricingType: 'SPECIAL_QUOTE',
        isSpecialQuote: true,
        isSpecialZoneInvolved,
        isBranchToBranch: false,
        distanceKm: dist,
        carCount: cars,
      };
    }

    if (tiers.length > 0) {
      const matchedTier =
        tiers.find((t) => dist >= t.minKm && (t.maxKm === null || dist <= t.maxKm)) ||
        (dist <= tiers[0].minKm ? tiers[0] : tiers[tiers.length - 1]);
      const tierCost = Math.round(matchedTier.cost ?? 0);
      const rangeText =
        matchedTier.maxKm !== null
          ? `${matchedTier.minKm}-${matchedTier.maxKm} กม.`
          : `>${matchedTier.minKm} กม.`;
      return {
        supplierCode,
        supplierName,
        costPerCar: tierCost,
        totalCost: tierCost * cars,
        formulaBadge: matchedTier.badge || `ส่งบ้านลูกค้า (${rangeText}) ฿${tierCost.toLocaleString()}`,
        formulaDetail:
          matchedTier.detail ||
          `อัตราค่าบริการส่งมอบ/ปลายทางอิสระ ระยะทาง ${dist.toFixed(1)} กม. (ช่วง ${rangeText}) = ${tierCost.toLocaleString()} บาท/คัน`,
        pricingType: 'BRACKET_FIXED',
        isSpecialQuote: false,
        isSpecialZoneInvolved,
        isBranchToBranch: false,
        distanceKm: dist,
        carCount: cars,
      };
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Strategy 3 / Fallback: PER_KM
  // ─────────────────────────────────────────────────────────────
  const perKmRate = cfg?.defaultPerKmRate ?? DEFAULT_FALLBACK_PER_KM;
  const minCost = cfg?.minCost ?? DEFAULT_FALLBACK_MIN_COST;
  const fallbackCost = Math.max(minCost, Math.round(dist * perKmRate));

  return {
    supplierCode: cfg ? supplierCode : 'CUSTOM',
    supplierName,
    costPerCar: fallbackCost,
    totalCost: fallbackCost * cars,
    formulaBadge: `ประมาณการ ${perKmRate.toLocaleString()} บ./กม. (${dist.toFixed(0)} กม.)`,
    formulaDetail: `คำนวณตามระยะทางมาตรฐาน: ${dist.toFixed(1)} กม. × ${perKmRate.toLocaleString()} บาท (ขั้นต่ำ ${minCost.toLocaleString()} บาท)`,
    pricingType: 'PER_KM',
    isSpecialQuote: false,
    isSpecialZoneInvolved,
    isBranchToBranch,
    distanceKm: dist,
    carCount: cars,
  };
}

/**
 * แนะนำ Supplier รถสไลด์จากโซนของสาขาต้นทาง/ปลายทาง (`Branch.zoneCode`)
 * โดยจับคู่กับ `SlidePricingConfig.recommendedZones` ในฐานข้อมูล
 */
export function getRecommendedSlideSupplier(
  originZoneCode?: string | null,
  destZoneCode?: string | null,
  suppliers: RecommendableSlideSupplier[] = []
): {
  recommendedCode: string;
  reason: string;
} | null {
  const activeZones = [normalizeZone(originZoneCode), normalizeZone(destZoneCode)].filter(Boolean);
  const configured = suppliers.filter(
    (s) => s.slidePricingConfig && s.slidePricingConfig.isActive !== false
  );
  if (configured.length === 0) return null;

  // 1. ค้นหาคู่ค้าที่ระบุโซนตรงกับต้นทางหรือปลายทางแบบเฉพาะเจาะจงก่อน (ที่ไม่ใช่ DEFAULT)
  for (const zone of activeZones) {
    const specificMatch = configured.find((s) => {
      const zones = parseZoneList(s.slidePricingConfig?.recommendedZones);
      return zones.includes(zone) && !zones.includes('DEFAULT');
    });
    if (specificMatch) {
      return {
        recommendedCode: specificMatch.code,
        reason:
          specificMatch.slidePricingConfig?.recommendReason ||
          `แนะนำสำหรับเส้นทางในโซน ${zone}`,
      };
    }
  }

  // 2. ค้นหาคู่ค้าที่ระบุโซนตรงรวมถึงคู่ค้าที่มี DEFAULT
  for (const zone of activeZones) {
    const generalMatch = configured.find((s) =>
      parseZoneList(s.slidePricingConfig?.recommendedZones).includes(zone)
    );
    if (generalMatch) {
      return {
        recommendedCode: generalMatch.code,
        reason:
          generalMatch.slidePricingConfig?.recommendReason ||
          'แนะนำสำหรับเส้นทางนี้',
      };
    }
  }

  // 3. Fallback ไปคู่ค้าที่ตั้งค่า DEFAULT
  const defaultSupplier = configured.find((s) =>
    parseZoneList(s.slidePricingConfig?.recommendedZones).includes('DEFAULT')
  );
  if (defaultSupplier) {
    return {
      recommendedCode: defaultSupplier.code,
      reason:
        defaultSupplier.slidePricingConfig?.recommendReason ||
        'แนะนำสำหรับเส้นทางทั่วไปและส่งมอบลูกค้า',
    };
  }

  return null;
}
