import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    // SUPPLIER: คืนเฉพาะบริษัทและสาขาที่เกี่ยวข้องกับงานหรือรหัสคู่ค้าของตนเองเท่านั้น
    // และตัดข้อมูลภายใน (เช่น defaultWarehouseId, zoneCode) ออก
    if (user.role === 'SUPPLIER') {
      const ownSupplierId = user.supplierId;
      if (!ownSupplierId) {
        return NextResponse.json({ companies: [] });
      }

      const [relatedJobs, relatedVendorCodes] = await Promise.all([
        prisma.job.findMany({
          where: { supplierId: ownSupplierId },
          select: {
            companyId: true,
            branchId: true,
            pickupBranchId: true,
            destBranchId: true,
          },
        }),
        prisma.supplierVendorCode.findMany({
          where: { supplierId: ownSupplierId },
          select: {
            branchId: true,
            branch: { select: { companyId: true } },
          },
        }),
      ]);

      const allowedBranchIds = new Set<string>();
      const allowedCompanyIds = new Set<string>();
      for (const j of relatedJobs) {
        if (j.companyId) allowedCompanyIds.add(j.companyId);
        if (j.branchId) allowedBranchIds.add(j.branchId);
        if (j.pickupBranchId) allowedBranchIds.add(j.pickupBranchId);
        if (j.destBranchId) allowedBranchIds.add(j.destBranchId);
      }
      for (const vc of relatedVendorCodes) {
        if (vc.branchId) allowedBranchIds.add(vc.branchId);
        if (vc.branch?.companyId) allowedCompanyIds.add(vc.branch.companyId);
      }

      if (allowedBranchIds.size === 0 && allowedCompanyIds.size === 0) {
        return NextResponse.json({ companies: [] });
      }

      const branchIdList = Array.from(allowedBranchIds);
      const companyIdList = Array.from(allowedCompanyIds);

      const companies = await prisma.company.findMany({
        where: {
          OR: [
            ...(companyIdList.length > 0 ? [{ id: { in: companyIdList } }] : []),
            ...(branchIdList.length > 0 ? [{ branches: { some: { id: { in: branchIdList } } } }] : []),
          ],
        },
        select: {
          id: true,
          code: true,
          name: true,
          taxId: true,
          address: true,
          branches: {
            where: branchIdList.length > 0 ? { id: { in: branchIdList } } : undefined,
            select: {
              id: true,
              companyId: true,
              code: true,
              name: true,
              address: true,
              phone: true,
              latitude: true,
              longitude: true,
            },
            orderBy: { code: 'asc' },
          },
        },
        orderBy: { code: 'asc' },
      });

      return NextResponse.json({ companies });
    }

    // พนักงานภายใน (MASTER / ADMIN / BRANCH): เห็นรายชื่อบริษัทและสาขาในเครือ (ใช้เลือกปลายทางสไลด์ข้ามสาขาได้)
    const companies = await prisma.company.findMany({
      include: {
        branches: {
          orderBy: { code: 'asc' },
        },
      },
      orderBy: { code: 'asc' },
    });

    return NextResponse.json({ companies });
  } catch (error) {
    console.error('GET /api/companies error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถดึงข้อมูลบริษัทได้' },
      { status: 500 }
    );
  }
}
