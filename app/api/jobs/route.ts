import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getGmManagedBranchIds } from '@/lib/session';
import { Prisma } from '@prisma/client';
import { logAuditFromUser } from '@/lib/audit-log';
import { getActiveJobsByVin } from '@/lib/active-jobs';
import { AppError, toErrorResponse } from '@/lib/errors';
import {
  buildBusyConflictBody,
  buildOutOfStockBody,
  reserveVehiclesInTx,
} from '@/lib/services/vehicles/reserve';
import { calculateWashOrderFinancials, getSupplierWashConfig } from '@/lib/car-wash-rates';
import { recordVehicleSlideLog, getSlideRouteLabels } from '@/lib/vehicle-slide-log';
import { buildJobInclude, serializeJob } from '@/lib/job-serializer';
import { calculateSlideJobCost } from '@/lib/vehicle-slide-rates';
import { normalizeWarehouseId, isValidWarehouseId } from '@/lib/d365/warehouses';
import { resolveJobCostCenter } from '@/lib/d365/service-items';
import {
  normalizePricingMode,
  SLIDE_PRICING_MANUAL,
  MANUAL_PRICE_NOTE_MIN_LENGTH,
  MANUAL_PRICE_NOTE_MAX_LENGTH,
} from '@/lib/slide-pricing';
import { createJobSchema, parseBody } from '@/lib/validation';
import { appendSiToText, formatSiTag, normalizeSiNumber } from '@/lib/sales-invoice-ref';
import { isD365Configured } from '@/lib/d365/client';
import { lookupD365SalesInvoiceBySerial } from '@/lib/d365/sales-invoice';
import {
  buildMixedOwnerBranchError,
  normalizeBranchCode,
  validateSameOwnerBranch,
} from '@/lib/job-owner-branch';

/** เพดานจำนวนงานเมื่อไม่ส่ง page (กันหน่วยความจำ/response ใหญ่เกิน) */
const MAX_UNPAGED_JOBS = 5000;
const CREATE_JOB_TX_TIMEOUT_MS = 20_000;

// GET: ดึงรายการ Jobs (ตรวจสิทธิ์ตาม Role และรองรับ Pagination / Search)
export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');
    const branchId = searchParams.get('branchId');
    const supplierId = searchParams.get('supplierId');
    const status = searchParams.get('status');
    const jobType = searchParams.get('jobType');
    const q = searchParams.get('q');
    const pageParam = searchParams.get('page');
    const limitParam = searchParams.get('limit');
    const viewParam = searchParams.get('view');
    const updatedSinceParam = searchParams.get('updatedSince');
    const idsParam = searchParams.get('ids');

    const where: Prisma.JobWhereInput = {};

    // ─── Enforce Tenant & Role Isolation ─────────────────
    const gmBranches = getGmManagedBranchIds(user);
    if (user.role === 'SUPPLIER') {
      // Supplier must only see their own jobs
      where.supplierId = user.supplierId || 'none';
    } else if (user.role === 'ADMIN') {
      // Branch admin can see all jobs involving their branch (as requester, pickup branch, or destination)
      // Note: do NOT constrain by companyId so cross-company slide jobs (e.g. EV7 -> GI) are visible
      if (user.branchId) {
        where.OR = [
          { branchId: user.branchId },
          { pickupBranchId: user.branchId },
          { destBranchId: user.branchId },
          { requestedById: user.id },
        ];
      } else {
        // กรณีผู้ใช้ ADMIN (แอดมินสาขา) ไม่ได้ผูกสาขา → จำกัดให้เห็นเฉพาะงานของบริษัทตนเอง (หากไม่มี companyId ให้ไม่คืนข้อมูล)
        where.companyId = user.companyId || '__none__';
      }
    } else if (user.role === 'GM') {
      if (gmBranches) {
        // Multi-branch GM: เห็นเฉพาะงานที่เกี่ยวข้องกับสาขาที่ดูแลรับผิดชอบ
        where.OR = [
          { branchId: { in: gmBranches } },
          { pickupBranchId: { in: gmBranches } },
          { destBranchId: { in: gmBranches } },
          { requestedById: user.id },
        ];
      } else if (user.companyId) {
        // Company-wide GM
        where.companyId = user.companyId;
      } else if (companyId) {
        where.companyId = companyId;
      }
    } else {
      // MASTER can filter freely
      if (companyId) where.companyId = companyId;
    }

    // Additional query filters (if allowed)
    if (branchId && user.role !== 'ADMIN') {
      if (gmBranches && !gmBranches.includes(branchId)) {
        where.id = '__none__';
      } else {
        where.OR = [
          { branchId },
          { pickupBranchId: branchId },
          { destBranchId: branchId },
        ];
      }
    }
    if (supplierId && user.role !== 'SUPPLIER') where.supplierId = supplierId;
    if (status) where.status = status;
    if (jobType) where.jobType = jobType;

    // Search query
    if (q) {
      where.AND = [
        {
          OR: [
            { jobNumber: { contains: q } },
            { vin: { contains: q } },
            { vehicle: { licensePlate: { contains: q } } },
            { vehicle: { model: { contains: q } } },
          ],
        },
      ];
    }

    // Incremental polling: ดึงเฉพาะงานที่แก้ไขหลังเวลา updatedSince
    if (updatedSinceParam && updatedSinceParam.trim()) {
      const sinceDate = new Date(updatedSinceParam.trim());
      if (Number.isNaN(sinceDate.getTime())) {
        return NextResponse.json(
          { error: 'รูปแบบพารามิเตอร์ updatedSince ไม่ถูกต้อง' },
          { status: 400 }
        );
      }
      where.updatedAt = { gt: sinceDate };
    }

    // Batch fetch by job IDs (ยังคงตรวจสิทธิ์ tenant จาก where ด้านบนครบถ้วน)
    if (idsParam && idsParam.trim()) {
      const ids = idsParam
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .slice(0, 100);
      if (ids.length === 0) {
        return NextResponse.json({
          jobs: [],
          total: 0,
          page: 1,
          totalPages: 0,
          truncated: false,
          serverTime: new Date().toISOString(),
        });
      }
      where.id = { in: ids };
    }

    // Pagination
    // ไม่ส่ง page → คืนงานทั้งหมดในขอบเขตสิทธิ์ (Dashboard/รายงานคำนวณฝั่ง client ต้องได้ครบ) โดยมีเพดานกันพัง
    const parsedPage = pageParam ? parseInt(pageParam, 10) : NaN;
    const page = pageParam ? Math.max(1, Number.isFinite(parsedPage) ? parsedPage : 1) : null;
    const parsedLimit = limitParam ? parseInt(limitParam, 10) : NaN;
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : (page ? 20 : MAX_UNPAGED_JOBS);
    const skip = page ? (page - 1) * limit : undefined;

    // activities (timeline) หนักและใช้แค่ในหน้ารายละเอียด → โหลดเมื่อขอ ?include=activities เท่านั้น
    const includeActivities = (searchParams.get('include') || '')
      .split(',')
      .map(s => s.trim())
      .includes('activities');
    const viewMode: 'list' | 'detail' = viewParam === 'list' ? 'list' : 'detail';

    // บันทึกเวลาฝั่งเซิร์ฟเวอร์ก่อน query เพื่อไม่ให้พลาดงานที่อัปเดตระหว่าง query
    const serverTime = new Date().toISOString();

    const jobs = await prisma.job.findMany({
      where,
      include: buildJobInclude(includeActivities, { view: viewMode }),
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    });

    // ไม่ต้องยิง COUNT(*) แยกอีก connection ถ้าไม่ได้ขอแบบแบ่งหน้า (page === null) และจำนวนไม่ชนเพดาน limit
    const total = !page && jobs.length < limit
      ? jobs.length
      : await prisma.job.count({ where });

    // Format for frontend compatibility
    const formatted = jobs.map(serializeJob);

    return NextResponse.json({
      jobs: formatted,
      total,
      page: page || 1,
      totalPages: Math.ceil(total / limit),
      // true = มีงานมากกว่าที่ส่งกลับ (ชนเพดาน หรือมีหน้าถัดไป)
      truncated: (skip ?? 0) + formatted.length < total,
      serverTime,
    });
  } catch (error) {
    console.error('GET /api/jobs error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถดึงข้อมูลงานได้' },
      { status: 500 }
    );
  }
}

// POST: สร้าง Job ใหม่ (Car Wash / Vehicle Slide)
export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ['MASTER', 'GM', 'ADMIN']);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const parsed = await parseBody(request, createJobSchema);
    if (parsed.response) return parsed.response;
    const body = parsed.data;
    const { jobType, supplierId, requestedBy, requesterPosition, requesterPhone } = body;
    let companyId = body.companyId || '';
    let branchId = body.branchId || '';

    // Auto-resolve branch if missing (e.g. EV7 unified company with no sub-branches)
    if (!branchId && companyId) {
      const primaryBranch = await prisma.branch.findFirst({ where: { companyId } });
      if (primaryBranch) {
        branchId = primaryBranch.id;
      }
    }

    // Build requester snapshot — always fetch fresh profile from DB for accuracy
    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
      select: { firstName: true, lastName: true, position: true, phone: true, displayName: true, branchId: true, companyId: true },
    });
    const snapshotName = (dbUser?.firstName && dbUser?.lastName)
      ? `${dbUser.firstName} ${dbUser.lastName}`
      : (requestedBy || dbUser?.displayName || user.displayName || '');
    const snapshotPosition = dbUser?.position || requesterPosition || '';
    const snapshotPhone = dbUser?.phone || requesterPhone || '';

    const requestedVins: string[] = body.jobType === 'CAR_WASH'
      ? body.items.map((it) => it.vin)
      : (body.vins && body.vins.length > 0 ? body.vins : (body.vin ? [body.vin] : []));

    // ─── รวบรวมเลขที่ใบขาย (SI) และข้อมูล D365 ที่แนบมากับแต่ละ VIN (ใช้ยืนยันกรณีรถถูกตัดสต็อก/ขายออกใน D365 แล้ว) ───
    const siByVin = new Map<string, string>();
    const soldD365MetaByVin = new Map<
      string,
      { d365SiteId?: string; d365WarehouseId?: string; d365ItemId?: string }
    >();
    if (body.jobType === 'CAR_WASH') {
      for (const it of body.items) {
        const vinKey = it.vin.trim().toUpperCase();
        const si = normalizeSiNumber(it.siNumber);
        if (si) siByVin.set(vinKey, si);
        if (it.d365SiteId || it.d365WarehouseId || it.d365ItemId) {
          soldD365MetaByVin.set(vinKey, {
            d365SiteId: it.d365SiteId?.trim().toUpperCase() || undefined,
            d365WarehouseId: it.d365WarehouseId?.trim() || undefined,
            d365ItemId: it.d365ItemId?.trim() || undefined,
          });
        }
      }
    } else if (body.jobType === 'VEHICLE_SLIDE') {
      const jobLevelSi = normalizeSiNumber(body.siNumber);
      if (jobLevelSi) {
        for (const v of requestedVins) {
          siByVin.set(v.trim().toUpperCase(), jobLevelSi);
        }
      }
      for (const sold of body.soldVehicleItems || []) {
        const vinKey = sold.vin.trim().toUpperCase();
        const si = normalizeSiNumber(sold.siNumber);
        if (si) siByVin.set(vinKey, si);
        if (sold.d365SiteId || sold.d365WarehouseId || sold.d365ItemId) {
          soldD365MetaByVin.set(vinKey, {
            d365SiteId: sold.d365SiteId?.trim().toUpperCase() || undefined,
            d365WarehouseId: sold.d365WarehouseId?.trim() || undefined,
            d365ItemId: sold.d365ItemId?.trim() || undefined,
          });
        }
      }
    }

    // ดึงข้อมูลรถที่มีอยู่เดิมใน DB + สาขาที่สั่งงาน เพื่อตรวจสอบ "สาขาเจ้าของรถต้นสังกัด" (1 ใบงาน = 1 PO ใน D365)
    const [existingVehicles, orderingBranch] = await Promise.all([
      requestedVins.length > 0
        ? prisma.vehicle.findMany({
            where: { vin: { in: requestedVins } },
            select: {
              vin: true,
              d365SiteId: true,
              d365WarehouseId: true,
              currentBranchId: true,
              companyId: true,
              currentBranch: { select: { code: true } },
            },
          })
        : Promise.resolve([]),
      branchId
        ? prisma.branch.findUnique({
            where: { id: branchId },
            select: { id: true, code: true, companyId: true },
          })
        : Promise.resolve(null),
    ]);
    const existingVehicleByVin = new Map(
      existingVehicles.map((v) => [v.vin.trim().toUpperCase(), v])
    );

    const buildOwnerBranchEntries = () =>
      requestedVins.map((vin) => {
        const key = vin.trim().toUpperCase();
        const dbVehicle = existingVehicleByVin.get(key);
        const soldMeta = soldD365MetaByVin.get(key);
        return {
          vin,
          d365SiteId: dbVehicle?.d365SiteId || soldMeta?.d365SiteId || null,
          currentBranchCode: dbVehicle?.currentBranch?.code || null,
          fallbackBranchCode: orderingBranch?.code || null,
        };
      });

    // ─── Guard: ห้ามรวมรถต่างสาขาเจ้าของรถ (d365SiteId / Legal Entity) ไว้ในใบงานเดียวกัน ทั้งงานล้างรถและงานรถสไลด์ ───
    const initialOwnerCheck = validateSameOwnerBranch(buildOwnerBranchEntries());
    if (!initialOwnerCheck.valid) {
      return NextResponse.json(
        { error: buildMixedOwnerBranchError(body.jobType, initialOwnerCheck.ownerBranchCodes) },
        { status: 400 }
      );
    }

    let poOwnerBranch: { id: string; code: string; companyId: string } | null = null;
    if (initialOwnerCheck.ownerBranchCode) {
      if (
        orderingBranch &&
        normalizeBranchCode(orderingBranch.code) === initialOwnerCheck.ownerBranchCode
      ) {
        poOwnerBranch = orderingBranch;
      } else {
        poOwnerBranch = await prisma.branch.findFirst({
          where: { code: initialOwnerCheck.ownerBranchCode },
          select: { id: true, code: true, companyId: true },
        });
      }
    }

    // สำหรับงานรถสไลด์ (VEHICLE_SLIDE): สาขาที่รับผิดชอบค่าใช้จ่ายและใช้ยิงเปิด PO ใน D365 คือ "สาขาที่เป็นเจ้าของรถต้นสังกัด" (d365SiteId) เสมอ
    if (body.jobType === 'VEHICLE_SLIDE') {
      const firstVehicle = existingVehicles[0];
      let ownerBranch = poOwnerBranch;

      if (!ownerBranch) {
        const fallbackBranchId =
          firstVehicle?.currentBranchId ||
          body.pickupBranchId ||
          // legacy alias — คงไว้รองรับ 1 release ก่อนตัดออก
          body.originBranchId ||
          branchId ||
          dbUser?.branchId ||
          user.branchId;
        if (fallbackBranchId) {
          ownerBranch = await prisma.branch.findUnique({
            where: { id: fallbackBranchId },
            select: { id: true, code: true, companyId: true },
          });
        }
      }

      if (ownerBranch) {
        branchId = ownerBranch.id;
        companyId = ownerBranch.companyId;
        poOwnerBranch = ownerBranch;
      }
    }

    // Validate required fields
    if (!jobType || !companyId || !branchId || !supplierId) {
      return NextResponse.json(
        { error: 'กรุณากรอกข้อมูลให้ครบ (jobType, companyId, branchId, supplierId)' },
        { status: 400 }
      );
    }

    // Role-specific company/branch validation (งานรถสไลด์อนุญาตให้สั่งข้ามสาขา/บริษัทในเครือได้ โดย PO จะเปิดในนามสาขาเจ้าของรถ)
    const gmManagedBranches = getGmManagedBranchIds(user);
    if (user.role === 'GM') {
      if (gmManagedBranches) {
        if (body.jobType === 'VEHICLE_SLIDE') {
          const origId = body.pickupBranchId || body.originBranchId || body.branchId;
          const dstId = body.destBranchId;
          const involvesManagedBranch =
            (origId && gmManagedBranches.includes(origId)) ||
            (dstId && gmManagedBranches.includes(dstId)) ||
            gmManagedBranches.includes(branchId);
          if (!involvesManagedBranch) {
            return NextResponse.json(
              { error: 'สาขาที่คุณดูแลต้องเป็นสาขาต้นทาง สาขาปลายทาง หรือสาขาเจ้าของรถของงานรถสไลด์นี้' },
              { status: 403 }
            );
          }
        } else if (!gmManagedBranches.includes(branchId)) {
          return NextResponse.json(
            { error: 'คุณสามารถสร้างงานได้เฉพาะสาขาที่ดูแลรับผิดชอบเท่านั้น' },
            { status: 403 }
          );
        }
      } else if (body.jobType !== 'VEHICLE_SLIDE' && user.companyId && user.companyId !== companyId) {
        return NextResponse.json(
          { error: 'คุณไม่มีสิทธิ์สร้างงานให้บริษัทอื่น' },
          { status: 403 }
        );
      }
    }

    if (user.role === 'ADMIN') {
      if (body.jobType === 'VEHICLE_SLIDE') {
        // originBranchId เป็น legacy alias — คงไว้รองรับ 1 release ก่อนตัดออก
        const origId = body.pickupBranchId || body.originBranchId || body.branchId;
        const dstId = body.destBranchId;
        // Branch user can request a slide if their branch is either origin (sending car), destination (pulling car to their branch), or owner branch
        if (user.branchId && user.branchId !== origId && user.branchId !== dstId && user.branchId !== branchId) {
          return NextResponse.json(
            { error: 'สาขาของคุณต้องเป็นสาขาต้นทางหรือสาขาปลายทางของงานรถสไลด์นี้' },
            { status: 403 }
          );
        }
      } else {
        if (user.companyId && user.companyId !== companyId) {
          return NextResponse.json(
            { error: 'คุณไม่มีสิทธิ์สร้างงานให้บริษัทอื่น' },
            { status: 403 }
          );
        }
        if (user.branchId && user.branchId !== branchId) {
          return NextResponse.json(
            { error: 'คุณสามารถสร้างงานได้เฉพาะสาขาตนเองเท่านั้น' },
            { status: 403 }
          );
        }
      }
    }

    // Get company code for job number
    const company = await prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      return NextResponse.json({ error: 'ไม่พบบริษัทนี้' }, { status: 404 });
    }

    // ─── Guard: ต้องใช้ Supplier ที่มีรหัส Vendor D365 ของสาขาที่รับผิดชอบเปิด PO (สาขาเจ้าของรถ) แล้วเท่านั้น ───
    const targetBranchId = poOwnerBranch?.id || branchId;
    const branchVendor = await prisma.supplierVendorCode.findUnique({
      where: {
        supplierId_branchId: {
          supplierId,
          branchId: targetBranchId,
        },
      },
      select: { vendorCode: true },
    });
    if (!branchVendor || !branchVendor.vendorCode?.trim()) {
      const ownerSuffix = poOwnerBranch?.code ? ` (${poOwnerBranch.code})` : '';
      return NextResponse.json(
        { error: `ไม่สามารถสั่งงานได้ เนื่องจาก Supplier ที่เลือกยังไม่มีรหัส Vendor D365 สำหรับสาขาเจ้าของรถ${ownerSuffix}` },
        { status: 400 }
      );
    }

    // Generate collision-resistant job number e.g. CW-EV7-2609-847291
    const dateStr = new Date().toISOString().slice(2, 7).replace('-', '');
    const uniqueSuffix = `${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;
    const prefix = jobType === 'CAR_WASH' ? 'CW' : 'VS';
    const jobNumber = `${prefix}-${company.code}-${dateStr}-${uniqueSuffix}`;

    // ─── Guard: a car can't be ordered again until its current job is finished ───
    const dupVins = requestedVins.filter((v, i) => requestedVins.indexOf(v) !== i);
    if (dupVins.length > 0) {
      return NextResponse.json(
        { error: `เลือกรถซ้ำในใบงานเดียวกัน: ${[...new Set(dupVins)].join(', ')}` },
        { status: 400 }
      );
    }

    const busy = await getActiveJobsByVin(requestedVins);
    if (busy.size > 0) {
      return NextResponse.json(await buildBusyConflictBody(busy, prisma), { status: 409 });
    }

    // ─── Guard: รถที่ไม่อยู่ในสต็อก D365 แล้ว สั่งสไลด์ / ล้างรถใหม่ได้เฉพาะเมื่อระบุเลขที่ใบขาย (SI) (ล้างรถ Service ยังได้ปกติ) ───
    const isServiceWash = body.jobType === 'CAR_WASH' && body.carCategory === 'SERVICE';
    const allowsOutOfStock: boolean | Set<string> = isServiceWash
      ? true
      : new Set(siByVin.keys());
    if (!isServiceWash && requestedVins.length > 0) {
      const outOfStock = await prisma.vehicle.findMany({
        where: { vin: { in: requestedVins }, status: 'OUT_OF_STOCK' },
        select: { vin: true, licensePlate: true },
      });
      const unjustifiedOutOfStock = outOfStock.filter(
        (v) => !siByVin.has(v.vin.trim().toUpperCase())
      );
      if (unjustifiedOutOfStock.length > 0) {
        return NextResponse.json(buildOutOfStockBody(unjustifiedOutOfStock), { status: 409 });
      }
    }

    // ─── Option A (Strict with Emergency Fallback): ยืนยันเลข SI กับ D365 getInvoiceBySerial สำหรับสิทธิ์ ADMIN (แอดมินสาขา) ───
    // (MASTER / GM สามารถ override คีย์มือได้ และหาก D365 ล่ม/Timeout จะ fallback ให้สั่งงานได้ตามปกติ)
    if (!isServiceWash && siByVin.size > 0 && user.role === 'ADMIN' && isD365Configured()) {
      const allBranchCodes = (
        await prisma.branch.findMany({ select: { code: true }, orderBy: { code: 'asc' } })
      )
        .map((b) => b.code.trim().toUpperCase())
        .filter(Boolean);

      for (const [vinKey, providedSi] of siByVin.entries()) {
        try {
          const hintedCompany = soldD365MetaByVin.get(vinKey)?.d365SiteId || user.branchCode || null;
          const lookup = await lookupD365SalesInvoiceBySerial({
            serialId: vinKey,
            preferredCompany: hintedCompany,
            companies: allBranchCodes,
            searchAllCompanies: true,
          });

          if (!lookup.found || lookup.allSalesInvoices.length === 0) {
            return NextResponse.json(
              {
                error: `${lookup.message} — ไม่สามารถสร้างใบงานด้วยเลข SI ที่ไม่ผ่านการยืนยันจาก D365 ได้ (หากจำเป็นกรุณาติดต่อ Admin / Master)`,
              },
              { status: 400 }
            );
          }

          const matchedInv = lookup.allSalesInvoices.find(
            (inv) => inv.invoiceId.trim().toUpperCase() === providedSi.trim().toUpperCase()
          );
          if (!matchedInv) {
            const validIds = lookup.allSalesInvoices.map((inv) => inv.invoiceId).join(', ');
            return NextResponse.json(
              {
                error: `เลขที่ใบขาย (${providedSi}) ของรถ ${vinKey} ไม่ตรงกับข้อมูลใน D365 (เลขที่ถูกต้อง: ${validIds})`,
              },
              { status: 400 }
            );
          }

          // ใช้ข้อมูลบริษัท/คลัง/รหัสสินค้าที่ยืนยันจาก D365 เป็นค่าหลัก เพื่อให้เปิด PO ถูกนิติบุคคลเสมอ
          soldD365MetaByVin.set(vinKey, {
            d365SiteId: matchedInv.company || soldD365MetaByVin.get(vinKey)?.d365SiteId,
            d365WarehouseId: matchedInv.warehouseId || soldD365MetaByVin.get(vinKey)?.d365WarehouseId,
            d365ItemId: matchedInv.itemId || soldD365MetaByVin.get(vinKey)?.d365ItemId,
          });
        } catch (d365Err) {
          // Emergency Fallback: D365 ล่มหรือ Timeout → บันทึก log และอนุญาตให้ดำเนินการต่อด้วยเลข SI ที่ระบุ
          console.warn(
            `[POST /api/jobs] D365 getInvoiceBySerial unavailable for ${vinKey}, allowing emergency fallback:`,
            d365Err
          );
        }
      }

      // ตรวจซ้ำหลัง D365 ยืนยันบริษัทเจ้าของใบขาย (SI) แล้ว เผื่อบริษัทจริงใน D365 ต่างจากคันอื่นในใบงานเดียวกัน
      const postSiOwnerCheck = validateSameOwnerBranch(buildOwnerBranchEntries());
      if (!postSiOwnerCheck.valid) {
        return NextResponse.json(
          { error: buildMixedOwnerBranchError(body.jobType, postSiOwnerCheck.ownerBranchCodes) },
          { status: 400 }
        );
      }
      if (
        postSiOwnerCheck.ownerBranchCode &&
        postSiOwnerCheck.ownerBranchCode !== normalizeBranchCode(poOwnerBranch?.code)
      ) {
        const verifiedOwnerBranch = await prisma.branch.findFirst({
          where: { code: postSiOwnerCheck.ownerBranchCode },
          select: { id: true, code: true, companyId: true },
        });
        if (verifiedOwnerBranch) {
          const verifiedVendor = await prisma.supplierVendorCode.findUnique({
            where: {
              supplierId_branchId: {
                supplierId,
                branchId: verifiedOwnerBranch.id,
              },
            },
            select: { vendorCode: true },
          });
          if (!verifiedVendor || !verifiedVendor.vendorCode?.trim()) {
            return NextResponse.json(
              {
                error: `ไม่สามารถสั่งงานได้ เนื่องจาก Supplier ที่เลือกยังไม่มีรหัส Vendor D365 สำหรับสาขาเจ้าของรถ (${verifiedOwnerBranch.code})`,
              },
              { status: 400 }
            );
          }
          poOwnerBranch = verifiedOwnerBranch;
          if (body.jobType === 'VEHICLE_SLIDE') {
            branchId = verifiedOwnerBranch.id;
            companyId = verifiedOwnerBranch.companyId;
          }
        }
      }
    }

    if (body.jobType === 'CAR_WASH') {
      // ─── Car Wash ─────────────────────
      const { items, estimatedCost, transferReason, carCategory, costCenter: rawCostCenter } = body;
      const resolvedCostCenter = resolveJobCostCenter('CAR_WASH', rawCostCenter, {
        carCategory,
        transferReason,
        carWashItems: items.map((it) => ({ washType: it.washType })),
      });

      // Compute totalCost incorporating VAT when applicable
      const supplier = await prisma.supplier.findUnique({
        where: { id: supplierId },
        select: {
          code: true,
          name: true,
          vatType: true,
          vatRate: true,
          showroomLabel: true,
          rateItems: { where: { isActive: true } },
        },
      });
      const washConfig = getSupplierWashConfig(supplier?.code, supplier?.name, supplier || undefined);
      const financials = calculateWashOrderFinancials(
        items.map((it) => ({ unitPrice: it.unitPrice ?? 150 })),
        washConfig.vatType
      );
      const totalCost = typeof estimatedCost === 'number' && estimatedCost > 0 ? estimatedCost : financials.grandTotal;

      const vins: string[] = items.map((it) => it.vin);

      // ทุกขั้นตอนที่เขียน DB อยู่ใน transaction เดียว — ถ้าล้มกลางทาง รถจะไม่ค้างสถานะ IN_WASH
      const job = await prisma.$transaction(async (tx) => {
        // Ensure all vehicles exist in Vehicle table (e.g. customer service vehicles not previously in branch stock)
        const itemsWithVin = items.filter((it) => it.vin);
        if (itemsWithVin.length > 0) {
          const existingRows = await tx.vehicle.findMany({
            where: { vin: { in: itemsWithVin.map((it) => it.vin) } },
            select: { vin: true, d365SiteId: true, d365WarehouseId: true, d365ItemId: true },
          });
          // SQL Server เทียบ VIN แบบไม่สนตัวพิมพ์ → เทียบแบบ upper-case ให้ตรงกับ DB
          const existingByVin = new Map(existingRows.map(r => [r.vin.toUpperCase(), r]));
          const known = new Set(existingByVin.keys());
          const toCreate: Array<{
            vin: string;
            model?: string | null;
            color?: string | null;
            licensePlate?: string | null;
            siNumber?: string | null;
          }> = [];
          for (const it of itemsWithVin) {
            const key = String(it.vin).toUpperCase();
            if (known.has(key)) continue;
            known.add(key);
            toCreate.push(it);
          }
          if (toCreate.length > 0) {
            const now = new Date();
            await tx.vehicle.createMany({
              data: toCreate.map(it => {
                const isSoldNewCar = carCategory !== 'SERVICE' && Boolean(normalizeSiNumber(it.siNumber));
                const meta = soldD365MetaByVin.get(String(it.vin).toUpperCase());
                return {
                  vin: it.vin,
                  model: it.model || (isSoldNewCar ? 'รถขายแล้ว (ระบุเลข SI)' : 'รถลูกค้า Service'),
                  color: it.color || '-',
                  licensePlate: it.licensePlate || null,
                  companyId,
                  currentBranchId: branchId,
                  vehicleType: isSoldNewCar ? 'SOLD_NEW_CAR' : 'CUSTOMER_SERVICE',
                  status: 'IN_WASH',
                  ...(meta?.d365SiteId ? { d365SiteId: meta.d365SiteId } : {}),
                  ...(meta?.d365WarehouseId ? { d365WarehouseId: meta.d365WarehouseId } : {}),
                  ...(meta?.d365ItemId ? { d365ItemId: meta.d365ItemId } : {}),
                  ...(isSoldNewCar ? { outOfStockAt: now } : {}),
                };
              }),
            });
          }
          // อัปเดต d365SiteId/Warehouse/ItemId ให้รถขายแล้วที่มีแถวเดิมอยู่แล้วแต่ยังไม่มีข้อมูล D365
          for (const [vinKey, meta] of soldD365MetaByVin.entries()) {
            const ex = existingByVin.get(vinKey);
            if (!ex) continue;
            const patch: Record<string, string> = {};
            if (!ex.d365SiteId && meta.d365SiteId) patch.d365SiteId = meta.d365SiteId;
            if (!ex.d365WarehouseId && meta.d365WarehouseId) patch.d365WarehouseId = meta.d365WarehouseId;
            if (!ex.d365ItemId && meta.d365ItemId) patch.d365ItemId = meta.d365ItemId;
            if (Object.keys(patch).length > 0) {
              await tx.vehicle.update({ where: { vin: ex.vin }, data: patch });
            }
          }
        }

        // Update vehicle status to IN_WASH (จองรถ + ตรวจงานค้างซ้ำภายใต้ล็อก กันสั่งรถคันเดียวกันพร้อมกัน)
        await reserveVehiclesInTx(tx, vins, 'IN_WASH', allowsOutOfStock);

        return tx.job.create({
          data: {
            jobNumber,
            jobType: 'CAR_WASH',
            costCenter: resolvedCostCenter,
            status: 'IN_PROGRESS',
            companyId,
            branchId,
            supplierId,
            transferReason: transferReason || (carCategory === 'SERVICE' ? 'รถ Service (ศูนย์บริการ)' : 'รถใหม่ (Stock / PDI)'),
            requestedById: user.id,
            requestedBy: snapshotName,
            requesterPosition: snapshotPosition,
            requesterPhone: snapshotPhone,
            estimatedCost: totalCost,
            carWashItems: {
              create: items.map((it) => {
                const si = siByVin.get(it.vin.trim().toUpperCase());
                const finalRemarks = appendSiToText(it.remarks, si);
                return {
                  vin: it.vin,
                  actualWashDate: new Date(it.actualWashDate),
                  washType: it.washType || 'STANDARD',
                  unitPrice: it.unitPrice ?? 150,
                  remarks: finalRemarks || undefined,
                };
              }),
            },
          },
          include: buildJobInclude(false),
        });
      }, { timeout: CREATE_JOB_TX_TIMEOUT_MS });

      // Audit Log: CREATE_JOB (Car Wash)
      logAuditFromUser(user, {
        action: 'CREATE_JOB',
        entityType: 'Job',
        entityId: job.id,
        description: `สร้างใบงานล้างรถ ${jobNumber} (${items.length} คัน, ฿${totalCost.toLocaleString()})`,
        metadata: { jobNumber, jobType: 'CAR_WASH', itemCount: items.length, totalCost },
        request,
      });

      return NextResponse.json({ success: true, job: serializeJob(job) }, { status: 201 });

    } else if (body.jobType === 'VEHICLE_SLIDE') {
      // ─── Vehicle Slide ────────────────
      const {
        vin,
        vins,
        pickupBranchId: rawPickupBranchId,
        // legacy alias — คงไว้รองรับ 1 release ก่อนตัดออก
        originBranchId: rawOriginBranchId,
        destBranchId,
        customDestAddress,
        customDestLat,
        customDestLng,
        customOriginAddress,
        customOriginLat,
        customOriginLng,
        pickupDateTime,
        deliveryDateTime,
        contactPerson,
        contactPhone,
        transferReason,
        estimatedCost,
        distance,
        pricingMode: rawPricingMode,
        costCenter: rawCostCenter,
        manualPriceNote: rawManualPriceNote,
        destWarehouseId: rawDestWarehouseId,
        soldVehicleItems,
      } = body;
      const pickupBranchId = rawPickupBranchId || rawOriginBranchId;
      const resolvedCostCenter = resolveJobCostCenter('VEHICLE_SLIDE', rawCostCenter, {
        destBranchId: destBranchId || null,
        customDestAddress: customDestAddress || null,
      });

      // สไลด์ระหว่างสาขา (ปลายทางเป็นสาขาในระบบ) → ต้องระบุรหัสคลัง D365 ปลายทาง เพื่อยิง Transfer Journal ตอนอนุมัติ
      const isBranchToBranchDest = Boolean(destBranchId) && !customDestAddress;
      const destWarehouseId = normalizeWarehouseId(rawDestWarehouseId);
      if (isBranchToBranchDest) {
        if (!destWarehouseId) {
          return NextResponse.json({ error: 'กรุณาระบุ Warehouse ID ปลายทาง (รหัสคลัง D365) สำหรับการสไลด์ระหว่างสาขา' }, { status: 400 });
        }
        if (!isValidWarehouseId(destWarehouseId)) {
          return NextResponse.json({ error: 'รูปแบบ Warehouse ID ปลายทางไม่ถูกต้อง (ตัวอักษร/ตัวเลข ไม่เกิน 20 ตัว)' }, { status: 400 });
        }
      }

      const pricingMode = normalizePricingMode(rawPricingMode);
      const isManualPricing = pricingMode === SLIDE_PRICING_MANUAL;
      const manualPriceNote = typeof rawManualPriceNote === 'string' ? rawManualPriceNote.trim() : '';
      const distanceKm = typeof distance === 'number' ? distance : NaN;

      const baseTransferReason = transferReason
        ? (distance && !transferReason.includes('ระยะทาง') ? `${transferReason} (ระยะทาง ${distance} กม.)` : transferReason)
        : (distance ? `ขนส่งรถสไลด์ (ระยะทาง ${distance} กม.)` : null);
      const uniqueSlideSis = Array.from(new Set(siByVin.values()));
      const finalTransferReason =
        uniqueSlideSis.length > 0
          ? appendSiToText(baseTransferReason, uniqueSlideSis.join(', '))
          : baseTransferReason;

      const vinsList: string[] = Array.isArray(vins) && vins.length > 0
        ? vins
        : (vin ? [vin] : []);

      if (vinsList.length === 0 || !pickupBranchId || (!destBranchId && !customDestAddress)) {
        return NextResponse.json({ error: 'กรุณากรอกข้อมูลรถสไลด์ให้ครบ (ต้องระบุเลขตัวถัง และสาขาปลายทาง หรือจุดปักหมุด)' }, { status: 400 });
      }

      const clientCostPerCar = typeof estimatedCost === 'number' ? estimatedCost : 0;

      if (isManualPricing) {
        if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
          return NextResponse.json({ error: 'กรุณากรอกระยะทาง (กม.) ให้ถูกต้อง' }, { status: 400 });
        }
        if (!Number.isFinite(clientCostPerCar) || clientCostPerCar <= 0) {
          return NextResponse.json({ error: 'กรุณากรอกค่าใช้จ่ายต่อคันให้ถูกต้อง' }, { status: 400 });
        }
        if (manualPriceNote.length < MANUAL_PRICE_NOTE_MIN_LENGTH) {
          return NextResponse.json(
            { error: `กรุณาระบุหมายเหตุการกรอกราคาเองอย่างน้อย ${MANUAL_PRICE_NOTE_MIN_LENGTH} ตัวอักษร` },
            { status: 400 }
          );
        }
        if (manualPriceNote.length > MANUAL_PRICE_NOTE_MAX_LENGTH) {
          return NextResponse.json(
            { error: `หมายเหตุการกรอกราคาเองต้องไม่เกิน ${MANUAL_PRICE_NOTE_MAX_LENGTH} ตัวอักษร` },
            { status: 400 }
          );
        }
      }

      // ราคาตามสัญญา — คำนวณซ้ำฝั่ง server (ใช้เป็นราคาจริงในโหมด AUTO และเก็บไว้เทียบในโหมด MANUAL)
      const [slideSupplier, pickupBranchRow, destBranchRow] = await Promise.all([
        prisma.supplier.findUnique({
          where: { id: supplierId },
          select: { code: true, name: true, slidePricingConfig: true },
        }),
        prisma.branch.findUnique({
          where: { id: pickupBranchId },
          select: { code: true, name: true, zoneCode: true, defaultWarehouseId: true },
        }),
        destBranchId
          ? prisma.branch.findUnique({
              where: { id: destBranchId },
              select: { code: true, name: true, zoneCode: true, defaultWarehouseId: true },
            })
          : Promise.resolve(null),
      ]);
      const contractCalc = calculateSlideJobCost({
        supplierCodeOrId: slideSupplier?.code || supplierId,
        supplierName: slideSupplier?.name,
        pricingConfig: slideSupplier?.slidePricingConfig ?? null,
        distanceKm: Number.isFinite(distanceKm) ? distanceKm : 0,
        originMode: customOriginAddress ? 'custom' : 'branch',
        destMode: destBranchId && !customDestAddress ? 'branch' : 'custom',
        originZoneCode: pickupBranchRow?.zoneCode,
        destZoneCode: destBranchRow?.zoneCode,
        carCount: vinsList.length,
      });
      const contractCostPerCar = contractCalc.costPerCar;

      let costPerCar: number;
      if (isManualPricing) {
        costPerCar = clientCostPerCar;
      } else {
        costPerCar = contractCostPerCar > 0 ? contractCostPerCar : clientCostPerCar;
        if (clientCostPerCar > 0 && Math.abs(clientCostPerCar - costPerCar) >= 1) {
          console.warn(
            `[create-slide] ราคาจากหน้าจอ (${clientCostPerCar}) ไม่ตรงกับราคาตามสัญญาที่ server คำนวณ (${costPerCar}) — ใช้ราคาตามสัญญา`
          );
        }
      }
      const totalEstimatedCost = costPerCar * vinsList.length;

      // Optional custom pickup pin (overrides origin branch location for navigation)
      const customOriginPin = {
        customOriginAddress: customOriginAddress || null,
        customOriginLat: customOriginLat ?? null,
        customOriginLng: customOriginLng ?? null,
      };

      // ทุกขั้นตอนที่เขียน DB อยู่ใน transaction เดียว — ถ้าล้มกลางทาง รถจะไม่ค้างสถานะ IN_TRANSIT
      const { job, originName, destName } = await prisma.$transaction(async (tx) => {
        // กรณีระบุรถที่ขายออกไปแล้วซึ่งยังไม่มีแถวในตาราง Vehicle → สร้างแถวรองรับโดยคงสถานะ outOfStockAt ไว้
        if (soldVehicleItems && soldVehicleItems.length > 0) {
          const soldVins = soldVehicleItems.map((s) => s.vin.trim());
          const existingSoldRows = await tx.vehicle.findMany({
            where: { vin: { in: soldVins } },
            select: { vin: true, d365SiteId: true, d365WarehouseId: true, d365ItemId: true },
          });
          const existingSoldByVin = new Map(existingSoldRows.map((r) => [r.vin.toUpperCase(), r]));
          const knownSold = new Set(existingSoldByVin.keys());
          const missingSold = soldVehicleItems.filter((s) => !knownSold.has(s.vin.trim().toUpperCase()));
          if (missingSold.length > 0) {
            const now = new Date();
            await tx.vehicle.createMany({
              data: missingSold.map((s) => {
                const meta = soldD365MetaByVin.get(s.vin.trim().toUpperCase());
                return {
                  vin: s.vin.trim(),
                  model: s.model?.trim() || 'รถขายแล้ว (ระบุเลข SI)',
                  color: s.color?.trim() || '-',
                  licensePlate: s.licensePlate?.trim() || null,
                  companyId,
                  currentBranchId: pickupBranchId,
                  vehicleType: 'SOLD_NEW_CAR',
                  status: 'IN_TRANSIT',
                  ...(meta?.d365SiteId ? { d365SiteId: meta.d365SiteId } : {}),
                  ...(meta?.d365WarehouseId ? { d365WarehouseId: meta.d365WarehouseId } : {}),
                  ...(meta?.d365ItemId ? { d365ItemId: meta.d365ItemId } : {}),
                  outOfStockAt: now,
                };
              }),
            });
          }
          for (const [vinKey, meta] of soldD365MetaByVin.entries()) {
            const ex = existingSoldByVin.get(vinKey);
            if (!ex) continue;
            const patch: Record<string, string> = {};
            if (!ex.d365SiteId && meta.d365SiteId) patch.d365SiteId = meta.d365SiteId;
            if (!ex.d365WarehouseId && meta.d365WarehouseId) patch.d365WarehouseId = meta.d365WarehouseId;
            if (!ex.d365ItemId && meta.d365ItemId) patch.d365ItemId = meta.d365ItemId;
            if (Object.keys(patch).length > 0) {
              await tx.vehicle.update({ where: { vin: ex.vin }, data: patch });
            }
          }
        }

        // Update vehicle status to IN_TRANSIT (จองรถ + ตรวจงานค้างซ้ำภายใต้ล็อก กันสั่งรถคันเดียวกันพร้อมกัน)
        await reserveVehiclesInTx(tx, vinsList, 'IN_TRANSIT', allowsOutOfStock);

        const resolvedDestWarehouse = isBranchToBranchDest ? destWarehouseId : null;

        const createdJob = await tx.job.create({
          data: {
            jobNumber,
            jobType: 'VEHICLE_SLIDE',
            costCenter: resolvedCostCenter,
            status: 'IN_PROGRESS',
            companyId,
            branchId,
            supplierId,
            vin: vinsList[0],
            pickupBranchId,
            destBranchId: destBranchId || null,
            destWarehouseId: resolvedDestWarehouse,
            customDestAddress: customDestAddress || null,
            customDestLat: customDestLat ?? null,
            customDestLng: customDestLng ?? null,
            ...customOriginPin,
            pickupDateTime: pickupDateTime ? new Date(pickupDateTime) : null,
            deliveryDateTime: deliveryDateTime ? new Date(deliveryDateTime) : null,
            contactPerson: contactPerson ?? null,
            contactPhone: contactPhone ?? null,
            transferReason: finalTransferReason,
            requestedById: user.id,
            requestedBy: snapshotName,
            requesterPosition: snapshotPosition,
            requesterPhone: snapshotPhone,
            estimatedCost: totalEstimatedCost,
            actualCost: totalEstimatedCost,
            pricingMode,
            distance: Number.isFinite(distanceKm) ? distanceKm : null,
            contractCost: contractCostPerCar > 0 ? contractCostPerCar : null,
            manualPriceNote: isManualPricing ? manualPriceNote : null,
            carWashItems: {
              create: vinsList.map((v) => {
                const si = siByVin.get(v.trim().toUpperCase());
                return {
                  vin: v,
                  actualWashDate: pickupDateTime ? new Date(pickupDateTime) : new Date(),
                  washType: 'VEHICLE_SLIDE',
                  unitPrice: costPerCar,
                  status: 'PENDING',
                  remarks: si ? formatSiTag(si) : undefined,
                };
              }),
            },
          },
          include: buildJobInclude(false),
        });

        const labels = getSlideRouteLabels({
          pickupBranch: createdJob.pickupBranch,
          destBranch: createdJob.destBranch,
          customOriginAddress: createdJob.customOriginAddress,
          customDestAddress: createdJob.customDestAddress,
        });

        const originWarehouseId =
          createdJob.vehicle?.d365WarehouseId ||
          pickupBranchRow?.defaultWarehouseId ||
          createdJob.pickupBranch?.defaultWarehouseId ||
          createdJob.branch?.defaultWarehouseId ||
          null;

        // Timeline activity for job creation
        await tx.jobActivity.create({
          data: {
            jobId: createdJob.id,
            action: 'JOB_CREATED',
            actor: snapshotName,
            actorRole: user.role,
            description: `สร้างคำสั่งรถสไลด์ ขนส่งจาก ${labels.originName} ➔ ไปยัง ${labels.destName} (${vinsList.length} คัน)`,
            metadata: JSON.stringify({
              originName: labels.originName,
              destName: labels.destName,
              distance,
              vins: vinsList,
              pricingMode,
              originWarehouseId,
              destWarehouseId: isBranchToBranchDest ? destWarehouseId : null,
            }),
          },
        });

        if (isManualPricing) {
          await tx.jobActivity.create({
            data: {
              jobId: createdJob.id,
              action: 'MANUAL_PRICING',
              actor: snapshotName,
              actorRole: user.role,
              description: `กรอกค่าบริการเอง: ระยะทาง ${distanceKm} กม. ราคา ฿${costPerCar.toLocaleString()}/คัน (ราคาตามสัญญา ฿${contractCostPerCar.toLocaleString()}/คัน) — หมายเหตุ: ${manualPriceNote}`,
              metadata: JSON.stringify({ distance: distanceKm, costPerCar, contractCostPerCar, note: manualPriceNote }),
            },
          });
        }

        return { job: createdJob, ...labels };
      }, { timeout: CREATE_JOB_TX_TIMEOUT_MS });

      // Record Vehicle Slide Movement Log for all vehicles (fire-and-forget หลัง commit)
      recordVehicleSlideLog({
        jobId: job.id,
        jobNumber,
        vins: vinsList,
        action: 'CREATED',
        pickupBranchId,
        originName,
        originAddress: job.customOriginAddress || job.pickupBranch?.address,
        originLat: job.customOriginLat ?? job.pickupBranch?.latitude,
        originLng: job.customOriginLng ?? job.pickupBranch?.longitude,
        destBranchId: destBranchId || null,
        destName,
        destAddress: job.customDestAddress || job.destBranch?.address,
        destLat: job.customDestLat ?? job.destBranch?.latitude,
        destLng: job.customDestLng ?? job.destBranch?.longitude,
        distance: Number.isFinite(distanceKm) ? distanceKm : null,
        supplierId,
        supplierName: job.supplier?.name,
        actorId: user.id,
        actorName: snapshotName,
        actorRole: user.role,
        remarks: finalTransferReason || undefined,
      });

      // Audit Log: CREATE_JOB (Vehicle Slide)
      logAuditFromUser(user, {
        action: 'CREATE_JOB',
        entityType: 'Job',
        entityId: job.id,
        description: `สร้างใบงานรถสไลด์ ${jobNumber} (${vinsList.length} คัน) จาก ${originName} ไป ${destName} (฿${totalEstimatedCost.toLocaleString()}${isManualPricing ? ', กรอกราคาเอง' : ''})`,
        metadata: { 
          jobNumber, 
          jobType: 'VEHICLE_SLIDE', 
          vinCount: vinsList.length, 
          totalEstimatedCost,
          originName,
          destName,
          distance: Number.isFinite(distanceKm) ? distanceKm : null,
          pricingMode,
          costPerCar,
          contractCostPerCar,
          destWarehouseId: isBranchToBranchDest ? destWarehouseId : undefined,
          manualPriceNote: isManualPricing ? manualPriceNote : undefined,
        },
        request,
      });

      return NextResponse.json({ 
        success: true, 
        job: serializeJob(job), 
        count: vinsList.length 
      }, { status: 201 });
    }

    return NextResponse.json({ error: 'jobType ไม่ถูกต้อง' }, { status: 400 });
  } catch (error) {
    if (error instanceof AppError) {
      return toErrorResponse(error);
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === 'P2002' || error.code === 'P2034')
    ) {
      // ชน unique key / deadlock จากคำขอที่สร้างพร้อมกัน (เช่น รถคันเดียวกัน หรือ VIN รถลูกค้าใหม่คันเดียวกัน)
      return NextResponse.json(
        { error: 'มีการสั่งงานรถคันนี้พร้อมกันจากอีกคำขอหนึ่ง กรุณารีเฟรชแล้วลองใหม่' },
        { status: 409 }
      );
    }
    console.error('POST /api/jobs error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถสร้างงานได้' },
      { status: 500 }
    );
  }
}
