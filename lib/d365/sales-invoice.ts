import { D365Error, fetchWithTimeout, getD365Config, getD365Token, isD365Configured } from './client';
import { parseProductName, D365_DEFAULT_COLOR } from './vehicle-mapper';

const SALES_INVOICE_SERVICE_PATH =
  '/api/services/MIS_InterfaceServiceGroup/MIS_InterfaceService/getInvoiceBySerial';

/** Timeout ต่อ 1 บริษัทสำหรับ getInvoiceBySerial (25 วินาที) */
const SALES_INVOICE_TIMEOUT_MS = 25_000;
/** เก็บผลลัพธ์ค้นหา SI ไว้ในหน่วยความจำ 5 นาที (ทำให้ POST /api/jobs ตรวจซ้ำได้ทันทีใน 0ms) */
const CACHE_TTL_MS = 5 * 60_000;
/** จำนวนบริษัทที่ค้นหาพร้อมกันเมื่อต้อง fallback ค้นหาข้ามบริษัท */
const SEARCH_CONCURRENCY = 4;

export interface RawD365SalesInvoiceLine {
  $id?: string;
  LineNum?: number;
  ItemId?: string | null;
  ItemName?: string | null;
  Qty?: number;
  Unit?: string | null;
  SerialId?: string | null;
  MotorNo?: string | null;
  Warehouse?: string | null;
}

export interface RawD365SalesInvoice {
  $id?: string;
  InvoiceId?: string | null;
  InvoiceDate?: string | null;
  SalesId?: string | null;
  CustAccount?: string | null;
  CustName?: string | null;
  CurrencyCode?: string | null;
  IsCreditNote?: boolean | null;
  Lines?: RawD365SalesInvoiceLine[] | null;
}

export interface RawD365SalesInvoiceResponse {
  $id?: string;
  Status?: boolean;
  Message?: string | null;
  Company?: string | null;
  SerialId?: string | null;
  Invoices?: RawD365SalesInvoice[] | null;
}

export interface D365SalesInvoiceRecord {
  invoiceId: string;
  invoiceDate: string | null;
  salesId: string | null;
  custAccount: string | null;
  custName: string | null;
  currencyCode: string | null;
  isCreditNote: boolean;
  company: string;
  serialId: string;
  itemId: string | null;
  itemName: string | null;
  model: string | null;
  color: string | null;
  motorNo: string | null;
  warehouseId: string | null;
}

export type SalesInvoiceLookupStatus = 'FOUND' | 'CREDIT_NOTE_ONLY' | 'NOT_FOUND';

export interface ActiveSalesInvoiceSelection {
  status: SalesInvoiceLookupStatus;
  primaryInvoice: D365SalesInvoiceRecord | null;
  allSalesInvoices: D365SalesInvoiceRecord[];
  creditNoteInvoices: D365SalesInvoiceRecord[];
  message: string;
}

export interface D365SalesInvoiceLookupResult extends ActiveSalesInvoiceSelection {
  found: boolean;
  serialId: string;
  searchedCompanies: string[];
  cached?: boolean;
}

/**
 * แปลง 1 Sales Invoice จาก D365 เป็นข้อมูลรถ + บิลขายที่พร้อมใช้งาน
 */
export function parseInvoiceVehicleDetails(
  invoice: RawD365SalesInvoice,
  company: string,
  serialId: string
): D365SalesInvoiceRecord | null {
  const invoiceId = (invoice.InvoiceId || '').trim();
  if (!invoiceId) return null;

  const cleanSerial = serialId.trim().toUpperCase();
  const cleanCompany = company.trim().toUpperCase();
  const lines = Array.isArray(invoice.Lines) ? invoice.Lines : [];
  const matchedLine =
    lines.find((l) => (l.SerialId || '').trim().toUpperCase() === cleanSerial) || lines[0] || null;

  const itemId = matchedLine?.ItemId?.trim() || null;
  const itemName = matchedLine?.ItemName?.trim() || null;
  const parsed = parseProductName(itemName);

  return {
    invoiceId,
    invoiceDate: invoice.InvoiceDate?.trim() || null,
    salesId: invoice.SalesId?.trim() || null,
    custAccount: invoice.CustAccount?.trim() || null,
    custName: invoice.CustName?.trim() || null,
    currencyCode: invoice.CurrencyCode?.trim() || null,
    isCreditNote: Boolean(invoice.IsCreditNote),
    company: cleanCompany,
    serialId: cleanSerial,
    itemId,
    itemName,
    model: parsed?.model || itemName || null,
    color: parsed?.color && parsed.color !== D365_DEFAULT_COLOR ? parsed.color : null,
    motorNo: matchedLine?.MotorNo?.trim() || null,
    warehouseId: matchedLine?.Warehouse?.trim() || null,
  };
}

function compareInvoicesDesc(a: D365SalesInvoiceRecord, b: D365SalesInvoiceRecord): number {
  const dateA = a.invoiceDate || '';
  const dateB = b.invoiceDate || '';
  if (dateA !== dateB) return dateB.localeCompare(dateA);
  return b.invoiceId.localeCompare(a.invoiceId);
}

/**
 * คัดกรองและเลือกบิลขายที่มีผลจริง (กรอง IsCreditNote ออก)
 * - หากพบเฉพาะใบลดหนี้ หรือจำนวนใบลดหนี้ >= จำนวนบิลขาย (หักล้างกันหมด) → คืน CREDIT_NOTE_ONLY
 * - หากพบบิลขายที่มีผล → คืน FOUND โดยเรียง InvoiceDate ล่าสุดขึ้นก่อน
 */
export function selectActiveSalesInvoice(
  rawInvoices: RawD365SalesInvoice[] | null | undefined,
  company: string,
  serialId: string
): ActiveSalesInvoiceSelection {
  const normalized = (Array.isArray(rawInvoices) ? rawInvoices : [])
    .map((inv) => parseInvoiceVehicleDetails(inv, company, serialId))
    .filter((inv): inv is D365SalesInvoiceRecord => Boolean(inv));

  if (normalized.length === 0) {
    return {
      status: 'NOT_FOUND',
      primaryInvoice: null,
      allSalesInvoices: [],
      creditNoteInvoices: [],
      message: `ไม่พบใบขาย (Sales Invoice) ใน D365 สำหรับเลขตัวถัง ${serialId.trim().toUpperCase()}`,
    };
  }

  const sales = normalized.filter((inv) => !inv.isCreditNote).sort(compareInvoicesDesc);
  const creditNotes = normalized.filter((inv) => inv.isCreditNote).sort(compareInvoicesDesc);

  if (sales.length === 0) {
    return {
      status: 'CREDIT_NOTE_ONLY',
      primaryInvoice: null,
      allSalesInvoices: [],
      creditNoteInvoices: creditNotes,
      message: `พบเฉพาะใบลดหนี้ (Credit Note: ${creditNotes[0].invoiceId}) ในบริษัท ${company.toUpperCase()} — ไม่ใช่ใบขายที่มีผล`,
    };
  }

  if (creditNotes.length >= sales.length) {
    return {
      status: 'CREDIT_NOTE_ONLY',
      primaryInvoice: null,
      allSalesInvoices: sales,
      creditNoteInvoices: creditNotes,
      message: `ใบขายของรถคันนี้ในบริษัท ${company.toUpperCase()} ถูกยกเลิก/ออกใบลดหนี้แล้ว (${creditNotes[0].invoiceId}) — ไม่สามารถใช้เป็นหลักฐานตัดขายได้`,
    };
  }

  return {
    status: 'FOUND',
    primaryInvoice: sales[0],
    allSalesInvoices: sales,
    creditNoteInvoices: creditNotes,
    message: `พบใบขาย ${sales[0].invoiceId} ในบริษัท ${sales[0].company}${sales.length > 1 ? ` (ทั้งหมด ${sales.length} ใบ)` : ''}`,
  };
}

/**
 * เรียก D365 Custom Service `getInvoiceBySerial` สำหรับ 1 บริษัท
 * หมายเหตุ: X++ รับชื่อพารามิเตอร์ตัวพิมพ์เล็ก/camelCase (`company`, `serialId`)
 */
export async function fetchD365InvoiceBySerialForCompany(
  company: string,
  serialId: string,
  token?: string
): Promise<RawD365SalesInvoiceResponse> {
  const cfg = getD365Config();
  const accessToken = token || (await getD365Token());
  const url = `${cfg.baseUrl}${SALES_INVOICE_SERVICE_PATH}`;
  const cleanCompany = company.trim().toUpperCase();
  const cleanSerial = serialId.trim().toUpperCase();

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        company: cleanCompany,
        serialId: cleanSerial,
      }),
    },
    SALES_INVOICE_TIMEOUT_MS
  );

  const rawText = await res.text().catch(() => '');
  let json: RawD365SalesInvoiceResponse;
  try {
    json = JSON.parse(rawText) as RawD365SalesInvoiceResponse;
  } catch {
    throw new D365Error(
      `D365 ตอบกลับ HTTP ${res.status}: ไม่สามารถอ่าน JSON จาก getInvoiceBySerial ได้`,
      res.status
    );
  }

  if (!res.ok) {
    const errMsg =
      (json as { Message?: string })?.Message ||
      `D365 getInvoiceBySerial ตอบกลับ HTTP ${res.status}`;
    throw new D365Error(errMsg, res.status);
  }

  return json;
}

// ── In-memory TTL cache (เฉพาะผลลัพธ์ปกติ ไม่ cache error) ───────────────────
const lookupCache = new Map<string, { expiresAt: number; result: D365SalesInvoiceLookupResult }>();

export function clearSalesInvoiceLookupCache(): void {
  lookupCache.clear();
}

export interface LookupSalesInvoiceOptions {
  serialId: string;
  /** บริษัท/สาขาที่ต้องการลองค้นหาก่อน (เช่น GI04) */
  preferredCompany?: string | null;
  /** รายชื่อบริษัททั้งหมดที่อนุญาตให้ fallback ค้นหาข้ามบริษัท (เช่น GI, GI01..GI12) */
  companies?: string[];
  /** ค้นหาข้ามบริษัทเมื่อบริษัทแรกไม่เจอ (default: true) */
  searchAllCompanies?: boolean;
  /** ข้าม cache เพื่อดึงสดจาก D365 */
  bypassCache?: boolean;
  /** Injectable fetcher สำหรับ unit tests */
  fetcher?: (company: string, serialId: string, token?: string) => Promise<RawD365SalesInvoiceResponse>;
}

/**
 * ค้นหา Sales Invoice จาก D365 ตาม VIN (`serialId`):
 * 1) ลองค้นหาบริษัทตั้งต้น (`preferredCompany`) ก่อน 1 ครั้ง
 * 2) หากไม่พบและ `searchAllCompanies !== false` → ค้นหาบริษัทที่เหลือในเครือแบบขนาน (ทีละ 4 บริษัท)
 * 3) คืนผลลัพธ์พร้อมสถานะ `FOUND` / `CREDIT_NOTE_ONLY` / `NOT_FOUND`
 */
export async function lookupD365SalesInvoiceBySerial(
  options: LookupSalesInvoiceOptions
): Promise<D365SalesInvoiceLookupResult> {
  const cleanSerial = options.serialId.trim().toUpperCase();
  if (!cleanSerial) {
    return {
      found: false,
      status: 'NOT_FOUND',
      primaryInvoice: null,
      allSalesInvoices: [],
      creditNoteInvoices: [],
      serialId: '',
      searchedCompanies: [],
      message: 'กรุณาระบุเลขตัวถัง (VIN)',
    };
  }

  const preferred = (options.preferredCompany || '').trim().toUpperCase();
  const searchAll = options.searchAllCompanies !== false;
  const cacheKey = searchAll ? `${cleanSerial}::ALL` : `${cleanSerial}::${preferred || 'NONE'}`;

  if (!options.bypassCache) {
    const cached = lookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.result, cached: true };
    }
  }

  const fetcher = options.fetcher ?? fetchD365InvoiceBySerialForCompany;
  if (!options.fetcher && !isD365Configured()) {
    throw new D365Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ D365');
  }

  const token = options.fetcher ? undefined : await getD365Token();

  const normalizedPool = Array.from(
    new Set(
      (options.companies || [])
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
    )
  );

  const orderedCompanies: string[] = [];
  if (preferred) orderedCompanies.push(preferred);
  if (searchAll) {
    for (const c of normalizedPool) {
      if (!orderedCompanies.includes(c)) orderedCompanies.push(c);
    }
  }
  if (orderedCompanies.length === 0) {
    orderedCompanies.push('GI');
  }

  const searchedCompanies: string[] = [];
  let creditNoteCandidate: ActiveSalesInvoiceSelection | null = null;
  let lastError: unknown = null;
  let successCallCount = 0;

  const queryOne = async (
    company: string
  ): Promise<{ company: string; selection?: ActiveSalesInvoiceSelection; error?: unknown }> => {
    try {
      const raw = await fetcher(company, cleanSerial, token);
      const resolvedCompany = (raw.Company || company).trim().toUpperCase();
      const selection = selectActiveSalesInvoice(raw.Invoices, resolvedCompany, cleanSerial);
      return { company, selection };
    } catch (err) {
      return { company, error: err };
    }
  };

  // Step 1: ค้นหาบริษัทตั้งต้นก่อน 1 call (เร็วสุดเมื่ออยู่สาขาเดียวกัน)
  const firstCompany = orderedCompanies[0];
  const firstOutcome = await queryOne(firstCompany);
  searchedCompanies.push(firstCompany);

  if (firstOutcome.error) {
    lastError = firstOutcome.error;
  } else if (firstOutcome.selection) {
    successCallCount++;
    if (firstOutcome.selection.status === 'FOUND') {
      const result: D365SalesInvoiceLookupResult = {
        ...firstOutcome.selection,
        found: true,
        serialId: cleanSerial,
        searchedCompanies,
      };
      lookupCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
      return result;
    }
    if (firstOutcome.selection.status === 'CREDIT_NOTE_ONLY') {
      creditNoteCandidate = firstOutcome.selection;
    }
  }

  // Step 2: ค้นหาบริษัทที่เหลือแบบขนานเป็นชุด (bounded concurrency)
  const remaining = orderedCompanies.slice(1);
  for (let i = 0; i < remaining.length; i += SEARCH_CONCURRENCY) {
    const batch = remaining.slice(i, i + SEARCH_CONCURRENCY);
    const outcomes = await Promise.all(batch.map((c) => queryOne(c)));

    for (const outcome of outcomes) {
      searchedCompanies.push(outcome.company);
      if (outcome.error) {
        lastError = outcome.error;
        continue;
      }
      successCallCount++;
      if (outcome.selection?.status === 'FOUND') {
        const result: D365SalesInvoiceLookupResult = {
          ...outcome.selection,
          found: true,
          serialId: cleanSerial,
          searchedCompanies,
        };
        lookupCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
        return result;
      }
      if (outcome.selection?.status === 'CREDIT_NOTE_ONLY' && !creditNoteCandidate) {
        creditNoteCandidate = outcome.selection;
      }
    }
  }

  // หากทุกบริษัทล้มเหลว (เช่น D365 ล่ม / Timeout / Auth พลาด) → โยน error ให้ caller เข้า emergency fallback
  if (successCallCount === 0 && lastError) {
    if (lastError instanceof D365Error) throw lastError;
    throw new D365Error(
      lastError instanceof Error ? lastError.message : 'ไม่สามารถเชื่อมต่อ D365 ได้'
    );
  }

  if (creditNoteCandidate) {
    const result: D365SalesInvoiceLookupResult = {
      ...creditNoteCandidate,
      found: false,
      serialId: cleanSerial,
      searchedCompanies,
    };
    lookupCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
    return result;
  }

  const notFoundResult: D365SalesInvoiceLookupResult = {
    found: false,
    status: 'NOT_FOUND',
    primaryInvoice: null,
    allSalesInvoices: [],
    creditNoteInvoices: [],
    serialId: cleanSerial,
    searchedCompanies,
    message: `ไม่พบใบขาย (Sales Invoice) ใน D365 สำหรับเลขตัวถัง ${cleanSerial} (ค้นหาแล้ว ${searchedCompanies.length} บริษัท)`,
  };
  lookupCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result: notFoundResult });
  return notFoundResult;
}
