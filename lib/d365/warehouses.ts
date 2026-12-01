/**
 * ยูทิลิตี้รหัสคลังสินค้า D365 (InventLocationId / WarehouseId)
 * ข้อมูลคลังสินค้าจริงทั้งหมดอ่านจากตาราง `D365Warehouse` และ `Branch.defaultWarehouseId` ในฐานข้อมูล
 * โมดูลนี้เป็น pure functions ไม่ผูกกับ server-only modules ใช้ได้ทั้ง client และ server
 */

export interface D365WarehouseOption {
  warehouseId: string;
  warehouseName: string;
  dataAreaId: string;
  showroomBranchCode?: string | null;
  isPrimary?: boolean;
}

/** รูปแบบรหัสคลังที่ยอมรับ (ตัวอักษร/ตัวเลข/ขีด ไม่เกิน 20 ตัว) */
export const D365_WAREHOUSE_ID_PATTERN = /^[A-Za-z0-9_-]{1,20}$/;

export function normalizeWarehouseId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isValidWarehouseId(value: unknown): boolean {
  return D365_WAREHOUSE_ID_PATTERN.test(normalizeWarehouseId(value));
}

/**
 * กรองและเรียงลำดับรายการคลัง D365 ประจำสาขา
 * - หากข้อมูลจาก DB มีการระบุ `showroomBranchCode` หรือ `isPrimary` จะกรองเฉพาะคลังของสาขานั้น
 * - หากยังไม่ได้ระบุ mapping เลย จะคืนทุกคลังของบริษัทนั้นโดยเรียงคลังหลักขึ้นก่อน
 */
export function sortWarehouseOptionsForBranch(
  branchCode: string | null | undefined,
  items: Array<{
    warehouseId: string;
    warehouseName: string;
    dataAreaId?: string;
    showroomBranchCode?: string | null;
    isPrimary?: boolean;
  }>,
  primaryWarehouseId?: string | null
): D365WarehouseOption[] {
  const code = (branchCode || '').trim().toUpperCase();
  const explicitMain = (primaryWarehouseId || '').trim();

  const hasShowroomMapping = items.some((item) => Boolean(item.showroomBranchCode?.trim()));

  const branchMatched = hasShowroomMapping
    ? items.filter((item) => {
        const wh = item.warehouseId.trim();
        const showroom = item.showroomBranchCode?.trim().toUpperCase();
        if (showroom && code && showroom === code) return true;
        if (item.isPrimary && (!item.dataAreaId || item.dataAreaId.trim().toUpperCase() === code)) return true;
        if (explicitMain && wh === explicitMain) return true;
        return false;
      })
    : items;

  const sourceList = branchMatched.length > 0 ? branchMatched : items;
  const deduped = new Map<string, D365WarehouseOption>();

  for (const item of sourceList) {
    const wh = item.warehouseId.trim();
    if (!wh || deduped.has(wh)) continue;
    const isPrimary = Boolean(item.isPrimary || (explicitMain && wh === explicitMain));
    deduped.set(wh, {
      warehouseId: wh,
      warehouseName: item.warehouseName?.trim() || wh,
      dataAreaId: (item.dataAreaId || code || '').trim().toUpperCase(),
      showroomBranchCode: item.showroomBranchCode ?? null,
      isPrimary,
    });
  }

  return Array.from(deduped.values()).sort((a, b) => {
    if (a.isPrimary && !b.isPrimary) return -1;
    if (!a.isPrimary && b.isPrimary) return 1;
    if (explicitMain) {
      if (a.warehouseId === explicitMain && b.warehouseId !== explicitMain) return -1;
      if (b.warehouseId === explicitMain && a.warehouseId !== explicitMain) return 1;
    }
    return a.warehouseId.localeCompare(b.warehouseId);
  });
}

/**
 * คลังปลายทางของใบงานสไลด์: ใช้ค่าที่ผู้สั่งงานระบุ (`destWarehouseId`) ก่อน
 * หากไม่มี (ใบงานเก่า) ใช้ `defaultWarehouseId` ของสาขาปลายทางจาก DB
 */
export function resolveJobDestWarehouse(job: {
  destWarehouseId?: string | null;
  destBranch?: { code?: string | null; defaultWarehouseId?: string | null } | null;
}): string | null {
  const explicit = job.destWarehouseId?.trim();
  if (explicit) return explicit;
  const branchDefault = job.destBranch?.defaultWarehouseId?.trim();
  return branchDefault || null;
}

/**
 * แปลงรหัสคลัง D365 (`InventLocationId`) เป็นรหัสสาขาที่รถจอดอยู่
 * โดยเทียบกับตาราง mapping ที่โหลดมาจากคอลัมน์ `D365Warehouse.showroomBranchCode` ในฐานข้อมูล
 */
export function getBranchCodeFromD365Warehouse(
  warehouseId?: string | null,
  showroomMap?: Map<string, string> | Record<string, string> | null
): string | null {
  const wh = warehouseId?.trim();
  if (!wh || !showroomMap) return null;
  if (showroomMap instanceof Map) {
    return showroomMap.get(wh) ?? showroomMap.get(wh.toUpperCase()) ?? null;
  }
  return showroomMap[wh] ?? showroomMap[wh.toUpperCase()] ?? null;
}
