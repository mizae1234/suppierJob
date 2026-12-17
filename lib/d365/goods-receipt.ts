import { prisma } from '@/lib/prisma';
import { D365Error, fetchWithTimeout, getD365Config, getD365Token } from './client';
import {
  formatApprovedByBuyerName,
  resolveBranchGmInspector,
  resolvePoAdminName,
} from './po';

/**
 * D365 Receive GR (Goods Receipt) — Custom Service `RecieveConfirmation`
 * (D365 สะกด "Recieve" ใน URL — ห้ามแก้เป็น Receive)
 *
 * ส่งหลังเปิด PO สำเร็จตอนออกใบวางบิล โดยใช้เลขใบวางบิลเป็น `ReceivedNo`
 * D365 ตอบกลับเป็น Array เช่น [{ "Status": "Waiting", "Message": "Ref no.INV-... / Purchase order PO... is queued." }]
 * "Waiting" = รับเข้าคิวแล้ว (D365 จะประมวลผลเป็น Success เอง) → ถือว่าระบบเราส่งสำเร็จ
 */

const GR_SERVICE_PATH = '/api/services/MIS_PurchImportSvcGroup/MIS_RecieveImportSvc/RecieveConfirmation';
const GR_REQUEST_TIMEOUT_MS = 60_000;
/** PENDING ค้างนานเกินนี้ถือว่าหลุด (เช่น server restart) → จองใหม่ได้ */
export const GR_PENDING_STALE_MS = 3 * 60_000;
/** สถานะจาก D365 ที่ถือว่าส่งเข้าคิว/รับสินค้าสำเร็จ */
const D365_GR_OK_STATUSES = new Set(['WAITING', 'SUCCESS']);

export type GrStatus = 'PENDING' | 'SENT' | 'FAILED' | 'UNKNOWN';
export type GrTrigger = 'AUTO_INVOICE' | 'MANUAL_RETRY';

export interface D365GrSerial {
  ExteriorColor: string;
  InteriorColor: string;
  Model: string;
  MotorNo: string;
  Qty: number;
  SerialNo: string;
  Series: string;
  Warehouse: string;
}

export interface D365GrLine {
  ItemName: string;
  ItemNo: string;
  LineQtyReceived: number;
  PartNumber: string;
  PoLineNo: string;
  Serial: D365GrSerial[];
  Warehouse: string;
}

export interface D365GrConfirmation {
  PoNo: string;
  ReceivedDate: string;
  ReceivedNo: string;
  VendorCode: string;
  Type: string;
  Admin: string;
  Buyer: string;
  Inspector: string;
  Approval: string;
  Line: D365GrLine[];
}

export interface D365GrPayload {
  Company: string;
  ReceivedConfirmation: D365GrConfirmation[];
}

export interface GrLineSource {
  itemNumber: string;
  quantity: number;
}

/** ชื่อสินค้าบริการ (ItemName) ภาษาไทยตามประเภทงาน */
export function getGrItemName(jobType: string): string {
  if (jobType === 'VEHICLE_SLIDE') return 'บริการรถสไลด์';
  if (jobType === 'WINDOW_FILM') return 'บริการติดฟิล์ม';
  return 'บริการล้างรถ';
}

/**
 * แปลง `Lines[]` จาก payload ตอนเปิด PO (เก็บใน D365PoLog.requestPayload) เป็นแหล่งข้อมูลบรรทัด GR
 * ลำดับบรรทัดคงตามที่ส่งตอนเปิด PO → PoLineNo = 1, 2, 3...
 */
export function extractGrLinesFromPoPayload(requestPayload: string | null | undefined): GrLineSource[] {
  if (!requestPayload) return [];
  try {
    const parsed = JSON.parse(requestPayload) as { Lines?: Array<{ ItemNumber?: string; Quantity?: number }> };
    if (!Array.isArray(parsed.Lines)) return [];
    return parsed.Lines
      .map((l) => ({
        itemNumber: (l.ItemNumber || '').trim(),
        quantity: Number.isFinite(Number(l.Quantity)) && Number(l.Quantity) > 0 ? Number(l.Quantity) : 1,
      }))
      .filter((l) => Boolean(l.itemNumber));
  } catch {
    return [];
  }
}

export function buildGrPayload(input: {
  company: string;
  poNumber: string;
  receivedNo: string;
  receivedDate: Date;
  vendorCode: string;
  jobType: string;
  admin?: string | null;
  buyer?: string | null;
  inspector?: string | null;
  approval?: string | null;
  lines: GrLineSource[];
}): D365GrPayload {
  const itemName = getGrItemName(input.jobType);
  return {
    Company: input.company.trim().toUpperCase(),
    ReceivedConfirmation: [
      {
        PoNo: input.poNumber.trim(),
        ReceivedDate: input.receivedDate.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        ReceivedNo: input.receivedNo.trim(),
        VendorCode: input.vendorCode.trim(),
        Type: 'Purchase',
        Admin: (input.admin || '').trim().slice(0, 100),
        Buyer: (input.buyer || '').trim().slice(0, 100),
        Inspector: (input.inspector || '').trim().slice(0, 100),
        Approval: (input.approval || '').trim().slice(0, 100),
        Line: input.lines.map((l, idx) => ({
          ItemName: itemName,
          ItemNo: l.itemNumber,
          LineQtyReceived: l.quantity,
          PartNumber: '',
          PoLineNo: String(idx + 1),
          Serial: [
            {
              ExteriorColor: '',
              InteriorColor: '',
              Model: '',
              MotorNo: '',
              Qty: l.quantity,
              SerialNo: '',
              Series: '',
              Warehouse: '',
            },
          ],
          Warehouse: '',
        })),
      },
    ],
  };
}

/**
 * อ่านผลตอบกลับจาก RecieveConfirmation
 * สำเร็จเมื่อ HTTP 2xx และทุกรายการมี Status = Waiting หรือ Success
 */
export function parseGrResponse(
  httpOk: boolean,
  rawText: string
): { ok: boolean; d365Status: string | null; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, d365Status: null, message: 'ไม่สามารถอ่าน JSON ที่ D365 ตอบกลับได้' };
  }

  const items = (Array.isArray(parsed) ? parsed : [parsed]).filter(
    (x): x is { Status?: unknown; Message?: unknown } => Boolean(x) && typeof x === 'object'
  );

  if (items.length === 0) {
    return { ok: false, d365Status: null, message: 'D365 ตอบกลับข้อมูลว่าง' };
  }

  const statuses = items.map((i) => String(i.Status ?? '').trim());
  const messages = items.map((i) => String(i.Message ?? '').trim()).filter(Boolean);
  const allOk = statuses.every((s) => D365_GR_OK_STATUSES.has(s.toUpperCase()));

  return {
    ok: httpOk && allOk,
    d365Status: statuses.join(', ') || null,
    message: messages.join(' | ') || (allOk ? 'ส่งรับสินค้าเข้าคิว D365 แล้ว' : 'D365 ปฏิเสธการรับสินค้า'),
  };
}

async function recordGrLog(entry: {
  jobId: string;
  jobNumber: string;
  invoiceId?: string | null;
  invoiceNumber?: string | null;
  poNumber?: string | null;
  trigger: GrTrigger;
  companyCode?: string | null;
  vendorAccount?: string | null;
  status: Exclude<GrStatus, 'PENDING'>;
  d365Status?: string | null;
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
    await prisma.d365GrLog.create({ data: { ...entry } });
  } catch (err) {
    console.error('[D365 GR] ไม่สามารถบันทึก D365GrLog ได้:', err);
  }
}

export interface SendGrOptions {
  trigger: GrTrigger;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  /** อนุญาตส่งซ้ำเมื่อสถานะ UNKNOWN (Timeout) — ต้องยืนยันว่าตรวจใน D365 แล้ว */
  allowUnknown?: boolean;
}

export interface SendGrResult {
  success: boolean;
  status: GrStatus | 'SKIPPED';
  message: string;
  receivedNo?: string;
}

/**
 * ส่งรับสินค้า (GR) ของใบงานไปยัง D365 พร้อมกันส่งซ้ำ:
 * 1) ตรวจเงื่อนไข: มีเลข PO + ผูกกับใบวางบิลแล้ว
 * 2) จองสิทธิ์ atomic (d365GrStatus → PENDING) — ถ้า SENT แล้ว / PENDING ยังไม่หมดอายุ / UNKNOWN (ไม่ได้ยืนยัน) จะไม่ยิง
 * 3) สร้าง payload จากบรรทัด PO ที่เปิดสำเร็จ (D365PoLog.requestPayload)
 * 4) ยิง D365 และบันทึกผลลง Job + D365GrLog
 */
export async function sendJobToD365GoodsReceipt(
  jobId: string,
  options: SendGrOptions
): Promise<SendGrResult> {
  const startTime = Date.now();

  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: {
      invoice: { select: { id: true, invoiceNumber: true, invoiceDate: true } },
      branch: { select: { code: true, name: true } },
    },
  });
  if (!job) return { success: false, status: 'FAILED', message: 'ไม่พบใบงาน' };
  if (!job.d365PoNumber) {
    return { success: false, status: 'FAILED', message: 'ใบงานนี้ยังไม่มีเลข PO จึงยังส่งรับสินค้า (GR) ไม่ได้' };
  }
  if (!job.invoice) {
    return { success: false, status: 'FAILED', message: 'ใบงานนี้ยังไม่ได้ออกใบวางบิล จึงยังส่งรับสินค้า (GR) ไม่ได้' };
  }
  if (job.d365GrStatus === 'SENT') {
    return {
      success: true,
      status: 'SKIPPED',
      message: `ส่งรับสินค้า (GR) ไปแล้ว (${job.d365GrRef || job.invoice.invoiceNumber})`,
      receivedNo: job.d365GrRef || job.invoice.invoiceNumber,
    };
  }

  const receivedNo = job.invoice.invoiceNumber;
  const staleCutoff = new Date(Date.now() - GR_PENDING_STALE_MS);
  const claimableStatuses: Array<string | null> = [null, 'FAILED'];
  if (options.allowUnknown) claimableStatuses.push('UNKNOWN');

  // จองสิทธิ์แบบ atomic — กันกดเบิ้ล / หลายแท็บ / ยิงซ้อนกับออกบิลอัตโนมัติ
  const claimed = await prisma.job.updateMany({
    where: {
      id: jobId,
      d365PoNumber: { not: null },
      OR: [
        { d365GrStatus: null },
        { d365GrStatus: { in: claimableStatuses.filter((s): s is string => s !== null) } },
        { d365GrStatus: 'PENDING', d365GrSentAt: { lt: staleCutoff } },
      ],
    },
    data: {
      d365GrStatus: 'PENDING',
      d365GrRef: receivedNo,
      d365GrMessage: 'กำลังส่งรับสินค้า (GR) ไปยัง D365...',
      d365GrSentAt: new Date(),
    },
  });

  if (claimed.count === 0) {
    const latest = await prisma.job.findUnique({ where: { id: jobId }, select: { d365GrStatus: true } });
    if (latest?.d365GrStatus === 'UNKNOWN') {
      return {
        success: false,
        status: 'UNKNOWN',
        message: 'การส่ง GR ครั้งก่อนไม่ได้รับคำตอบจาก D365 — กรุณาตรวจสอบใน D365 ก่อนยืนยันส่งซ้ำ',
      };
    }
    return { success: false, status: 'PENDING', message: 'ใบงานนี้กำลังส่งรับสินค้า (GR) อยู่ หรือส่งไปแล้ว' };
  }

  const finalize = async (
    status: Exclude<GrStatus, 'PENDING'>,
    message: string,
    extra: {
      d365Status?: string | null;
      httpStatus?: number | null;
      requestUrl?: string | null;
      requestPayload?: string | null;
      responseBody?: string | null;
      companyCode?: string | null;
      vendorAccount?: string | null;
    } = {}
  ): Promise<SendGrResult> => {
    await prisma.job.update({
      where: { id: jobId },
      data: { d365GrStatus: status, d365GrMessage: message.slice(0, 1000), d365GrSentAt: new Date() },
    });
    await recordGrLog({
      jobId,
      jobNumber: job.jobNumber,
      invoiceId: job.invoice?.id,
      invoiceNumber: receivedNo,
      poNumber: job.d365PoNumber,
      trigger: options.trigger,
      status,
      message,
      durationMs: Date.now() - startTime,
      actorId: options.actorId,
      actorName: options.actorName,
      actorRole: options.actorRole,
      ...extra,
    });
    return { success: status === 'SENT', status, message, receivedNo };
  };

  // ดึงบรรทัด PO + บริษัท/Vendor จาก Log ที่เปิด PO สำเร็จ (ให้ตรงกับ PO เป๊ะ)
  const poLog = await prisma.d365PoLog.findFirst({
    where: { jobId, status: 'SUCCESS', purchId: job.d365PoNumber },
    orderBy: { createdAt: 'desc' },
    select: { companyCode: true, vendorAccount: true, requestPayload: true },
  });

  const company = poLog?.companyCode?.trim();
  const vendorCode = poLog?.vendorAccount?.trim();
  const lines = extractGrLinesFromPoPayload(poLog?.requestPayload);

  if (!company || !vendorCode || lines.length === 0) {
    return finalize(
      'FAILED',
      `ไม่พบข้อมูลบรรทัด PO ${job.d365PoNumber} ในประวัติการเปิด PO จึงสร้างข้อมูลรับสินค้า (GR) ไม่ได้`,
      { companyCode: company ?? null, vendorAccount: vendorCode ?? null }
    );
  }

  // หาสาขาที่เปิด PO (ตาม companyCode ของ PO) เพื่อดึงชื่อ GM ประจำสาขาสำหรับ Inspector & Approval
  // และดึงชื่อผู้สั่งงาน (Display Name) สำหรับ Admin
  const poBranch = await prisma.branch.findFirst({
    where: { code: company.toUpperCase() },
    select: { id: true },
  });
  const [adminName, gmName] = await Promise.all([
    resolvePoAdminName({ requestedById: job.requestedById, requestedBy: job.requestedBy }),
    resolveBranchGmInspector(poBranch?.id || job.branchId),
  ]);
  const buyerName = formatApprovedByBuyerName(job.approvedBy, [
    job.branch?.name,
    job.branch?.code,
    company,
  ]);

  const payload = buildGrPayload({
    company,
    poNumber: job.d365PoNumber,
    receivedNo,
    receivedDate: job.invoice.invoiceDate,
    vendorCode,
    jobType: job.jobType,
    admin: adminName,
    buyer: buyerName,
    inspector: gmName,
    approval: gmName,
    lines,
  });
  const payloadJson = JSON.stringify(payload);
  let requestUrl: string | null = null;
  let requestSent = false;

  try {
    const cfg = getD365Config();
    const token = await getD365Token();
    requestUrl = `${cfg.baseUrl}${GR_SERVICE_PATH}`;
    requestSent = true;

    const res = await fetchWithTimeout(
      requestUrl,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: payloadJson,
      },
      GR_REQUEST_TIMEOUT_MS
    );
    const rawText = await res.text().catch(() => '');
    const parsed = parseGrResponse(res.ok, rawText);
    const message = parsed.ok
      ? parsed.message
      : `${parsed.message}${res.ok ? '' : ` (HTTP ${res.status})`}`;

    console.log(`[D365 GR] ใบงาน ${job.jobNumber} PO ${job.d365PoNumber} (${receivedNo}):`, parsed);

    return finalize(parsed.ok ? 'SENT' : 'FAILED', message, {
      d365Status: parsed.d365Status,
      httpStatus: res.status,
      requestUrl,
      requestPayload: payloadJson,
      responseBody: rawText,
      companyCode: company,
      vendorAccount: vendorCode,
    });
  } catch (err) {
    const baseMsg = err instanceof Error ? err.message : String(err);
    // ส่งคำขอออกไปแล้วแต่หมดเวลา → D365 อาจรับเข้าคิวแล้ว ห้าม retry อัตโนมัติ
    const isTimeout = requestSent && err instanceof D365Error && err.timedOut;
    return finalize(
      isTimeout ? 'UNKNOWN' : 'FAILED',
      isTimeout
        ? `${baseMsg} — D365 อาจรับรายการเข้าคิวแล้ว กรุณาตรวจสอบใน D365 ก่อนส่งซ้ำ`
        : baseMsg,
      {
        httpStatus: err instanceof D365Error ? err.status ?? null : null,
        requestUrl,
        requestPayload: payloadJson,
        companyCode: company,
        vendorAccount: vendorCode,
      }
    );
  }
}
