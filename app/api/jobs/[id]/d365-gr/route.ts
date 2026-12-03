import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canMutateJob, canViewJob } from '@/lib/job-access';
import { sendJobToD365GoodsReceipt } from '@/lib/d365/goods-receipt';
import { logAuditFromUser } from '@/lib/audit-log';

const jobAccessSelect = {
  id: true,
  jobNumber: true,
  status: true,
  d365PoNumber: true,
  d365GrStatus: true,
  invoiceId: true,
  companyId: true,
  branchId: true,
  pickupBranchId: true,
  destBranchId: true,
  requestedById: true,
  supplierId: true,
  pickupBranch: { select: { companyId: true } },
  destBranch: { select: { companyId: true } },
} as const;

// GET: ประวัติการส่งรับสินค้า (D365GrLog) ของใบงาน
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { id } = await params;
    const job = await prisma.job.findUnique({ where: { id }, select: jobAccessSelect });
    if (!job || !canViewJob(user, job)) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลใบสั่งงาน' }, { status: 404 });
    }

    const isAdminOrMaster = user.role === 'ADMIN' || user.role === 'MASTER';
    const logs = await prisma.d365GrLog.findMany({
      where: { jobId: id },
      orderBy: { createdAt: 'desc' },
      ...(isAdminOrMaster
        ? {}
        : {
            select: {
              id: true,
              status: true,
              d365Status: true,
              invoiceNumber: true,
              poNumber: true,
              message: true,
              trigger: true,
              createdAt: true,
            },
          }),
    });

    return NextResponse.json({ logs });
  } catch (error) {
    console.error('GET /api/jobs/[id]/d365-gr error:', error);
    return NextResponse.json({ error: 'ไม่สามารถดึงประวัติการส่ง GR ได้' }, { status: 500 });
  }
}

// POST: ส่งรับสินค้า (GR) ซ้ำ — เฉพาะ ADMIN / MASTER เมื่อสถานะ FAILED หรือ UNKNOWN (ต้องยืนยัน)
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ['ADMIN', 'MASTER']);
  if (auth.response) return auth.response;
  const { user } = auth;

  try {
    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { confirmChecked?: boolean };

    const job = await prisma.job.findUnique({ where: { id }, select: jobAccessSelect });
    if (!job || !canMutateJob(user, job)) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลใบสั่งงาน' }, { status: 404 });
    }

    if (job.status !== 'INVOICED' || !job.invoiceId || !job.d365PoNumber) {
      return NextResponse.json(
        { error: 'ส่งรับสินค้า (GR) ได้เฉพาะใบงานที่ออกใบวางบิลและมีเลข PO แล้วเท่านั้น' },
        { status: 400 }
      );
    }

    if (job.d365GrStatus === 'SENT') {
      return NextResponse.json({ error: 'ใบงานนี้ส่งรับสินค้า (GR) ไปแล้ว ไม่สามารถส่งซ้ำได้' }, { status: 409 });
    }

    if (job.d365GrStatus === 'UNKNOWN' && body.confirmChecked !== true) {
      return NextResponse.json(
        {
          error: 'การส่ง GR ครั้งก่อนไม่ได้รับคำตอบจาก D365 — กรุณาตรวจสอบใน D365 ว่ายังไม่มีรายการรับสินค้าก่อนยืนยันส่งซ้ำ',
          requiresConfirm: true,
        },
        { status: 409 }
      );
    }

    const actorName = user.displayName || user.username;
    const result = await sendJobToD365GoodsReceipt(id, {
      trigger: 'MANUAL_RETRY',
      actorId: user.id,
      actorName,
      actorRole: user.role,
      allowUnknown: job.d365GrStatus === 'UNKNOWN' && body.confirmChecked === true,
    });

    logAuditFromUser(user, {
      action: 'UPDATE_JOB',
      entityType: 'Job',
      entityId: id,
      description: `ส่งรับสินค้า (GR) ซ้ำ ใบงาน ${job.jobNumber} — ${result.success ? 'สำเร็จ' : 'ไม่สำเร็จ'}: ${result.message}`,
      metadata: { jobNumber: job.jobNumber, poNumber: job.d365PoNumber, grStatus: result.status },
      request,
    });

    if (result.success) {
      return NextResponse.json({ success: true, status: result.status, message: result.message });
    }
    return NextResponse.json(
      { success: false, status: result.status, error: result.message },
      { status: result.status === 'PENDING' || result.status === 'UNKNOWN' ? 409 : 400 }
    );
  } catch (error) {
    console.error('POST /api/jobs/[id]/d365-gr error:', error);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาดในการส่งรับสินค้า (GR) ไป D365' }, { status: 500 });
  }
}
