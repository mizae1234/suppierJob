import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getGmManagedBranchIds } from '@/lib/session';
import { logAuditFromUser } from '@/lib/audit-log';
import { parseBody, updateBranchLocationSchema } from '@/lib/validation';

// PATCH: อัปเดตพิกัด GPS ของสาขา (ใช้สำหรับคำนวณระยะทาง + ปุ่มนำทางของ Supplier)
// สิทธิ์: MASTER (ทุกบริษัท), GM (เฉพาะบริษัทตัวเอง), ADMIN (เฉพาะสาขาตัวเอง)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ['MASTER', 'GM', 'ADMIN']);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { id } = await params;
    const parsed = await parseBody(request, updateBranchLocationSchema);
    if (parsed.response) return parsed.response;
    const { latitude: lat, longitude: lng, address } = parsed.data;

    const branch = await prisma.branch.findUnique({ where: { id } });
    if (!branch) {
      return NextResponse.json({ error: 'ไม่พบสาขานี้' }, { status: 404 });
    }

    const gmBranches = getGmManagedBranchIds(user);
    if (gmBranches && !gmBranches.includes(branch.id)) {
      return NextResponse.json({ error: 'คุณสามารถแก้ไขพิกัดได้เฉพาะสาขาที่ดูแลรับผิดชอบเท่านั้น' }, { status: 403 });
    }

    if (user.role === 'GM' && user.companyId && user.companyId !== branch.companyId) {
      return NextResponse.json({ error: 'คุณไม่มีสิทธิ์แก้ไขสาขาของบริษัทอื่น' }, { status: 403 });
    }

    if (user.role === 'ADMIN' && user.branchId !== branch.id) {
      return NextResponse.json({ error: 'คุณสามารถแก้ไขพิกัดได้เฉพาะสาขาของตนเองเท่านั้น' }, { status: 403 });
    }

    const updated = await prisma.branch.update({
      where: { id },
      data: {
        latitude: lat,
        longitude: lng,
        ...(typeof address === 'string' && address.trim()
          ? { address: address.trim() }
          : {}),
      },
    });

    logAuditFromUser(user, {
      action: 'UPDATE_BRANCH',
      entityType: 'Branch',
      entityId: id,
      description: `แก้ไขพิกัดสาขา ${branch.name} → ${lat.toFixed(6)}, ${lng.toFixed(6)}`,
      metadata: {
        before: { latitude: branch.latitude, longitude: branch.longitude },
        after: { latitude: lat, longitude: lng },
      },
      request,
    });

    return NextResponse.json({ success: true, branch: updated });
  } catch (error) {
    console.error('PATCH /api/branches/[id]/location error:', error);
    return NextResponse.json({ error: 'ไม่สามารถบันทึกพิกัดสาขาได้' }, { status: 500 });
  }
}
