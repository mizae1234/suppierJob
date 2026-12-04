/**
 * Helper กลางสำหรับตรวจสอบ "สาขาเจ้าของรถต้นสังกัด" (Original Vehicle Owner Branch)
 * เพื่อป้องกันการรวมรถจากต่างนิติบุคคล (Legal Entity ใน D365) ไว้ในใบงานเดียวกัน
 * เนื่องจาก 1 ใบงาน = 1 D365 PO = 1 ใบวางบิล = 1 GR
 *
 * ใช้ร่วมกันได้ทั้งฝั่ง Backend (API) และ Frontend (UI)
 */

export function normalizeBranchCode(code?: string | null): string | null {
  const cleaned = code?.trim().toUpperCase();
  return cleaned ? cleaned : null;
}

export interface VehicleOwnerBranchSource {
  vin?: string;
  /** รหัสสาขา/บริษัทเจ้าของรถต้นสังกัดจาก D365 (Vehicle.d365SiteId) */
  d365SiteId?: string | null;
  /** รหัสสาขาเจ้าของรถ (เช่น Vehicle.ownerBranchCode หรือจาก D365 SI lookup) */
  ownerBranchCode?: string | null;
  /** รหัสสาขาที่รถจอดอยู่ปัจจุบัน (Vehicle.currentBranch.code) */
  currentBranchCode?: string | null;
  /** รหัสสาขาสำรองของใบงาน/สาขาที่สั่งงาน (เช่น รถลูกค้า Service นอกสต็อกที่ยังไม่มีใน DB) */
  fallbackBranchCode?: string | null;
}

/**
 * หา "รหัสสาขาเจ้าของรถต้นสังกัด" ที่จะใช้เปิด PO ใน D365
 * ลำดับความสำคัญตรงกับ lib/d365/po.ts:
 * 1) d365SiteId (ไม่เปลี่ยนแม้รถจะถูกสไลด์ไปจอดสาขาอื่น)
 * 2) ownerBranchCode (ค่าที่ map จาก D365 / SI lookup)
 * 3) currentBranchCode (รถที่ไม่มี d365SiteId เช่น รถ manual / service ที่ผูกสาขา)
 * 4) fallbackBranchCode (สาขาที่สั่งงาน เช่น รถลูกค้า Service นอกสต็อก)
 */
export function resolveEffectiveOwnerBranchCode(source: VehicleOwnerBranchSource): string | null {
  return (
    normalizeBranchCode(source.d365SiteId) ||
    normalizeBranchCode(source.ownerBranchCode) ||
    normalizeBranchCode(source.currentBranchCode) ||
    normalizeBranchCode(source.fallbackBranchCode)
  );
}

export interface OwnerBranchValidationResult {
  valid: boolean;
  /** รหัสสาขาเจ้าของรถเพียงสาขาเดียว (เมื่อ valid และพบอย่างน้อย 1 สาขา) */
  ownerBranchCode: string | null;
  /** รายชื่อรหัสสาขาเจ้าของรถทั้งหมดที่พบ (ไม่ซ้ำ เรียงตามลำดับที่เจอ) */
  ownerBranchCodes: string[];
}

/**
 * ตรวจสอบว่ารถทั้งหมดในรายการมีสาขาเจ้าของรถต้นสังกัดเดียวกันหรือไม่
 */
export function validateSameOwnerBranch(
  entries: VehicleOwnerBranchSource[]
): OwnerBranchValidationResult {
  const seen: string[] = [];
  const seenSet = new Set<string>();

  for (const entry of entries) {
    const code = resolveEffectiveOwnerBranchCode(entry);
    if (code && !seenSet.has(code)) {
      seenSet.add(code);
      seen.push(code);
    }
  }

  return {
    valid: seen.length <= 1,
    ownerBranchCode: seen.length === 1 ? seen[0] : null,
    ownerBranchCodes: seen,
  };
}

export function buildMixedOwnerBranchError(
  jobType: 'CAR_WASH' | 'VEHICLE_SLIDE',
  ownerBranchCodes: string[]
): string {
  const branchList = ownerBranchCodes.length > 0 ? ` (${ownerBranchCodes.join(', ')})` : '';
  if (jobType === 'CAR_WASH') {
    return `ไม่สามารถสั่งล้างรถที่มีสาขาเจ้าของรถต่างกันในใบงานเดียวกันได้${branchList} กรุณาแยกใบงานตามสาขาเจ้าของรถเพื่อให้เปิด PO ใน D365 ได้ถูกต้อง`;
  }
  return `ไม่สามารถสั่งสไลด์รถที่มีสาขาเจ้าของรถต่างกันในใบงานเดียวกันได้${branchList} กรุณาแยกใบงานตามสาขาเจ้าของรถ`;
}

export function buildAddMixedOwnerBranchError(
  existingOwnerCode: string | null,
  ownerBranchCodes: string[]
): string {
  const branchList = ownerBranchCodes.length > 0 ? ` (${ownerBranchCodes.join(', ')})` : '';
  if (existingOwnerCode) {
    return `ไม่สามารถเพิ่มรถต่างสาขาเจ้าของรถเข้าใบงานนี้ได้ (ใบงานนี้เป็นของสาขา ${existingOwnerCode} แต่พบสาขา${branchList}) กรุณาสร้างใบงานแยกตามสาขาเจ้าของรถ`;
  }
  return `ไม่สามารถรวมรถที่มีสาขาเจ้าของรถต่างกันในใบงานเดียวกันได้${branchList} กรุณาสร้างใบงานแยกตามสาขาเจ้าของรถ`;
}
