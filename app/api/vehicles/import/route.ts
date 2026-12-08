import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { getGmManagedBranchIds } from '@/lib/session';
import type { Prisma } from '@prisma/client';

const MAX_IMPORT_ROWS = 5000;
const VIN_LOOKUP_CHUNK = 1000; // SQL Server จำกัด parameter ~2100 ต่อ query
const CREATE_CHUNK = 150;      // ~13 คอลัมน์/แถว → ไม่เกิน 2100 parameter ต่อ INSERT
const UPDATE_CHUNK = 200;      // จำนวนคำสั่ง update ต่อ 1 transaction

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

interface ImportVehicleItem {
  vin: string;
  model: string;
  color: string;
  vehicleType?: string;
  companyCode?: string;
  branchCodeOrName?: string;
  licensePlate?: string;
  mileage?: number;
  status?: string;
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request);
  if (auth.response) return auth.response;
  const { user } = auth;

  if (user.role === 'SUPPLIER') {
    return NextResponse.json({ error: 'ไม่มีสิทธิ์ในการนำเข้าข้อมูลรถ' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { 
      vehicles, 
      defaultCompanyId, 
      defaultBranchId, 
      duplicateAction = 'UPDATE' // 'UPDATE' | 'SKIP'
    } = body as {
      vehicles: ImportVehicleItem[];
      defaultCompanyId?: string;
      defaultBranchId?: string;
      duplicateAction?: 'UPDATE' | 'SKIP';
    };

    if (!Array.isArray(vehicles) || vehicles.length === 0) {
      return NextResponse.json({ error: 'ไม่พบรายการข้อมูลรถที่ต้องการนำเข้า' }, { status: 400 });
    }
    if (vehicles.length > MAX_IMPORT_ROWS) {
      return NextResponse.json(
        { error: `นำเข้าได้สูงสุดครั้งละ ${MAX_IMPORT_ROWS.toLocaleString()} คัน กรุณาแบ่งไฟล์` },
        { status: 400 }
      );
    }

    // Fetch master companies and branches for lookup
    const allCompanies = await prisma.company.findMany();
    const allBranches = await prisma.branch.findMany();

    // Default company and branch resolution
    let effectiveDefaultCompanyId = defaultCompanyId || allCompanies[0]?.id;
    let effectiveDefaultBranchId = defaultBranchId || allBranches[0]?.id;

    const gmBranches = getGmManagedBranchIds(user);
    const isBranchUser = user.role === 'ADMIN' || Boolean(user.branchId);

    if (isBranchUser) {
      if (user.companyId) effectiveDefaultCompanyId = user.companyId;
      if (user.branchId) effectiveDefaultBranchId = user.branchId;
    } else if (user.role === 'GM') {
      if (user.companyId) effectiveDefaultCompanyId = user.companyId;
      if (gmBranches && (!effectiveDefaultBranchId || !gmBranches.includes(effectiveDefaultBranchId))) {
        effectiveDefaultBranchId = gmBranches[0];
      }
    }

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    // Filter and sanitize items
    const sanitizedItems: Array<{
      vin: string;
      model: string;
      color: string;
      vehicleType: string;
      companyId: string;
      currentBranchId: string;
      licensePlate: string | null;
      mileage: number | null;
      status: string;
    }> = [];

    const seenVins = new Set<string>();

    for (let i = 0; i < vehicles.length; i++) {
      const item = vehicles[i];
      const rowNum = i + 1;

      const rawVin = String(item.vin || '').trim().toUpperCase();
      if (!rawVin) {
        errors.push(`แถวที่ ${rowNum}: ขาดเลขตัวถัง (VIN)`);
        continue;
      }

      if (seenVins.has(rawVin)) {
        errors.push(`แถวที่ ${rowNum}: เลขตัวถัง (VIN) ${rawVin} ซ้ำกับแถวก่อนหน้าในไฟล์`);
        continue;
      }
      seenVins.add(rawVin);

      const rawModel = String(item.model || '').trim();
      if (!rawModel) {
        errors.push(`แถวที่ ${rowNum} (${rawVin}): ขาดข้อมูลรุ่นรถ (Model)`);
        continue;
      }

      const rawColor = String(item.color || '').trim() || 'สีมาตรฐาน';
      const rawType = String(item.vehicleType || '').trim() || 'Sedan';

      // Company and Branch resolution
      let targetCompanyId = effectiveDefaultCompanyId;
      let targetBranchId = effectiveDefaultBranchId;

      if (isBranchUser) {
        // สาขาไหนนำเข้าข้อมูล สาขานั้นเป็นเจ้าของรถเสมอ 100%
        targetCompanyId = user.companyId || effectiveDefaultCompanyId;
        targetBranchId = user.branchId || effectiveDefaultBranchId;
      } else {
        // Master / GM resolution
        if (item.companyCode) {
          const matchedComp = allCompanies.find(c => c.code.toLowerCase() === item.companyCode?.trim().toLowerCase());
          if (matchedComp) {
            if (user.role === 'GM' && user.companyId && user.companyId !== matchedComp.id) {
              // GM cannot import to other company
            } else {
              targetCompanyId = matchedComp.id;
            }
          }
        }

        const ev7Branch = allBranches.find(b => b.companyId === targetCompanyId && b.code === 'EV7');
        if (ev7Branch) {
          // EV7 has no sub-branches, always assign to the unified EV7 branch
          targetBranchId = ev7Branch.id;
        } else if (item.branchCodeOrName) {
          const query = item.branchCodeOrName.trim().toLowerCase();
          const matchedBranch = allBranches.find(b => 
            b.companyId === targetCompanyId && 
            (b.code.toLowerCase() === query || b.name.toLowerCase().includes(query) || query.includes(b.name.toLowerCase()))
          ) || allBranches.find(b => 
            b.code.toLowerCase() === query || b.name.toLowerCase().includes(query)
          );

          if (matchedBranch) {
            if (!gmBranches || gmBranches.includes(matchedBranch.id)) {
              targetBranchId = matchedBranch.id;
            }
          }
        }
      }

      const rawMileage = item.mileage ? parseInt(String(item.mileage).replace(/[^0-9]/g, ''), 10) : null;
      const rawPlate = item.licensePlate ? String(item.licensePlate).trim() : null;
      const rawStatus = (item.status && ['AVAILABLE', 'IN_TRANSIT', 'IN_WASH'].includes(item.status)) 
        ? item.status 
        : 'AVAILABLE';

      sanitizedItems.push({
        vin: rawVin,
        model: rawModel,
        color: rawColor,
        vehicleType: rawType,
        companyId: targetCompanyId,
        currentBranchId: targetBranchId,
        licensePlate: rawPlate,
        mileage: Number.isNaN(rawMileage) ? null : rawMileage,
        status: rawStatus,
      });
    }

    if (sanitizedItems.length === 0) {
      return NextResponse.json({ 
        error: 'ไม่มีข้อมูลรถที่ถูกต้องตามเงื่อนไขเพื่อนำเข้า', 
        errors 
      }, { status: 400 });
    }

    // Process in batches (ไม่ query ทีละแถวใน interactive transaction ที่หมดเวลาใน 5 วินาที)
    // รถที่มีอยู่แล้วต้องอยู่ในขอบเขตสิทธิ์ของผู้นำเข้า ถึงจะแก้ไข/ย้ายเจ้าของได้ (กันการยึดรถของบริษัท/สาขาอื่น)
    const canModifyExisting = (existing: { companyId: string; currentBranchId: string | null }) => {
      if (user.role === 'MASTER') return true;
      if (isBranchUser) {
        if (user.branchId) return existing.currentBranchId === user.branchId;
        return !!user.companyId && existing.companyId === user.companyId;
      }
      if (user.role === 'GM') {
        if (gmBranches) {
          return Boolean(existing.currentBranchId) && gmBranches.includes(existing.currentBranchId!);
        }
        return !user.companyId || existing.companyId === user.companyId;
      }
      return false;
    };

    // ดึงรถที่มีอยู่แล้วทีเดียว (แบ่งก้อนตามเพดาน parameter ของ SQL Server) แทนการ query ทีละแถว
    // SQL Server เทียบ VIN แบบไม่สนตัวพิมพ์ → ใช้ key แบบ upper-case
    const existingByVin = new Map<string, {
      companyId: string;
      currentBranchId: string | null;
      licensePlate: string | null;
      mileage: number | null;
    }>();
    for (const vins of chunk(sanitizedItems.map(i => i.vin), VIN_LOOKUP_CHUNK)) {
      const rows = await prisma.vehicle.findMany({
        where: { vin: { in: vins } },
        select: { vin: true, companyId: true, currentBranchId: true, licensePlate: true, mileage: true },
      });
      for (const r of rows) existingByVin.set(r.vin.toUpperCase(), r);
    }

    const toCreate: Prisma.VehicleCreateManyInput[] = [];
    const toUpdate: { vin: string; data: Prisma.VehicleUncheckedUpdateInput }[] = [];

    for (const item of sanitizedItems) {
      const existing = existingByVin.get(item.vin.toUpperCase());

      if (existing) {
        if (duplicateAction === 'SKIP') {
          skippedCount++;
          continue;
        } else if (!canModifyExisting(existing)) {
          skippedCount++;
          errors.push(`${item.vin}: มีรถคันนี้อยู่แล้วในสาขา/บริษัทอื่น — ไม่มีสิทธิ์แก้ไข`);
          continue;
        } else {
          // Update existing vehicle info
          toUpdate.push({
            vin: item.vin,
            data: {
              model: item.model,
              color: item.color,
              vehicleType: item.vehicleType,
              licensePlate: item.licensePlate || existing.licensePlate,
              mileage: item.mileage !== null ? item.mileage : existing.mileage,
              currentBranchId: item.currentBranchId,
              companyId: item.companyId,
            },
          });
        }
      } else {
        // Create new vehicle
        toCreate.push({
          vin: item.vin,
          model: item.model,
          color: item.color,
          vehicleType: item.vehicleType,
          licensePlate: item.licensePlate,
          mileage: item.mileage,
          status: item.status,
          companyId: item.companyId,
          currentBranchId: item.currentBranchId,
        });
      }
    }

    // เขียนแบบ batch: createMany เป็นก้อน + update หลายคำสั่งต่อ 1 transaction
    // (แต่ละก้อนเป็น transaction ของตัวเอง — ไม่ถือ transaction ยาวจนหมดเวลาเหมือนเดิม)
    for (const batch of chunk(toCreate, CREATE_CHUNK)) {
      await prisma.vehicle.createMany({ data: batch });
      createdCount += batch.length;
    }
    for (const batch of chunk(toUpdate, UPDATE_CHUNK)) {
      await prisma.$transaction(
        batch.map(u => prisma.vehicle.update({ where: { vin: u.vin }, data: u.data }))
      );
      updatedCount += batch.length;
    }

    return NextResponse.json({
      success: true,
      count: {
        totalParsed: vehicles.length,
        imported: createdCount + updatedCount,
        created: createdCount,
        updated: updatedCount,
        skipped: skippedCount,
        failed: errors.length,
      },
      errors,
    }, { status: 201 });

  } catch (err: any) {
    console.error('Vehicle import error:', err);
    return NextResponse.json({ 
      error: 'เกิดข้อผิดพลาดในการนำเข้าข้อมูล กรุณาตรวจสอบรูปแบบไฟล์และลองใหม่อีกครั้ง' 
    }, { status: 500 });
  }
}
