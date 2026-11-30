import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { SUPPLIER_WASH_RATES } from '../lib/car-wash-rates';

/**
 * Seed เรตราคาล้างรถ (จาก lib/car-wash-rates.ts) และข้อมูลคู่ค้ารถสไลด์
 * ข้อมูลคู่ค้ารถสไลด์ที่เป็นความลับ (ชื่อ, เบอร์โทร, ที่อยู่) อ่านจากไฟล์ส่วนตัว `prisma/seed-data.local.json`
 * ซึ่งไม่อยู่ใน Git
 */

const prisma = new PrismaClient();

interface LocalSlideSupplier {
  code: string;
  name: string;
  showroomLabel?: string;
  phone?: string;
  address?: string;
  vatType?: string;
  vatRate?: number;
}

function loadLocalSlideSuppliers(): LocalSlideSupplier[] {
  const localPath = path.join(__dirname, 'seed-data.local.json');
  if (!fs.existsSync(localPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(localPath, 'utf8')) as {
      slideSuppliers?: LocalSlideSupplier[];
    };
    return Array.isArray(parsed.slideSuppliers) ? parsed.slideSuppliers : [];
  } catch {
    return [];
  }
}

async function main() {
  console.log('Seeding supplier car wash rate cards...\n');

  for (const [code, config] of Object.entries(SUPPLIER_WASH_RATES)) {
    const supplier = await prisma.supplier.findUnique({ where: { code } });
    if (!supplier) {
      console.warn(`  Supplier ${code} not found in database. Skipping.`);
      continue;
    }

    await prisma.supplier.update({
      where: { id: supplier.id },
      data: {
        vatType: config.vatType,
        vatRate: config.vatRate,
        showroomLabel: config.showroomLabel,
      },
    });

    for (const svc of config.services) {
      await prisma.supplierRateItem.upsert({
        where: {
          supplierId_serviceCode: {
            supplierId: supplier.id,
            serviceCode: svc.serviceCode,
          },
        },
        update: {
          priceType: svc.priceType,
          price: svc.price,
          minPrice: svc.minPrice ?? null,
          maxPrice: svc.maxPrice ?? null,
          isActive: true,
        },
        create: {
          supplierId: supplier.id,
          serviceCode: svc.serviceCode,
          priceType: svc.priceType,
          price: svc.price,
          minPrice: svc.minPrice ?? null,
          maxPrice: svc.maxPrice ?? null,
          isActive: true,
        },
      });
    }
    console.log(`  Updated ${code} (${config.services.length} rate items)`);
  }

  const slideSuppliersData = loadLocalSlideSuppliers();
  if (slideSuppliersData.length === 0) {
    console.log('\nNo slideSuppliers found in prisma/seed-data.local.json — skipping slide suppliers.');
    return;
  }

  console.log(`\nSeeding ${slideSuppliersData.length} slide suppliers from prisma/seed-data.local.json...`);
  for (const s of slideSuppliersData) {
    await prisma.supplier.upsert({
      where: { code: s.code },
      update: {
        showroomLabel: s.showroomLabel ?? null,
        phone: s.phone ?? null,
        address: s.address ?? null,
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
      },
      create: {
        code: s.code,
        name: s.name,
        services: 'VEHICLE_SLIDE',
        showroomLabel: s.showroomLabel ?? null,
        phone: s.phone ?? null,
        address: s.address ?? null,
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
      },
    });
    console.log(`  Upserted slide supplier: ${s.code}`);
  }
}

main()
  .catch((e) => {
    console.error('Error seeding supplier rates:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
