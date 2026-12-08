import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

/**
 * Database Seed Script (Sanitized for Git)
 *
 * ข้อมูลจริงของบริษัท/สาขา/คู่ค้า/ผู้ใช้ ควรใส่ไว้ในไฟล์ส่วนตัว `prisma/seed-data.local.json`
 * (ซึ่งถูกระบุไว้ใน `.gitignore` แล้ว ไม่ถูกอัปโหลดขึ้น Git)
 *
 * หากไม่มีไฟล์ `prisma/seed-data.local.json` ระบบจะใช้ข้อมูลตัวอย่างจาก `prisma/seed-data.example.json`
 * และใช้รหัสผ่านเริ่มต้นจากตัวแปรสภาพแวดล้อม `SEED_DEFAULT_PASSWORD`
 */

const prisma = new PrismaClient();
const BCRYPT_ROUNDS = 12;

interface SeedCompany {
  code: string;
  name: string;
  taxId?: string;
  address?: string;
}

interface SeedBranch {
  companyCode: string;
  code: string;
  name: string;
  address?: string;
  phone?: string;
  latitude?: number;
  longitude?: number;
}

interface SeedSupplier {
  code: string;
  name: string;
  taxId?: string;
  phone?: string;
  email?: string;
  address?: string;
  services: string;
  bankName?: string;
  bankAccount?: string;
  vatType?: string;
  vatRate?: number;
  showroomLabel?: string;
}

interface SeedVehicle {
  vin: string;
  model: string;
  color: string;
  companyCode: string;
  branchCode: string;
  vehicleType?: string;
  licensePlate?: string;
  mileage?: number;
}

interface SeedUser {
  username: string;
  password?: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  position?: string;
  phone?: string;
  role: 'MASTER' | 'GM' | 'ADMIN' | 'SUPPLIER';
  companyCode?: string;
  branchCode?: string;
  managedBranchCodes?: string[];
  supplierCode?: string;
}

interface SeedDataFile {
  companies?: SeedCompany[];
  branches?: SeedBranch[];
  suppliers?: SeedSupplier[];
  vehicles?: SeedVehicle[];
  users?: SeedUser[];
}

function loadSeedData(): { source: string; data: SeedDataFile } {
  const localPath = path.join(__dirname, 'seed-data.local.json');
  const examplePath = path.join(__dirname, 'seed-data.example.json');
  const targetPath = fs.existsSync(localPath) ? localPath : examplePath;

  if (!fs.existsSync(targetPath)) {
    throw new Error(
      'ไม่พบไฟล์ข้อมูลสำหรับ Seed — กรุณาสร้าง prisma/seed-data.local.json (อ้างอิงจาก prisma/seed-data.example.json)'
    );
  }

  const raw = fs.readFileSync(targetPath, 'utf8');
  return {
    source: path.basename(targetPath),
    data: JSON.parse(raw) as SeedDataFile,
  };
}

async function main() {
  const { source, data } = loadSeedData();
  const defaultPassword = process.env.SEED_DEFAULT_PASSWORD?.trim() || 'ChangeMe!2026';

  console.log(`Seeding database from prisma/${source}...\n`);

  // 1. Companies
  const companyMap: Record<string, { id: string }> = {};
  for (const c of data.companies || []) {
    const comp = await prisma.company.upsert({
      where: { code: c.code },
      update: { name: c.name, taxId: c.taxId, address: c.address },
      create: {
        code: c.code,
        name: c.name,
        taxId: c.taxId ?? null,
        address: c.address ?? null,
      },
    });
    companyMap[c.code] = comp;
    console.log(`  Company: ${c.code}`);
  }

  // 2. Branches
  const branchMap: Record<string, { id: string }> = {};
  for (const b of data.branches || []) {
    const comp = companyMap[b.companyCode];
    if (!comp) {
      console.warn(`  Skipping branch ${b.code}: company ${b.companyCode} not found`);
      continue;
    }
    const branch = await prisma.branch.upsert({
      where: { companyId_code: { companyId: comp.id, code: b.code } },
      update: {
        name: b.name,
        address: b.address ?? null,
        phone: b.phone ?? null,
        latitude: b.latitude ?? null,
        longitude: b.longitude ?? null,
      },
      create: {
        companyId: comp.id,
        code: b.code,
        name: b.name,
        address: b.address ?? null,
        phone: b.phone ?? null,
        latitude: b.latitude ?? null,
        longitude: b.longitude ?? null,
      },
    });
    branchMap[b.code] = branch;
    console.log(`  Branch: ${b.code}`);
  }

  // 3. Suppliers
  const supplierMap: Record<string, { id: string }> = {};
  for (const s of data.suppliers || []) {
    const supplier = await prisma.supplier.upsert({
      where: { code: s.code },
      update: {
        name: s.name,
        services: s.services,
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
        showroomLabel: s.showroomLabel ?? null,
      },
      create: {
        code: s.code,
        name: s.name,
        taxId: s.taxId ?? null,
        phone: s.phone ?? null,
        email: s.email ?? null,
        address: s.address ?? null,
        services: s.services,
        bankName: s.bankName ?? null,
        bankAccount: s.bankAccount ?? null,
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
        showroomLabel: s.showroomLabel ?? null,
      },
    });
    supplierMap[s.code] = supplier;
    console.log(`  Supplier: ${s.code}`);
  }

  // 4. Vehicles
  for (const v of data.vehicles || []) {
    const comp = companyMap[v.companyCode];
    const branch = branchMap[v.branchCode];
    if (!comp || !branch) {
      console.warn(`  Skipping vehicle ${v.vin}: missing company or branch`);
      continue;
    }
    await prisma.vehicle.upsert({
      where: { vin: v.vin },
      update: {},
      create: {
        vin: v.vin,
        model: v.model,
        color: v.color,
        companyId: comp.id,
        currentBranchId: branch.id,
        vehicleType: v.vehicleType ?? 'SUV',
        licensePlate: v.licensePlate ?? null,
        mileage: v.mileage ?? 0,
      },
    });
  }

  // 5. Users
  for (const u of data.users || []) {
    const rawPw = u.password?.trim() || defaultPassword;
    const hashedPassword = await bcrypt.hash(rawPw, BCRYPT_ROUNDS);
    const companyId = u.companyCode ? companyMap[u.companyCode]?.id ?? null : null;
    const branchId = u.branchCode ? branchMap[u.branchCode]?.id ?? null : null;
    const managedBranchIds = (u.managedBranchCodes || [])
      .map((code) => branchMap[code]?.id)
      .filter((id): id is string => Boolean(id));
    const supplierId = u.supplierCode ? supplierMap[u.supplierCode]?.id ?? null : null;

    await prisma.user.upsert({
      where: { username: u.username.toLowerCase() },
      update: {
        companyId,
        firstName: u.firstName ?? null,
        lastName: u.lastName ?? null,
        position: u.position ?? null,
        phone: u.phone ?? null,
        ...(u.role === 'GM' && u.managedBranchCodes
          ? {
              managedBranches: {
                deleteMany: {},
                create: managedBranchIds.map((bid) => ({ branchId: bid })),
              },
            }
          : {}),
      },
      create: {
        username: u.username.toLowerCase(),
        password: hashedPassword,
        displayName: u.displayName,
        firstName: u.firstName ?? null,
        lastName: u.lastName ?? null,
        position: u.position ?? null,
        phone: u.phone ?? null,
        role: u.role,
        companyId,
        branchId,
        supplierId,
        ...(u.role === 'GM' && managedBranchIds.length > 0
          ? {
              managedBranches: {
                create: managedBranchIds.map((bid) => ({ branchId: bid })),
              },
            }
          : {}),
        mustChangePassword: u.role !== 'SUPPLIER',
      },
    });
    console.log(`  User: ${u.username} (${u.role})`);
  }

  const counts = {
    companies: await prisma.company.count(),
    branches: await prisma.branch.count(),
    suppliers: await prisma.supplier.count(),
    vehicles: await prisma.vehicle.count(),
    users: await prisma.user.count(),
  };

  console.log('\nSeed completed:', counts);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
