import { prisma } from '@/lib/prisma';
import { getFailedAttemptFee, isFailedAttemptJob } from '@/lib/slide-failed-attempt';
import { getD365Config, getD365Token, D365Error, fetchWithTimeout } from './client';
import { D365_SERVICE_ITEMS, getD365ServiceItem } from './service-items';

/** เวลารอ D365 ตอบการสร้าง PO (ทำเบื้องหลังหลังอนุมัติ จึงไม่บล็อกผู้ใช้ — เผื่อเวลาให้ D365 Sandbox cold-start + Confirm PO ได้สูงสุด 120 วินาที) */
const PO_REQUEST_TIMEOUT_MS = 120_000;
/** สถานะ PENDING ค้างนานเกินนี้ ถือว่าการส่งรอบนั้นหลุด (เช่น server restart) → ส่งใหม่ได้ */
const PO_PENDING_STALE_MS = 4 * 60_000;

/**
 * ค้นหา PO ใน D365 OData ที่อาจถูกสร้างไปแล้วแต่การเชื่อมต่อตัดก่อน (Timeout)
 * จับคู่ด้วย: บริษัท (dataAreaId) + รหัสคู่ค้า + วันที่ + รายการสินค้าบริการและราคาในแต่ละ Line
 * และตรวจสอบว่าเลข PO นั้นยังไม่เคยผูกกับใบงานอื่นในระบบของเรา
 */
async function findUnlinkedPoInD365(params: {
  company: string;
  vendorAccount: string;
  accountingDatePrefix: string; // YYYY-MM-DD
  serviceItemNumber: string;
  expectedPrices: number[];
}): Promise<string | null> {
  const { company, vendorAccount, accountingDatePrefix, expectedPrices } = params;
  if (expectedPrices.length === 0) return null;

  try {
    const cfg = getD365Config();
    const token = await getD365Token();
    const dataArea = company.toLowerCase().replace(/'/g, "''");
    const safeVendor = vendorAccount.replace(/'/g, "''");

    const filter = encodeURIComponent(
      `dataAreaId eq '${dataArea}' and OrderVendorAccountNumber eq '${safeVendor}'`
    );
    const headersUrl = `${cfg.baseUrl}/data/PurchaseOrderHeadersV2?cross-company=true&$filter=${filter}&$top=5&$orderby=PurchaseOrderNumber%20desc&$select=PurchaseOrderNumber,AccountingDate`;
    const headersRes = await fetchWithTimeout(
      headersUrl,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      },
      20_000
    );
    if (!headersRes.ok) return null;

    const headersJson = (await headersRes.json().catch(() => ({}))) as {
      value?: Array<{ PurchaseOrderNumber?: string; AccountingDate?: string }>;
    };
    const candidates = (headersJson.value || []).filter(
      (h) =>
        h.PurchaseOrderNumber &&
        typeof h.AccountingDate === 'string' &&
        h.AccountingDate.startsWith(accountingDatePrefix)
    );
    if (candidates.length === 0) return null;

    // ตรวจสอบเลข PO ที่ผูกกับใบงานในระบบแล้วด้วย query เดียว (แทนการ query ทีละรายการในลูป)
    const candidatePoNumbers = candidates.map((c) => c.PurchaseOrderNumber!);
    const linkedJobs = await prisma.job.findMany({
      where: { d365PoNumber: { in: candidatePoNumbers } },
      select: { d365PoNumber: true },
    });
    const linkedPoSet = new Set(
      linkedJobs.map((j) => j.d365PoNumber).filter((po): po is string => Boolean(po))
    );

    for (const candidate of candidates) {
      const poNumber = candidate.PurchaseOrderNumber!;
      // ข้ามถ้าเลข PO นี้ผูกกับใบงานอื่นในระบบไปแล้ว
      if (linkedPoSet.has(poNumber)) continue;

      // ตรวจสอบรายการสินค้าและราคาใน PurchaseOrderLinesV2 ให้ตรงกับจำนวนคันและราคาในใบงาน
      const safePo = poNumber.replace(/'/g, "''");
      const lineFilter = encodeURIComponent(
        `dataAreaId eq '${dataArea}' and PurchaseOrderNumber eq '${safePo}'`
      );
      const linesUrl = `${cfg.baseUrl}/data/PurchaseOrderLinesV2?cross-company=true&$filter=${lineFilter}&$select=ItemNumber,PurchasePrice,LineAmount`;
      const linesRes = await fetchWithTimeout(
        linesUrl,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        },
        20_000
      );
      if (!linesRes.ok) continue;

      const linesJson = (await linesRes.json().catch(() => ({}))) as {
        value?: Array<{ ItemNumber?: string; PurchasePrice?: number; LineAmount?: number }>;
      };
      const lines = linesJson.value || [];
      if (lines.length !== expectedPrices.length) continue;

      const allLinesMatch = expectedPrices.every((expectedPrice, idx) => {
        const line = lines[idx];
        return (
          line &&
          Boolean(line.ItemNumber) &&
          Math.abs((line.PurchasePrice ?? line.LineAmount ?? 0) - expectedPrice) < 0.01
        );
      });
      if (allLinesMatch) {
        return poNumber;
      }
    }
  } catch (err) {
    console.warn('[D365 PO] ไม่สามารถตรวจสอบ PO ตกค้างจาก OData ได้:', err);
  }
  return null;
}

export { D365_SERVICE_ITEMS, getD365ServiceItem };

/** ชื่อผู้อนุมัติคงที่ (Approval) สำหรับส่งเปิด PO ไป D365 ทุกสาขา (ไม่กระทบเส้น GR) */
export const D365_PO_FIXED_APPROVAL = 'นายภาณุเดช เอมจันทรา';

export interface GmInspectorUser {
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
}

/** แปลงข้อมูลผู้ใช้ GM เป็นชื่อสำหรับส่งในฟิลด์ Inspector ของ D365 PO */
export function formatGmInspectorName(user?: GmInspectorUser | null): string {
  if (!user) return '';
  const first = (user.firstName || '').trim();
  const last = (user.lastName || '').trim();
  const fullName = [first, last].filter(Boolean).join(' ');
  if (fullName) return fullName.slice(0, 100);
  return (user.displayName || '').trim().slice(0, 100);
}

/**
 * ค้นหาชื่อผู้สั่งงานสำหรับส่งในฟิลด์ Admin ของ D365 PO
 * ใช้ชื่อที่แสดง (displayName) ของผู้สั่งงาน (requestedById) เป็นหลัก และ fallback เป็น job.requestedBy
 */
export async function resolvePoAdminName(params: {
  requestedById?: string | null;
  requestedBy?: string | null;
}): Promise<string> {
  if (params.requestedById) {
    const requester = await prisma.user.findUnique({
      where: { id: params.requestedById },
      select: { displayName: true, firstName: true, lastName: true },
    });
    const displayName = (requester?.displayName || '').trim();
    if (displayName) return displayName.slice(0, 100);
    const fullName = [(requester?.firstName || '').trim(), (requester?.lastName || '').trim()]
      .filter(Boolean)
      .join(' ');
    if (fullName) return fullName.slice(0, 100);
  }
  return (params.requestedBy || '').trim().slice(0, 100);
}

/**
 * แปลงค่า job.approvedBy (ซึ่งอาจมีรูปแบบ "<ชื่อสาขา/ส่วนกลาง> (<ชื่อผู้อนุมัติ>)")
 * ให้เหลือเฉพาะชื่อผู้กดอนุมัติที่สะอาดสำหรับส่งในฟิลด์ Buyer ของ D365 PO และ GR
 */
export function formatApprovedByBuyerName(
  approvedBy?: string | null,
  branchLabels?: Array<string | null | undefined>
): string {
  const raw = (approvedBy || '').trim();
  if (!raw) return '';

  const knownPrefixes = [
    'ส่วนกลาง',
    ...(branchLabels || []).map((b) => (b || '').trim()).filter(Boolean),
  ];

  if (raw.endsWith(')')) {
    for (const prefix of knownPrefixes) {
      const marker = `${prefix} (`;
      if (raw.startsWith(marker)) {
        const inner = raw.slice(marker.length, -1).trim();
        if (inner) return inner.slice(0, 100);
      }
    }
    // รองรับกรณีชื่อสาขาอื่นในเครือ (เช่น งานข้ามสาขาที่สาขาปลายทางเป็นคนกดอนุมัติ)
    const corpMatch = raw.match(/^(?:GOLD INTEGRATE|EV7|GI\d*)\b[^(]*\((.+)\)$/i);
    if (corpMatch?.[1]?.trim()) {
      return corpMatch[1].trim().slice(0, 100);
    }
  }

  return raw.slice(0, 100);
}

/**
 * ค้นหาชื่อผู้จัดการทั่วไป (GM) ที่ดูแลสาขาที่เปิด PO เพื่อส่งในฟิลด์ Inspector
 * หาเฉพาะผู้ใช้ role = 'GM' ที่ active และถูกผูกกับสาขานั้น (ผ่าน UserBranch หรือ User.branchId)
 * ไม่ดึงบัญชี GM ระดับบริษัทที่ไม่ได้ผูกสาขา — หากสาขายังไม่มี GM คืนค่าว่าง ""
 */
export async function resolveBranchGmInspector(branchId?: string | null): Promise<string> {
  if (!branchId) return '';
  const gmUser = await prisma.user.findFirst({
    where: {
      role: 'GM',
      isActive: true,
      OR: [
        { managedBranches: { some: { branchId } } },
        { branchId },
      ],
    },
    select: { firstName: true, lastName: true, displayName: true },
    orderBy: { createdAt: 'asc' },
  });
  return formatGmInspectorName(gmUser);
}

/** ชื่อระบบต้นทาง (System) ที่ส่งไปใน PO แยกตามประเภทงาน */
export const D365_SYSTEM_NAMES = {
  CAR_WASH: 'Car wash',
  VEHICLE_SLIDE: 'Car slide',
  WINDOW_FILM: 'Car film',
} as const;

export function getD365SystemName(jobType: string): string {
  return D365_SYSTEM_NAMES[jobType as keyof typeof D365_SYSTEM_NAMES] ?? 'SupplierJob';
}

/**
 * คำนวณกลุ่มภาษีขายของรายการสินค้า (Lines[].ItemSalesTaxGroup)
 * - ไม่มี VAT (NO_VAT): ส่ง 'NOVAT'
 * - มี VAT (VAT_7):
 *   - ล้างรถ (CAR_WASH) และ รถสไลด์ (VEHICLE_SLIDE): ส่ง 'UNDUE-P'
 *   - ติดฟิล์ม (WINDOW_FILM): ส่ง 'DUE'
 */
export function getD365ItemSalesTaxGroup(jobType: string, vatType?: string | null): string {
  if (vatType !== 'VAT_7') {
    return 'NOVAT';
  }
  if (jobType === 'WINDOW_FILM') {
    return 'DUE';
  }
  return 'UNDUE-P';
}

/**
 * ค่า PaymentType ที่รองรับตาม Spec API: Purchase order ของ D365
 * - 7D, 15D, 30D, 45D, 60D, 90D = เครดิตตามจำนวนวัน
 * - Cash = เงินสด (0 วัน)
 * - IMMEDIATE = จ่ายทันที (0 วัน)
 */
export const D365_PAYMENT_TYPES = [
  '7D',
  '15D',
  '30D',
  '45D',
  '60D',
  '90D',
  'Cash',
  'IMMEDIATE',
] as const;

export type D365PaymentType = (typeof D365_PAYMENT_TYPES)[number];

const D365_PAYMENT_TYPE_BY_UPPER: Record<string, D365PaymentType> = Object.fromEntries(
  D365_PAYMENT_TYPES.map((code) => [code.toUpperCase(), code])
);

/**
 * แปลงรหัส paymentTerms ให้เป็นรูปแบบมาตรฐานตาม Spec D365 (7D, 15D, 30D, 45D, 60D, 90D, Cash, IMMEDIATE)
 * หากไม่อยู่ในรายการที่รองรับหรือเป็นค่าว่าง จะคืนค่าว่าง ""
 */
export function normalizeD365PaymentType(paymentTerms?: string | null): D365PaymentType | '' {
  const compact = (paymentTerms || '').trim().replace(/\s+/g, '').toUpperCase();
  if (!compact) return '';
  return D365_PAYMENT_TYPE_BY_UPPER[compact] ?? '';
}

/**
 * คืนค่า PaymentType สำหรับส่งใน payload createPurchaseOrder ไปยัง D365
 * - ค่าเริ่มต้น (D365_SEND_PAYMENT_TYPE !== 'true'): ส่ง "" เพื่อให้ D365 ดึง Terms of payment จาก Vendor Master อัตโนมัติ
 * - เมื่อตั้งค่า D365_SEND_PAYMENT_TYPE="true" (หลังฝั่ง D365 เปิดรองรับตาม Spec แล้ว): ส่งค่ามาตรฐานตาม D365_PAYMENT_TYPES
 */
export function resolveD365PoPaymentType(
  paymentTerms?: string | null,
  sendPaymentType: boolean = process.env.D365_SEND_PAYMENT_TYPE === 'true'
): string {
  if (!sendPaymentType) return '';
  return normalizeD365PaymentType(paymentTerms);
}

/**
 * แปลงรหัสเงื่อนไขการชำระเงิน (paymentTerms) จาก D365 เป็นจำนวนวันเครดิตสำหรับคำนวณ DueDate
 * - "Cash" / "IMMEDIATE" / "0D" → 0 วัน
 * - "7D", "15D", "30D", "45D", "60D", "90D" → 7, 15, 30, 45, 60, 90 วัน
 * - ไม่มีค่า / รูปแบบไม่รู้จัก → ค่าเริ่มต้น 30 วัน
 */
export function parsePaymentTermsDays(paymentTerms?: string | null): number {
  const raw = (paymentTerms || '').trim();
  if (!raw) return 30;
  if (/^(cash|immediate)$/i.test(raw)) return 0;
  const dayMatch = raw.match(/^(\d+)\s*d$/i);
  if (dayMatch) return Number(dayMatch[1]);
  return 30;
}

export interface D365PurchaseOrderLine {
  DiscountAmount?: number;
  DiscountPercent?: number;
  ExteriorColor?: string;
  InteriorColor?: string;
  ItemSalesTaxGroup?: string;
  ItemNumber: string;
  Model?: string;
  MotorNo?: string;
  Price: number;
  Quantity: number;
  SerialNo?: string;
  Series?: string;
  SiteId?: string;
  Unit?: string;
  Remark?: string;
  WarehouseId?: string;
}

export interface D365PurchaseOrderPayload {
  Bank?: string;
  Company: string;
  System?: string;
  DealerId?: string;
  DeliveryDate: string;
  DueDate: string;
  FloorPlanId?: string;
  PaymentType?: string;
  PoDMS?: string;
  ReceiveDMS?: string;
  PoGiCore: string;
  SiteId: string;
  ValueDate: string;
  VendorAccount: string;
  WarehouseId?: string;
  Admin?: string;
  Buyer?: string;
  Inspector?: string;
  Approval?: string;
  InclTax?: string;
  Remark?: string;
  Lines: D365PurchaseOrderLine[];
}

export interface D365PurchaseOrderResponse {
  $id?: string;
  Status: 'Success' | 'Failed' | string;
  PurchId?: string;
  Message?: string;
}

export interface SendPoOptions {
  trigger?: 'AUTO_INVOICE' | 'AUTO_APPROVE' | 'MANUAL_RETRY';
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  /** true เมื่อผู้เรียกจอง d365PoStatus='PENDING' แบบ atomic ไว้ก่อนแล้ว */
  alreadyClaimed?: boolean;
  /** ค่า d365PoStatus ก่อนผู้เรียกจองเป็น PENDING — ใช้ตัดสินใจรัน OData recovery เมื่อเคย FAILED */
  previousPoStatus?: string | null;
}

async function recordD365PoLog(entry: {
  jobId: string;
  jobNumber: string;
  jobType: string;
  trigger: string;
  companyCode?: string | null;
  branchName?: string | null;
  supplierId?: string | null;
  supplierCode?: string | null;
  supplierName?: string | null;
  vendorAccount?: string | null;
  vin?: string | null;
  itemNumber?: string | null;
  amount?: number | null;
  status: 'SUCCESS' | 'FAILED';
  purchId?: string | null;
  httpStatus?: number | null;
  message?: string | null;
  requestUrl?: string | null;
  requestPayload?: string | null;
  responseBody?: string | null;
  durationMs?: number | null;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
}) {
  try {
    await prisma.d365PoLog.create({
      data: {
        jobId: entry.jobId,
        jobNumber: entry.jobNumber,
        jobType: entry.jobType,
        trigger: entry.trigger,
        companyCode: entry.companyCode ?? null,
        branchName: entry.branchName ?? null,
        supplierCode: entry.supplierCode ?? null,
        supplierName: entry.supplierName ?? null,
        vendorAccount: entry.vendorAccount ?? null,
        vin: entry.vin ?? null,
        itemNumber: entry.itemNumber ?? null,
        amount: entry.amount ?? null,
        status: entry.status,
        purchId: entry.purchId ?? null,
        httpStatus: entry.httpStatus ?? null,
        message: entry.message ?? null,
        requestUrl: entry.requestUrl ?? null,
        requestPayload: entry.requestPayload ?? null,
        responseBody: entry.responseBody ?? null,
        durationMs: entry.durationMs ?? null,
        actorId: entry.actorId ?? null,
        actorName: entry.actorName ?? null,
        actorRole: entry.actorRole ?? null,
      },
    });
  } catch (logErr) {
    console.error('[D365 PO] ไม่สามารถบันทึก D365PoLog ลงฐานข้อมูลได้:', logErr);
  }
}

/**
 * ฟังก์ชันสร้างและส่ง Purchase Order (PO) ไปยัง D365 F&O
 * เมื่อสร้างเสร็จจะบันทึกเลข PO (PurchId) และสถานะลงในตาราง Job และบันทึก Log ทุกครั้งลงตาราง D365PoLog
 */
export async function sendJobToD365PurchaseOrder(
  jobId: string,
  options?: SendPoOptions
): Promise<{
  success: boolean;
  purchId?: string;
  message: string;
}> {
  const startTime = Date.now();
  const trigger = options?.trigger || 'AUTO_INVOICE';

  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: {
      supplier: true,
      branch: true,
      pickupBranch: true,
      company: true,
      vehicle: true,
      carWashItems: {
        include: {
          vehicle: true,
        },
      },
    },
  });

  if (!job) {
    return { success: false, message: 'ไม่พบข้อมูลใบสั่งงาน' };
  }

  // ป้องกันการสร้าง PO ซ้ำ หากใบงานนี้ได้รับเลข PO จาก D365 ไปเรียบร้อยแล้ว
  if (job.d365PoNumber) {
    return { success: true, purchId: job.d365PoNumber, message: `ใบงานนี้มีเลข PO แล้ว (${job.d365PoNumber})` };
  }

  const actorId = options?.actorId ?? null;
  const actorName = options?.actorName ?? job.approvedBy ?? null;
  const actorRole = options?.actorRole ?? null;

  // คัดกรองรายการรถที่ปฏิบัติงานจริงในใบงาน (ไม่รวมคันที่ยกเลิก)
  const completedOrApprovedItems = (job.carWashItems || []).filter(
    (i) => i.status === 'COMPLETED' || i.status === 'APPROVED'
  );
  const activeItems =
    completedOrApprovedItems.length > 0
      ? completedOrApprovedItems
      : (job.carWashItems || []).filter((i) => i.status !== 'CANCELLED');

  const allVins =
    activeItems.length > 0
      ? activeItems.map((i) => (i.vin || '').trim()).filter(Boolean)
      : job.vin
        ? [job.vin.trim()]
        : [];
  const vin = allVins.join(', ');
  // เที่ยวเปล่า (สไลด์ไม่สำเร็จ): 1 Line ยอดต่อใบงาน (ค่าเริ่มต้น 500 หรือยอดที่แก้ไขก่อนอนุมัติ) ใช้ ItemNumber เดียวกับงานสไลด์
  const isFailedAttempt = isFailedAttemptJob(job);
  const price = isFailedAttempt
    ? getFailedAttemptFee(job)
    : activeItems.length > 0
      ? activeItems.reduce((sum, i) => sum + (i.unitPrice ?? 0), 0)
      : (job.actualCost ?? job.estimatedCost ?? 0);
  const serviceItemNumber = getD365ServiceItem(job.jobType, job.costCenter, {
    destBranchId: job.destBranchId,
    customDestAddress: job.customDestAddress,
    transferReason: job.transferReason,
    carWashItems: activeItems,
  });
  const systemName = getD365SystemName(job.jobType);

  // ค้นหา "สาขาที่เป็นเจ้าของรถต้นสังกัด" (Original Vehicle Owner Branch) เพื่อใช้ยิงเปิด PO และรับผิดชอบค่าใช้จ่ายใน D365
  // ลำดับความสำคัญ:
  // 1) d365SiteId ของรถในใบงาน (รหัสสาขาเจ้าของรถ Original ที่ไม่เปลี่ยนแม้รถจะย้ายสาขา)
  // 2) สาขาต้นทาง (originBranch) กรณีงานรถสไลด์ที่รถไม่มี d365SiteId
  // 3) สาขาของใบงาน (job.branch)
  const itemWithSite = activeItems.find((i) => i.vehicle?.d365SiteId?.trim());
  const ownerSiteCode = (
    itemWithSite?.vehicle?.d365SiteId ||
    job.vehicle?.d365SiteId ||
    ''
  )
    .trim()
    .toUpperCase();

  let poBranch: { id: string; code: string; name: string } | null = null;
  if (ownerSiteCode) {
    poBranch = await prisma.branch.findFirst({
      where: { code: ownerSiteCode },
      select: { id: true, code: true, name: true },
    });
  }
  if (!poBranch) {
    if (job.jobType === 'VEHICLE_SLIDE' && job.pickupBranch) {
      poBranch = { id: job.pickupBranch.id, code: job.pickupBranch.code, name: job.pickupBranch.name };
    } else if (job.branch) {
      poBranch = { id: job.branch.id, code: job.branch.code, name: job.branch.name };
    }
  }

  const poBranchId = poBranch?.id || job.branchId;
  const poBranchName = poBranch?.name || job.branch?.name;
  const d365Company = poBranch?.code?.trim() || ownerSiteCode || job.branch?.code?.trim() || null;

  // ตรวจสอบรหัสคู่ค้าใน D365 ของสาขาเจ้าของรถ (แต่ละบริษัท/สาขามีรหัส Vendor ไม่เหมือนกัน — ไม่มีการใช้รหัสสาขาอื่นแทน)
  const branchVendor = job.supplierId && poBranchId
    ? await prisma.supplierVendorCode.findUnique({
        where: { supplierId_branchId: { supplierId: job.supplierId, branchId: poBranchId } },
      })
    : null;
  const vendorAccount = branchVendor?.vendorCode?.trim();
  if (!vendorAccount) {
    const errorMsg = `Supplier "${job.supplier?.name || '-'}" ยังไม่มีรหัส Vendor D365 ของสาขาเจ้าของรถ ${d365Company || '-'}`;
    await prisma.job.update({
      where: { id: jobId },
      data: {
        d365PoStatus: 'FAILED',
        d365PoMessage: errorMsg,
        d365PoSentAt: new Date(),
      },
    });
    await recordD365PoLog({
      jobId: job.id,
      jobNumber: job.jobNumber,
      jobType: job.jobType,
      trigger,
      companyCode: d365Company,
      branchName: poBranchName,
      supplierId: job.supplierId,
      supplierCode: job.supplier?.code,
      supplierName: job.supplier?.name,
      vendorAccount: null,
      vin,
      itemNumber: serviceItemNumber,
      amount: price,
      status: 'FAILED',
      message: errorMsg,
      durationMs: Date.now() - startTime,
      actorId,
      actorName,
      actorRole,
    });
    return { success: false, message: errorMsg };
  }

  // คำนวณวันที่และเงื่อนไขการชำระเงิน: ใช้ paymentTerms ของสาขาที่เปิด PO ก่อน แล้วค่อย fallback ไปค่ากลางของ Supplier
  const deliveryDateObj = job.completedAt || job.deliveryDateTime || job.createdAt || new Date();
  const deliveryDateStr = deliveryDateObj.toISOString().split('T')[0] + 'T00:00:00Z';

  const paymentTerms = (branchVendor?.paymentTerms || job.supplier?.paymentTerms || '').trim();
  const creditDays = parsePaymentTermsDays(paymentTerms);
  const dueDateObj = new Date(deliveryDateObj.getTime() + creditDays * 24 * 60 * 60 * 1000);
  const dueDateStr = dueDateObj.toISOString().split('T')[0] + 'T00:00:00Z';

  // เลือกรหัสสินค้าบริการ (Service Item) ตามประเภทงาน
  if (!serviceItemNumber) {
    const errorMsg = `ไม่พบรหัสสินค้า D365 สำหรับประเภทงาน "${job.jobType}"`;
    await prisma.job.update({
      where: { id: jobId },
      data: { d365PoStatus: 'FAILED', d365PoMessage: errorMsg, d365PoSentAt: new Date() },
    });
    await recordD365PoLog({
      jobId: job.id,
      jobNumber: job.jobNumber,
      jobType: job.jobType,
      trigger,
      companyCode: d365Company,
      branchName: poBranchName,
      supplierId: job.supplierId,
      supplierCode: job.supplier?.code,
      supplierName: job.supplier?.name,
      vendorAccount,
      vin,
      itemNumber: null,
      amount: price,
      status: 'FAILED',
      message: errorMsg,
      durationMs: Date.now() - startTime,
      actorId,
      actorName,
      actorRole,
    });
    return { success: false, message: errorMsg };
  }

  // เปิด PO ตามสาขา: Company และ SiteId ใช้รหัสสาขาเดียวกัน (เช่น GI02 = มีนบุรี)
  // รหัสสาขาในระบบตรงกับรหัสบริษัท (Legal Entity) ใน D365
  if (!d365Company) {
    const errorMsg = 'ใบงานนี้ไม่มีรหัสสาขา ไม่สามารถระบุบริษัทใน D365 ได้';
    await prisma.job.update({
      where: { id: jobId },
      data: { d365PoStatus: 'FAILED', d365PoMessage: errorMsg, d365PoSentAt: new Date() },
    });
    await recordD365PoLog({
      jobId: job.id,
      jobNumber: job.jobNumber,
      jobType: job.jobType,
      trigger,
      companyCode: null,
      branchName: poBranchName,
      supplierId: job.supplierId,
      supplierCode: job.supplier?.code,
      supplierName: job.supplier?.name,
      vendorAccount,
      vin,
      itemNumber: serviceItemNumber,
      amount: price,
      status: 'FAILED',
      message: errorMsg,
      durationMs: Date.now() - startTime,
      actorId,
      actorName,
      actorRole,
    });
    return { success: false, message: errorMsg };
  }

  // ประเภท VAT ตามคู่ค้า (Supplier): มี VAT (VAT_7) = '1', ไม่มี VAT (NO_VAT) = '0'
  const inclTax = job.supplier?.vatType === 'VAT_7' ? '1' : '0';
  const itemSalesTaxGroup = getD365ItemSalesTaxGroup(job.jobType, job.supplier?.vatType);

  // สร้าง Lines ตามจำนวนรถในใบงาน (1 คัน = 1 Line) พร้อมใส่เลขตัวถัง (VIN) ในฟิลด์ Remark
  // ยกเว้นเที่ยวเปล่า: 1 Line ต่อใบงาน (ไม่คูณจำนวนคัน)
  const poLines: D365PurchaseOrderLine[] =
    activeItems.length > 0 && !isFailedAttempt
      ? activeItems.map((item) => ({
          DiscountAmount: 0,
          DiscountPercent: 0,
          ExteriorColor: '',
          InteriorColor: '',
          ItemSalesTaxGroup: itemSalesTaxGroup,
          ItemNumber: serviceItemNumber,
          Model: '',
          MotorNo: '',
          Price: item.unitPrice ?? 0,
          Quantity: 1,
          SerialNo: '',
          Series: '',
          SiteId: '',
          Unit: 'Unit',
          Remark: (item.vin || '').trim(),
          WarehouseId: '',
        }))
      : [
          {
            DiscountAmount: 0,
            DiscountPercent: 0,
            ExteriorColor: '',
            InteriorColor: '',
            ItemSalesTaxGroup: itemSalesTaxGroup,
            ItemNumber: serviceItemNumber,
            Model: '',
            MotorNo: '',
            Price: price,
            Quantity: 1,
            SerialNo: '',
            Series: '',
            SiteId: '',
            Unit: 'Unit',
            Remark: (isFailedAttempt ? `เที่ยวเปล่า: ${vin}` : (job.vin || '').trim()).slice(0, 250),
            WarehouseId: '',
          },
        ];

  // Header Remark: งานรถสไลด์ (VEHICLE_SLIDE) ส่งชื่อลูกค้า / ผู้ติดต่อปลายทาง (contactPerson)
  const headerRemark =
    job.jobType === 'VEHICLE_SLIDE' ? (job.contactPerson || '').trim().slice(0, 250) : '';

  // ชื่อผู้สั่งงาน (Admin): ใช้ชื่อที่แสดง (displayName) ของผู้สั่งงาน (fallback เป็น job.requestedBy)
  // ชื่อผู้จัดซื้อ (Buyer): ใช้ชื่อผู้กดอนุมัติงาน (job.approvedBy)
  // ชื่อผู้ตรวจสอบ (Inspector): ดึงชื่อ GM ที่ดูแลสาขาที่เปิด PO (ถ้าสาขายังไม่ได้ผูก GM จะส่ง "")
  const [adminName, inspectorName] = await Promise.all([
    resolvePoAdminName({ requestedById: job.requestedById, requestedBy: job.requestedBy }),
    resolveBranchGmInspector(poBranchId),
  ]);
  const buyerName = formatApprovedByBuyerName(job.approvedBy, [
    job.branch?.name,
    job.branch?.code,
    job.pickupBranch?.name,
    job.pickupBranch?.code,
    poBranchName,
    d365Company,
  ]);

  const payload: D365PurchaseOrderPayload = {
    Bank: '',
    Company: d365Company,
    System: systemName,
    DealerId: '',
    DeliveryDate: deliveryDateStr,
    DueDate: dueDateStr,
    ValueDate: deliveryDateStr,
    FloorPlanId: '',
    PaymentType: resolveD365PoPaymentType(paymentTerms), // ตอนนี้ส่ง "" (D365_SEND_PAYMENT_TYPE=false) — เมื่อ D365 เปิดรองรับตาม Spec แล้วตั้ง D365_SEND_PAYMENT_TYPE=true เพื่อส่ง 7D/15D/30D/45D/60D/90D/Cash/IMMEDIATE
    PoDMS: job.jobNumber, // D365 บังคับต้องมีค่า (ห้ามว่าง) — ใช้เลขที่ใบงานเดียวกับ PoGiCore
    ReceiveDMS: '',
    PoGiCore: job.jobNumber,
    SiteId: d365Company,
    VendorAccount: vendorAccount,
    WarehouseId: '',
    Admin: adminName,
    Buyer: buyerName,
    Inspector: inspectorName,
    Approval: D365_PO_FIXED_APPROVAL,
    InclTax: inclTax,
    Remark: headerRemark,
    Lines: poLines,
  };
  const payloadJson = JSON.stringify(payload);

  const previousPoStatus = options?.previousPoStatus ?? job.d365PoStatus;
  let prewarmedToken: string | null = null;

  if (options?.alreadyClaimed) {
    // ผู้เรียกจองสถานะ PENDING แบบ atomic ไว้เรียบร้อยแล้ว — เตรียม Token ล่วงหน้าอย่างเดียว
    prewarmedToken = await getD365Token().catch(() => null);
  } else {
    // จองสิทธิ์การส่ง (PENDING) แบบ atomic ควบคู่กับการเตรียม Token ล่วงหน้าแบบขนาน (Parallel)
    const [claimed, token] = await Promise.all([
      prisma.job.updateMany({
        where: {
          id: jobId,
          d365PoNumber: null,
          OR: [
            { d365PoStatus: null },
            { d365PoStatus: { not: 'PENDING' } },
            { d365PoSentAt: null },
            { d365PoSentAt: { lt: new Date(Date.now() - PO_PENDING_STALE_MS) } },
          ],
        },
        data: {
          d365PoStatus: 'PENDING',
          d365PoMessage: 'กำลังส่งเปิดใบสั่งซื้อไปยัง D365...',
          d365PoSentAt: new Date(),
          updatedAt: new Date(),
        },
      }),
      getD365Token().catch(() => null),
    ]);
    prewarmedToken = token;
    if (claimed.count === 0) {
      return { success: false, message: 'ใบงานนี้กำลังส่งเปิด PO ไปยัง D365 อยู่ กรุณารอสักครู่แล้วรีเฟรชหน้าจอ' };
    }
  }

  const accountingDatePrefix = deliveryDateStr.slice(0, 10);

  let poRequestSent = false;
  let requestUrl: string | null = null;
  try {
    // หากเป็นการกดส่งซ้ำหลังจากครั้งก่อนเคยล้มเหลว/Timeout → เช็กใน D365 OData ก่อนว่ามี PO ที่สร้างสำเร็จไปแล้วแต่ไม่ได้รับเลขกลับมาหรือไม่
    if (previousPoStatus === 'FAILED') {
      const existingPurchId = await findUnlinkedPoInD365({
        company: d365Company,
        vendorAccount,
        accountingDatePrefix,
        serviceItemNumber,
        expectedPrices: poLines.map((l) => l.Price),
      });
      if (existingPurchId) {
        const msg = `Created & confirmed PO ${existingPurchId} (ซิงค์จาก D365)`;
        await Promise.all([
          prisma.job.update({
            where: { id: jobId },
            data: {
              d365PoNumber: existingPurchId,
              d365PoStatus: 'SUCCESS',
              d365PoMessage: msg,
              d365PoSentAt: new Date(),
            },
          }),
          recordD365PoLog({
            jobId: job.id,
            jobNumber: job.jobNumber,
            jobType: job.jobType,
            trigger: 'ODATA_RECOVERY',
            companyCode: d365Company,
            branchName: poBranchName,
            supplierId: job.supplierId,
            supplierCode: job.supplier?.code,
            supplierName: job.supplier?.name,
            vendorAccount,
            vin,
            itemNumber: serviceItemNumber,
            amount: price,
            status: 'SUCCESS',
            purchId: existingPurchId,
            httpStatus: 200,
            message: msg,
            requestPayload: payloadJson,
            durationMs: Date.now() - startTime,
            actorId,
            actorName,
            actorRole,
          }),
        ]);
        console.log(`[D365 PO] พบ PO เดิมใน D365 สำหรับใบงาน ${job.jobNumber}: ${existingPurchId}`);
        return { success: true, purchId: existingPurchId, message: `ซิงค์เลข PO ${existingPurchId} จาก D365 สำเร็จ` };
      }
    }

    const cfg = getD365Config();
    const token = prewarmedToken || (await getD365Token());
    const url = `${cfg.baseUrl}/api/services/MIS_PurchImportSvcGroup/MIS_PurchImportSvc/createPurchaseOrder`;
    requestUrl = url;

    console.log(`[D365 PO] กำลังส่งใบงาน ${job.jobNumber} ไป D365...`, { url, company: d365Company, jobType: job.jobType, itemNumber: serviceItemNumber, vendorAccount, price, inclTax });

    poRequestSent = true;
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: payloadJson,
    }, PO_REQUEST_TIMEOUT_MS);

    const rawResponseText = await res.text().catch(() => '');
    let json: D365PurchaseOrderResponse;
    try {
      json = JSON.parse(rawResponseText);
    } catch {
      json = {
        Status: 'Failed',
        Message: `HTTP ${res.status}: ไม่สามารถอ่าน JSON ตอบกลับได้`,
      };
    }

    if (res.ok && json.Status === 'Success' && json.PurchId) {
      const successMsg = json.Message || 'สร้าง PO ใน D365 สำเร็จ';
      await Promise.all([
        prisma.job.update({
          where: { id: jobId },
          data: {
            d365PoNumber: json.PurchId,
            d365PoStatus: 'SUCCESS',
            d365PoMessage: successMsg,
            d365PoSentAt: new Date(),
          },
        }),
        recordD365PoLog({
          jobId: job.id,
          jobNumber: job.jobNumber,
          jobType: job.jobType,
          trigger,
          companyCode: d365Company,
          branchName: poBranchName,
          supplierId: job.supplierId,
          supplierCode: job.supplier?.code,
          supplierName: job.supplier?.name,
          vendorAccount,
          vin,
          itemNumber: serviceItemNumber,
          amount: price,
          status: 'SUCCESS',
          purchId: json.PurchId,
          httpStatus: res.status,
          message: successMsg,
          requestUrl: url,
          requestPayload: payloadJson,
          responseBody: rawResponseText,
          durationMs: Date.now() - startTime,
          actorId,
          actorName,
          actorRole,
        }),
      ]);
      console.log(`[D365 PO] สำเร็จ! ใบงาน ${job.jobNumber} ได้รับ PO: ${json.PurchId}`);
      return { success: true, purchId: json.PurchId, message: successMsg };
    } else {
      const errMsg = json.Message || `HTTP ${res.status}: สร้าง PO ใน D365 ไม่สำเร็จ`;
      await Promise.all([
        prisma.job.update({
          where: { id: jobId },
          data: {
            d365PoStatus: 'FAILED',
            d365PoMessage: errMsg,
            d365PoSentAt: new Date(),
          },
        }),
        recordD365PoLog({
          jobId: job.id,
          jobNumber: job.jobNumber,
          jobType: job.jobType,
          trigger,
          companyCode: d365Company,
          branchName: poBranchName,
          supplierId: job.supplierId,
          supplierCode: job.supplier?.code,
          supplierName: job.supplier?.name,
          vendorAccount,
          vin,
          itemNumber: serviceItemNumber,
          amount: price,
          status: 'FAILED',
          purchId: null,
          httpStatus: res.status,
          message: errMsg,
          requestUrl: url,
          requestPayload: payloadJson,
          responseBody: rawResponseText,
          durationMs: Date.now() - startTime,
          actorId,
          actorName,
          actorRole,
        }),
      ]);
      console.error(`[D365 PO] ล้มเหลว! ใบงาน ${job.jobNumber}: ${errMsg}`);
      return { success: false, message: errMsg };
    }
  } catch (err: unknown) {
    let errMsg = err instanceof Error ? err.message : String(err);
    if (poRequestSent && err instanceof D365Error && err.timedOut) {
      // รอให้ D365 ประมวลผลจบสักครู่ แล้วเช็ก OData ว่า PO ถูกสร้างสำเร็จไปแล้วหรือไม่
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      const recoveredPurchId = await findUnlinkedPoInD365({
        company: d365Company,
        vendorAccount,
        accountingDatePrefix,
        serviceItemNumber,
        expectedPrices: poLines.map((l) => l.Price),
      });
      if (recoveredPurchId) {
        const recoveredMsg = `Created & confirmed PO ${recoveredPurchId}`;
        await prisma.job.update({
          where: { id: jobId },
          data: {
            d365PoNumber: recoveredPurchId,
            d365PoStatus: 'SUCCESS',
            d365PoMessage: recoveredMsg,
            d365PoSentAt: new Date(),
          },
        });
        await recordD365PoLog({
          jobId: job.id,
          jobNumber: job.jobNumber,
          jobType: job.jobType,
          trigger: 'ODATA_RECOVERY',
          companyCode: d365Company,
          branchName: poBranchName,
          supplierId: job.supplierId,
          supplierCode: job.supplier?.code,
          supplierName: job.supplier?.name,
          vendorAccount,
          vin,
          itemNumber: serviceItemNumber,
          amount: price,
          status: 'SUCCESS',
          purchId: recoveredPurchId,
          httpStatus: 200,
          message: `${recoveredMsg} (กู้คืนหลัง Timeout)`,
          requestUrl,
          requestPayload: payloadJson,
          durationMs: Date.now() - startTime,
          actorId,
          actorName,
          actorRole,
        });
        console.log(`[D365 PO] กู้คืน PO หลัง Timeout สำเร็จ! ใบงาน ${job.jobNumber} ได้รับ PO: ${recoveredPurchId}`);
        return { success: true, purchId: recoveredPurchId, message: `สร้าง PO สำเร็จ (${recoveredPurchId})` };
      }

      // POST หมดเวลา ≠ D365 ไม่ได้สร้าง PO — เตือนให้ตรวจก่อนส่งซ้ำ กันเปิด PO ซ้ำ
      errMsg += ' — D365 อาจสร้าง PO ไปแล้ว กรุณาตรวจสอบใน D365 ก่อนกดส่งซ้ำ';
    }
    console.error(`[D365 PO] เกิดข้อผิดพลาดในการเชื่อมต่อ: ${errMsg}`);
    await prisma.job.update({
      where: { id: jobId },
      data: {
        d365PoStatus: 'FAILED',
        d365PoMessage: errMsg,
        d365PoSentAt: new Date(),
      },
    });
    await recordD365PoLog({
      jobId: job.id,
      jobNumber: job.jobNumber,
      jobType: job.jobType,
      trigger,
      companyCode: d365Company,
      branchName: poBranchName,
      supplierId: job.supplierId,
      supplierCode: job.supplier?.code,
      supplierName: job.supplier?.name,
      vendorAccount,
      vin,
      itemNumber: serviceItemNumber,
      amount: price,
      status: 'FAILED',
      purchId: null,
      httpStatus: err instanceof D365Error ? err.status : null,
      message: errMsg,
      requestUrl,
      requestPayload: payloadJson,
      durationMs: Date.now() - startTime,
      actorId,
      actorName,
      actorRole,
    });
    return { success: false, message: errMsg };
  }
}
