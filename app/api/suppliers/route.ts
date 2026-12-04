import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const whereCondition: { isActive: boolean; id?: string } = { isActive: true };
    if (user && user.role === 'SUPPLIER') {
      whereCondition.id = user.supplierId || 'none';
    }

    const suppliers = await prisma.supplier.findMany({
      where: whereCondition,
      include: {
        rateItems: {
          where: { isActive: true },
          orderBy: { serviceCode: 'asc' },
        },
        vendorCodes: {
          include: { branch: { select: { code: true, name: true } } },
        },
        slidePricingConfig: true,
      },
      orderBy: { name: 'asc' },
    });

    // Mask sensitive financial information if user is not ADMIN/MASTER or the supplier themselves
    const formatted = suppliers.map(s => {
      const isOwnerOrAdmin = 
        user && (
          user.role === 'MASTER' || 
          user.role === 'ADMIN' || 
          (user.role === 'SUPPLIER' && user.supplierId === s.id)
        );

      return {
        id: s.id,
        code: s.code,
        name: s.name,
        services: Array.isArray(s.services) ? s.services : s.services.split(',').map((sv: string) => sv.trim()),
        phone: s.phone,
        email: s.email,
        address: s.address,
        bankName: isOwnerOrAdmin ? s.bankName : null,
        bankAccount: isOwnerOrAdmin ? s.bankAccount : (s.bankAccount ? '***-*-*****-*' : null),
        taxId: isOwnerOrAdmin ? s.taxId : null,
        isActive: s.isActive,
        vatType: s.vatType,
        vatRate: s.vatRate,
        showroomLabel: s.showroomLabel,
        rateItems: s.rateItems || [],
        d365PartyNumber: s.d365PartyNumber ?? null,
        paymentTerms: s.paymentTerms ?? null,
        paymentMethod: s.paymentMethod ?? null,
        slidePricingConfig: s.slidePricingConfig ?? null,
        vendorCodes: (s.vendorCodes || [])
          .map((vc) => ({
            branchId: vc.branchId,
            branchCode: vc.branch?.code,
            branchName: vc.branch?.name,
            vendorCode: vc.vendorCode,
            vendorName: vc.vendorName,
            paymentTerms: vc.paymentTerms ?? null,
            paymentMethod: vc.paymentMethod ?? null,
            source: vc.source,
            verifiedAt: vc.verifiedAt,
          }))
          .sort((a, b) => String(a.branchCode).localeCompare(String(b.branchCode))),
      };
    });

    return NextResponse.json({ suppliers: formatted });
  } catch (error: unknown) {
    console.error('GET /api/suppliers error:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถดึงข้อมูล Supplier ได้' },
      { status: 500 }
    );
  }
}
