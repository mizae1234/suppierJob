import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { D365Error, isD365Configured } from '@/lib/d365/client';
import { lookupD365SalesInvoiceBySerial } from '@/lib/d365/sales-invoice';
import { lookupD365SalesInvoiceSchema, parseBody } from '@/lib/validation';

/**
 * POST /api/integrations/d365/sales-invoice
 * ค้นหาใบขาย (Sales Invoice) จาก D365 ด้วยเลขตัวถัง (VIN / SerialId)
 * ผ่านเส้น Custom Service `getInvoiceBySerial`
 *
 * - ลองค้นหาบริษัท/สาขาที่ส่งมา (`company`) ก่อน 1 ครั้ง
 * - หากไม่พบและ `searchAllCompanies !== false` จะค้นหาข้ามทุกบริษัทในเครือ (`GI`, `GI01`–`GI12`)
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ['MASTER', 'ADMIN', 'BRANCH']);
  if (auth.response) return auth.response;

  const parsed = await parseBody(request, lookupD365SalesInvoiceSchema);
  if (parsed.response) return parsed.response;

  const { vin, company, searchAllCompanies, refresh } = parsed.data;

  if (!isD365Configured()) {
    return NextResponse.json(
      {
        found: false,
        status: 'UNAVAILABLE',
        d365Unavailable: true,
        error: 'ยังไม่ได้ตั้งค่าการเชื่อมต่อ D365 — สามารถใช้โหมดกรอกเลข SI สำรองได้',
      },
      { status: 503 }
    );
  }

  try {
    const branches = await prisma.branch.findMany({
      select: { code: true },
      orderBy: { code: 'asc' },
    });
    const companyCodes = branches.map((b) => b.code.trim().toUpperCase()).filter(Boolean);

    const result = await lookupD365SalesInvoiceBySerial({
      serialId: vin,
      preferredCompany: company || auth.user.branchCode || null,
      companies: companyCodes,
      searchAllCompanies: searchAllCompanies ?? true,
      bypassCache: Boolean(refresh),
    });

    return NextResponse.json({
      found: result.found,
      status: result.status,
      serialId: result.serialId,
      invoice: result.primaryInvoice,
      allInvoices: result.allSalesInvoices,
      creditNotes: result.creditNoteInvoices,
      searchedCompanies: result.searchedCompanies,
      cached: Boolean(result.cached),
      message: result.message,
    });
  } catch (err) {
    const message =
      err instanceof D365Error
        ? err.message
        : err instanceof Error
          ? err.message
          : 'ไม่สามารถเชื่อมต่อ D365 เพื่อค้นหาใบขายได้';
    console.error('POST /api/integrations/d365/sales-invoice error:', err);
    return NextResponse.json(
      {
        found: false,
        status: 'UNAVAILABLE',
        d365Unavailable: true,
        error: `${message} — สามารถใช้โหมดกรอกเลข SI สำรองได้`,
      },
      { status: 502 }
    );
  }
}
