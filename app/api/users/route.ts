import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { logAuditFromUser } from '@/lib/audit-log';
import { validatePasswordStrength, hashPassword } from '@/lib/password';
import { createUserSchema, parseBody } from '@/lib/validation';

// GET: ดึงรายการผู้ใช้งานทั้งหมด (เฉพาะ MASTER เท่านั้น)
export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['MASTER']);
    if (auth.response) return auth.response;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim() || '';
    const role = searchParams.get('role') || 'ALL';
    const companyId = searchParams.get('companyId') || 'ALL';
    const branchId = searchParams.get('branchId') || 'ALL';
    const supplierId = searchParams.get('supplierId') || 'ALL';
    const status = searchParams.get('status') || 'ALL';

    const where: Prisma.UserWhereInput = {};

    // Search filter
    if (search) {
      where.OR = [
        { username: { contains: search } },
        { displayName: { contains: search } },
        { firstName: { contains: search } },
        { lastName: { contains: search } },
        { phone: { contains: search } },
        { position: { contains: search } },
      ];
    }

    // Role filter
    if (role !== 'ALL') {
      where.role = role;
    }

    // Company filter
    if (companyId !== 'ALL') {
      where.companyId = companyId;
    }

    // Branch filter (match branchId or GM managedBranches)
    if (branchId !== 'ALL') {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        {
          OR: [
            { branchId },
            { managedBranches: { some: { branchId } } },
          ],
        },
      ];
    }

    // Supplier filter
    if (supplierId !== 'ALL') {
      where.supplierId = supplierId;
    }

    // Status filter
    if (status === 'ACTIVE') {
      where.isActive = true;
    } else if (status === 'INACTIVE') {
      where.isActive = false;
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        username: true,
        displayName: true,
        firstName: true,
        lastName: true,
        position: true,
        phone: true,
        role: true,
        companyId: true,
        branchId: true,
        supplierId: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        company: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        managedBranches: {
          select: {
            branch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
          },
          orderBy: { branch: { code: 'asc' } },
        },
        supplier: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
      },
      orderBy: [
        { createdAt: 'desc' },
      ],
    });

    return NextResponse.json({ users });
  } catch (error) {
    console.error('GET /api/users error:', error);
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการดึงข้อมูลผู้ใช้งาน' },
      { status: 500 }
    );
  }
}

// POST: สร้างผู้ใช้งานใหม่ (เฉพาะ MASTER เท่านั้น)
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['MASTER']);
    if (auth.response) return auth.response;
    const sessionUser = auth.user;

    const parsed = await parseBody(request, createUserSchema);
    if (parsed.response) return parsed.response;
    const {
      username,
      password,
      displayName,
      firstName,
      lastName,
      position,
      phone,
      role,
      companyId,
      branchId,
      managedBranchIds,
      supplierId,
    } = parsed.data;

    // 1. Validation
    const cleanUsername = username.toLowerCase();

    const passwordError = validatePasswordStrength(password, { username: cleanUsername });
    if (passwordError) {
      return NextResponse.json({ error: passwordError }, { status: 400 });
    }

    // 2. Check if username exists
    const existingUser = await prisma.user.findUnique({
      where: { username: cleanUsername },
    });
    if (existingUser) {
      return NextResponse.json({ error: `ชื่อผู้ใช้ "${cleanUsername}" มีอยู่ในระบบแล้ว` }, { status: 400 });
    }

    // 3. Hash password
    const hashedPassword = await hashPassword(password);

    const uniqueManagedBranchIds =
      role === 'GM' && Array.isArray(managedBranchIds)
        ? Array.from(new Set(managedBranchIds.filter(Boolean)))
        : [];

    // 4. Create user
    const newUser = await prisma.user.create({
      data: {
        username: cleanUsername,
        password: hashedPassword,
        displayName: displayName.trim(),
        firstName: firstName?.trim() || null,
        lastName: lastName?.trim() || null,
        position: position?.trim() || null,
        phone: phone?.trim() || null,
        role,
        companyId: companyId || null,
        branchId: role === 'ADMIN' ? (branchId || null) : null,
        supplierId: role === 'SUPPLIER' ? (supplierId || null) : null,
        ...(uniqueManagedBranchIds.length > 0
          ? {
              managedBranches: {
                create: uniqueManagedBranchIds.map((bid) => ({ branchId: bid })),
              },
            }
          : {}),
        isActive: true,
        mustChangePassword: role === 'SUPPLIER' ? false : true, // รหัสผ่านแรกตั้งโดย MASTER → ยกเว้น SUPPLIER ไม่บังคับเปลี่ยน
      },
      select: {
        id: true,
        username: true,
        displayName: true,
        firstName: true,
        lastName: true,
        position: true,
        phone: true,
        role: true,
        companyId: true,
        branchId: true,
        supplierId: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        company: { select: { id: true, code: true, name: true } },
        branch: { select: { id: true, code: true, name: true } },
        managedBranches: {
          select: { branch: { select: { id: true, code: true, name: true } } },
          orderBy: { branch: { code: 'asc' } },
        },
        supplier: { select: { id: true, code: true, name: true } },
      },
    });

    // 5. Audit Log
    logAuditFromUser(sessionUser, {
      action: 'CREATE_USER',
      entityType: 'User',
      entityId: newUser.id,
      description: `สร้างผู้ใช้งานใหม่: ${newUser.displayName} (${newUser.username}) สิทธิ์ ${newUser.role}`,
      metadata: {
        username: newUser.username,
        role: newUser.role,
        companyId: newUser.companyId,
        branchId: newUser.branchId,
        supplierId: newUser.supplierId,
      },
      request,
    });

    return NextResponse.json({
      message: 'สร้างผู้ใช้งานเรียบร้อยแล้ว',
      user: newUser,
    }, { status: 201 });
  } catch (error) {
    console.error('POST /api/users error:', error);
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการสร้างผู้ใช้งาน' },
      { status: 500 }
    );
  }
}
