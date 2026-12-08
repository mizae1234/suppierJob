import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getGmManagedBranchIds } from '@/lib/session';
import { logAuditFromUser } from '@/lib/audit-log';
import { parseBody, updateBranchSchema } from '@/lib/validation';

// GET: ดึงข้อมูลรายละเอียดของสาขาเดี่ยว (เฉพาะพนักงานภายใน — ไม่อนุญาต SUPPLIER)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ['MASTER', 'GM', 'ADMIN']);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { id } = await params;

    if (user.role === 'ADMIN' && (!user.branchId || user.branchId !== id)) {
      return NextResponse.json({ error: 'คุณไม่มีสิทธิ์เข้าถึงสาขานี้' }, { status: 403 });
    }

    const branch = await prisma.branch.findUnique({
      where: { id },
      include: {
        company: {
          select: { id: true, code: true, name: true },
        },
        users: {
          select: { id: true, displayName: true, username: true, role: true, phone: true, position: true },
        },
        vehicles: {
          take: 20,
          orderBy: { updatedAt: 'desc' },
          select: { vin: true, licensePlate: true, model: true, color: true, status: true, vehicleType: true },
        },
        _count: {
          select: {
            vehicles: true,
            users: true,
            jobs: true,
            pickupJobs: true,
            destJobs: true,
          },
        },
      },
    });

    if (!branch) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลสาขานี้' }, { status: 404 });
    }

    const gmBranches = getGmManagedBranchIds(user);
    if (gmBranches && !gmBranches.includes(branch.id)) {
      return NextResponse.json({ error: 'คุณไม่มีสิทธิ์เข้าถึงสาขานี้' }, { status: 403 });
    }

    if (user.role === 'GM' && user.companyId && user.companyId !== branch.companyId) {
      return NextResponse.json({ error: 'คุณไม่มีสิทธิ์เข้าถึงสาขานี้' }, { status: 403 });
    }

    if (user.role === 'ADMIN' && user.branchId && user.branchId !== branch.id) {
      return NextResponse.json({ error: 'คุณไม่มีสิทธิ์เข้าถึงสาขานี้' }, { status: 403 });
    }

    return NextResponse.json({ branch });
  } catch (error) {
    console.error('GET /api/branches/[id] error:', error);
    return NextResponse.json({ error: 'ไม่สามารถดึงข้อมูลสาขาได้' }, { status: 500 });
  }
}

// PATCH: แก้ไขข้อมูลสาขา
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ['MASTER', 'GM', 'ADMIN']);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { id } = await params;
    const parsed = await parseBody(request, updateBranchSchema);
    if (parsed.response) return parsed.response;
    const { name, code, phone, address, latitude, longitude } = parsed.data;

    const branch = await prisma.branch.findUnique({
      where: { id },
      include: { company: true },
    });

    if (!branch) {
      return NextResponse.json({ error: 'ไม่พบสาขานี้' }, { status: 404 });
    }

    const gmBranches = getGmManagedBranchIds(user);
    if (gmBranches && !gmBranches.includes(branch.id)) {
      return NextResponse.json({ error: 'คุณสามารถแก้ไขได้เฉพาะสาขาที่ดูแลรับผิดชอบเท่านั้น' }, { status: 403 });
    }

    if (user.role === 'GM' && user.companyId && user.companyId !== branch.companyId) {
      return NextResponse.json({ error: 'คุณไม่มีสิทธิ์แก้ไขสาขาของบริษัทอื่น' }, { status: 403 });
    }

    if (user.role === 'ADMIN' && user.branchId !== branch.id) {
      return NextResponse.json({ error: 'คุณสามารถแก้ไขได้เฉพาะสาขาของตนเองเท่านั้น' }, { status: 403 });
    }

    const isBranch = user.role === 'ADMIN';

    // If code is changing, check uniqueness across entire system (Globally Unique)
    if (!isBranch && code && code !== branch.code) {
      const existing = await prisma.branch.findFirst({
        where: {
          code,
          id: { not: branch.id },
        },
        include: {
          company: { select: { name: true, code: true } },
        },
      });
      if (existing) {
        return NextResponse.json({
          error: `รหัสสาขา ${code} ถูกใช้งานแล้วในระบบ (สังกัด ${existing.company.name})`,
        }, { status: 400 });
      }
    }

    const updated = await prisma.branch.update({
      where: { id },
      data: {
        ...(!isBranch && name ? { name } : {}),
        ...(!isBranch && code ? { code } : {}),
        ...(phone !== undefined ? { phone: phone?.trim() || null } : {}),
        ...(address !== undefined ? { address: address?.trim() || null } : {}),
        ...(latitude !== undefined ? { latitude } : {}),
        ...(longitude !== undefined ? { longitude } : {}),
      },
      include: {
        company: {
          select: { id: true, code: true, name: true },
        },
      },
    });

    logAuditFromUser(user, {
      action: 'UPDATE_BRANCH',
      entityType: 'Branch',
      entityId: id,
      description: `แก้ไขข้อมูลสาขา ${updated.name} (${updated.code})`,
      metadata: { before: branch, after: updated },
      request,
    });

    return NextResponse.json({ success: true, branch: updated });
  } catch (error) {
    console.error('PATCH /api/branches/[id] error:', error);
    return NextResponse.json({ error: 'ไม่สามารถอัปเดตข้อมูลสาขาได้' }, { status: 500 });
  }
}

// DELETE: ลบสาขา (เฉพาะ MASTER และต้องไม่มีงานหรือรถผูกอยู่)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ['MASTER']);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { id } = await params;

    const branch = await prisma.branch.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            vehicles: true,
            jobs: true,
            pickupJobs: true,
            destJobs: true,
            users: true,
          },
        },
      },
    });

    if (!branch) {
      return NextResponse.json({ error: 'ไม่พบสาขานี้' }, { status: 404 });
    }

    if (branch._count.jobs > 0 || branch._count.pickupJobs > 0 || branch._count.destJobs > 0) {
      return NextResponse.json(
        { error: 'ไม่สามารถลบสาขานี้ได้เนื่องจากมีประวัติงานที่ผูกกับสาขานี้อยู่ในระบบ' },
        { status: 400 }
      );
    }

    if (branch._count.vehicles > 0) {
      return NextResponse.json(
        { error: `ไม่สามารถลบสาขานี้ได้เนื่องจากมีรถยนต์อยู่ในสต็อกสาขานี้จำนวน ${branch._count.vehicles} คัน กรุณาย้ายรถก่อน` },
        { status: 400 }
      );
    }

    // Remove UserBranch mappings for this branch before deleting
    await prisma.userBranch.deleteMany({ where: { branchId: id } });

    // Delete branch users or unassign branch
    if (branch._count.users > 0) {
      await prisma.user.updateMany({
        where: { branchId: id },
        data: { branchId: null },
      });
    }

    await prisma.branch.delete({ where: { id } });

    logAuditFromUser(user, {
      action: 'DELETE_BRANCH',
      entityType: 'Branch',
      entityId: id,
      description: `ลบสาขา: ${branch.name} (${branch.code})`,
      metadata: { deletedBranch: branch },
      request,
    });

    return NextResponse.json({ success: true, message: 'ลบสาขาสำเร็จ' });
  } catch (error) {
    console.error('DELETE /api/branches/[id] error:', error);
    return NextResponse.json({ error: 'ไม่สามารถลบสาขาได้' }, { status: 500 });
  }
}
