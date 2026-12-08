import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getGmManagedBranchIds } from '@/lib/session';
import { Prisma } from '@prisma/client';
import { getActiveJobsByVin } from '@/lib/active-jobs';

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');
    const branchId = searchParams.get('branchId');
    const status = searchParams.get('status');
    const limitParam = searchParams.get('limit');
    const q = searchParams.get('q');
    const scope = searchParams.get('scope');

    // Build filter
    const where: Prisma.VehicleWhereInput = {};

    // Enforce Tenant Isolation
    const gmBranches = getGmManagedBranchIds(user);
    if (user.role === 'ADMIN') {
      if (scope !== 'all') {
        if (user.companyId) where.companyId = user.companyId;
        if (user.branchId) where.currentBranchId = user.branchId;
        // ป้องกันกรณี ADMIN (แอดมินสาขา) ไม่มีทั้ง companyId และ branchId
        if (!user.companyId && !user.branchId) {
          where.companyId = '__none__';
        }
      }
      // หมายเหตุ: เมื่อ scope=all ยังอนุญาตให้ ADMIN (แอดมินสาขา) เห็นรถข้ามบริษัทในเครือเพื่อให้สั่งสไลด์ข้ามบริษัท (เช่น GI ↔ EV7) ได้
      // แต่จะตัดฟิลด์ภายในและรายละเอียดงานค้างของรถต่างบริษัทออกก่อนส่งกลับ (ดูด้านล่าง)
    } else if (user.role === 'GM') {
      if (gmBranches) {
        if (scope !== 'all') {
          if (branchId) {
            where.currentBranchId = gmBranches.includes(branchId) ? branchId : '__none__';
          } else {
            where.currentBranchId = { in: gmBranches };
          }
        }
      } else {
        if (user.companyId) {
          where.companyId = user.companyId;
        } else if (companyId) {
          where.companyId = companyId;
        }
        if (branchId && scope !== 'all') where.currentBranchId = branchId;
      }
    } else if (user.role === 'MASTER') {
      if (companyId) where.companyId = companyId;
      if (branchId && scope !== 'all') where.currentBranchId = branchId;
    } else if (user.role === 'SUPPLIER') {
      // Supplier เห็นเฉพาะรถที่อยู่ในงานของตัวเองเท่านั้น
      const ownSupplierId = user.supplierId || 'none';
      where.OR = [
        { jobs: { some: { supplierId: ownSupplierId } } },
        { carWashItems: { some: { job: { supplierId: ownSupplierId } } } },
      ];
    }

    if (q) {
      const term = q.trim();
      const compactTerm = term.replace(/\s+/g, '');
      const searchTerms = [term];
      if (compactTerm && compactTerm !== term) {
        searchTerms.push(compactTerm);
      }

      const orConditions: Prisma.VehicleWhereInput[] = [];
      for (const t of searchTerms) {
        orConditions.push(
          { vin: { contains: t } },
          { licensePlate: { contains: t } },
          { model: { contains: t } }
        );
      }

      if (where.OR) {
        where.AND = [
          { OR: where.OR },
          { OR: orConditions },
        ];
        delete where.OR;
      } else {
        where.OR = orConditions;
      }
    }

    if (status) where.status = status;

    // D365 sync ดึงรถทั้งเครือมา (200+ คัน) และหน้าเว็บโหลดทั้งหมดฝั่ง client → เพดาน 2000
    const MAX_LIMIT = 2000;
    const parsedLimit = limitParam ? parseInt(limitParam, 10) : NaN;
    const limit = Number.isFinite(parsedLimit) ? Math.min(MAX_LIMIT, Math.max(1, parsedLimit)) : MAX_LIMIT;

    const [vehicles, allBranches] = await Promise.all([
      prisma.vehicle.findMany({
        where,
        include: {
          company: { select: { code: true, name: true } },
          currentBranch: { select: { code: true, name: true, address: true } },
        },
        orderBy: { model: 'asc' },
        take: limit,
      }),
      prisma.branch.findMany({
        select: { id: true, code: true, name: true, address: true },
      }),
    ]);

    const branchByCode = new Map(
      allBranches.map((b) => [b.code.trim().toUpperCase(), b])
    );

    // Cars that still have unfinished work → can't be ordered again
    const activeJobs = await getActiveJobsByVin(vehicles.map(v => v.vin));

    // Format for frontend compatibility
    const formatted = vehicles.map(v => {
      const rawActiveJobRef = activeJobs.get(v.vin);
      // ป้องกันการรั่วไหลเลขใบงานข้ามคู่ค้า: SUPPLIER เห็น activeJob เฉพาะงานของตัวเองเท่านั้น
      const activeJobRef =
        user.role === 'SUPPLIER' &&
        rawActiveJobRef &&
        rawActiveJobRef.supplierId !== user.supplierId
          ? undefined
          : rawActiveJobRef;
      const isCrossCompanyBranchView =
        user.role === 'ADMIN' && (!user.companyId || v.companyId !== user.companyId);

      const canUserCancelActiveJob = Boolean(
        activeJobRef?.canCancel &&
        user.role !== 'SUPPLIER' &&
        !isCrossCompanyBranchView &&
        (user.role !== 'ADMIN' ||
          !user.branchId ||
          v.currentBranchId === user.branchId ||
          activeJobRef.requestedById === user.id)
      );
      const ownerSiteCode = v.d365SiteId?.trim().toUpperCase();
      const ownerBranch = ownerSiteCode ? branchByCode.get(ownerSiteCode) : undefined;

      // รถต่างบริษัทที่ ADMIN (แอดมินสาขา) เรียกดูผ่าน scope=all (เพื่อสั่งสไลด์ข้ามบริษัท):
      // คืนเฉพาะฟิลด์ที่หน้าสร้างงานสไลด์ต้องใช้ และตัดข้อมูลภายใน/รายละเอียดงานค้างของบริษัทอื่นออก
      if (isCrossCompanyBranchView) {
        return {
          vin: v.vin,
          model: v.model,
          color: v.color,
          companyId: v.companyId,
          companyCode: v.company.code,
          currentBranchId: v.currentBranchId,
          currentBranchCode: v.currentBranch.code,
          currentBranchName: v.currentBranch.name,
          ownerBranchId: ownerBranch?.id || v.currentBranchId,
          ownerBranchCode: ownerBranch?.code || v.d365SiteId || v.currentBranch.code,
          ownerBranchName: ownerBranch?.name || v.currentBranch.name,
          vehicleType: v.vehicleType,
          licensePlate: v.licensePlate,
          status: v.status || 'AVAILABLE',
          d365SiteId: v.d365SiteId,
          d365WarehouseId: v.d365WarehouseId,
          activeJob: activeJobRef
            ? {
                jobId: '',
                jobNumber: 'มีงานค้างในสาขาอื่น',
                jobType: activeJobRef.jobType,
                canCancel: false,
              }
            : null,
        };
      }

      return {
        vin: v.vin,
        model: v.model,
        color: v.color,
        companyId: v.companyId,
        companyCode: v.company.code,
        currentBranchId: v.currentBranchId,
        currentBranchCode: v.currentBranch.code,
        currentBranchName: v.currentBranch.name,
        ownerBranchId: ownerBranch?.id || v.currentBranchId,
        ownerBranchCode: ownerBranch?.code || v.d365SiteId || v.currentBranch.code,
        ownerBranchName: ownerBranch?.name || v.currentBranch.name,
        ownerBranchAddress: ownerBranch?.address || v.currentBranch.address || null,
        vehicleType: v.vehicleType,
        licensePlate: v.licensePlate,
        mileage: v.mileage,
        status: v.status || 'AVAILABLE',
        source: v.source,
        d365ItemId: v.d365ItemId,
        d365SiteId: v.d365SiteId,
        d365WarehouseId: v.d365WarehouseId,
        d365Reserved: v.d365Reserved,
        lastSyncedAt: v.lastSyncedAt,
        activeJob: activeJobRef
          ? {
              jobId: activeJobRef.jobId,
              jobNumber: activeJobRef.jobNumber,
              jobType: activeJobRef.jobType,
              itemId: activeJobRef.itemId,
              verifiedAt: activeJobRef.verifiedAt,
              canCancel: canUserCancelActiveJob,
            }
          : null,
      };
    });

    return NextResponse.json({ vehicles: formatted });
  } catch (error) {
    console.error('GET /api/vehicles error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถดึงข้อมูลรถยนต์ได้' },
      { status: 500 }
    );
  }
}
