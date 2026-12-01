import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Backfill / Sync ข้อมูล Master Config ลงฐานข้อมูลจากไฟล์ส่วนตัว `prisma/seed-data.local.json`
 * ใช้เติมข้อมูล:
 * 1. Branch (zoneCode, defaultWarehouseId, latitude, longitude, address)
 * 2. D365Warehouse (isPrimary, showroomBranchCode)
 * 3. Car Wash Suppliers + SupplierRateItem
 * 4. Slide Suppliers + SlidePricingConfig
 *
 * วิธีใช้:
 *   npx tsx prisma/seed-master-config.ts
 */

const prisma = new PrismaClient();

interface LocalBranch {
  code: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  zoneCode?: string;
  defaultWarehouseId?: string;
}

interface LocalWarehouseMapping {
  warehouseId: string;
  showroomBranchCode: string;
}

interface LocalWashService {
  serviceCode: string;
  priceType: 'FIXED' | 'RANGE';
  price: number;
  minPrice?: number;
  maxPrice?: number;
}

interface LocalWashSupplier {
  code: string;
  name: string;
  showroomLabel?: string;
  d365PartyNumber?: string;
  vatType?: string;
  vatRate?: number;
  services: LocalWashService[];
}

interface LocalSlidePricingConfig {
  pricingStrategy: string;
  shortName?: string;
  areaDescription?: string;
  recommendedZones?: string;
  recommendReason?: string;
  branchFlatRate?: number;
  specialZoneCode?: string;
  specialZoneLabel?: string;
  specialZoneFlatRate?: number;
  maxTierKm?: number;
  overMaxFallbackCost?: number;
  defaultPerKmRate?: number;
  minCost?: number;
  tiers?: Array<{
    minKm: number;
    maxKm: number | null;
    cost?: number;
    perKmRate?: number;
    badge?: string;
    detail?: string;
  }>;
}

interface LocalSlideSupplier {
  code: string;
  name: string;
  showroomLabel?: string;
  d365PartyNumber?: string;
  phone?: string;
  address?: string;
  vatType?: string;
  vatRate?: number;
  slidePricingConfig?: LocalSlidePricingConfig;
}

interface MasterConfigFile {
  branches?: LocalBranch[];
  warehouseShowroomMappings?: LocalWarehouseMapping[];
  carWashSuppliers?: LocalWashSupplier[];
  slideSuppliers?: LocalSlideSupplier[];
}

function loadMasterConfig(): MasterConfigFile {
  const localPath = path.join(__dirname, 'seed-data.local.json');
  const examplePath = path.join(__dirname, 'seed-data.example.json');
  const targetPath = fs.existsSync(localPath) ? localPath : examplePath;

  if (!fs.existsSync(targetPath)) {
    throw new Error('ไม่พบ prisma/seed-data.local.json หรือ prisma/seed-data.example.json');
  }

  console.log(`Loading master config from prisma/${path.basename(targetPath)}...\n`);
  return JSON.parse(fs.readFileSync(targetPath, 'utf8')) as MasterConfigFile;
}

async function main() {
  const cfg = loadMasterConfig();

  // 1. Update Branches (zoneCode, defaultWarehouseId, GPS)
  const branchPrimaryWh = new Map<string, string>();
  for (const b of cfg.branches || []) {
    const code = b.code.trim().toUpperCase();
    const existing = await prisma.branch.findFirst({ where: { code } });
    if (!existing) {
      console.warn(`  [Branch] ${code} not found in DB — skipped`);
      continue;
    }

    await prisma.branch.update({
      where: { id: existing.id },
      data: {
        ...(b.zoneCode !== undefined ? { zoneCode: b.zoneCode } : {}),
        ...(b.defaultWarehouseId !== undefined ? { defaultWarehouseId: b.defaultWarehouseId } : {}),
        ...(typeof b.latitude === 'number' ? { latitude: b.latitude } : {}),
        ...(typeof b.longitude === 'number' ? { longitude: b.longitude } : {}),
        ...(b.address ? { address: b.address } : {}),
      },
    });
    if (b.defaultWarehouseId) {
      branchPrimaryWh.set(code, b.defaultWarehouseId.trim());
    }
    console.log(`  [Branch] Updated ${code} (zone=${b.zoneCode || '-'}, defaultWh=${b.defaultWarehouseId || '-'})`);
  }

  // 2. Update D365Warehouse (isPrimary & showroomBranchCode)
  for (const [branchCode, primaryWhId] of branchPrimaryWh.entries()) {
    await prisma.d365Warehouse.updateMany({
      where: { dataAreaId: branchCode },
      data: { isPrimary: false },
    });
    await prisma.d365Warehouse.updateMany({
      where: { dataAreaId: branchCode, warehouseId: primaryWhId },
      data: { isPrimary: true },
    });
  }

  for (const m of cfg.warehouseShowroomMappings || []) {
    const whId = m.warehouseId.trim();
    const brCode = m.showroomBranchCode.trim().toUpperCase();
    const res = await prisma.d365Warehouse.updateMany({
      where: { warehouseId: whId },
      data: { showroomBranchCode: brCode },
    });
    if (res.count > 0) {
      console.log(`  [Warehouse] ${whId} -> showroom ${brCode} (${res.count} rows)`);
    }
  }

  // 3. Upsert Car Wash Suppliers + Rate Cards
  for (const s of cfg.carWashSuppliers || []) {
    const supplier = await prisma.supplier.upsert({
      where: { code: s.code },
      update: {
        name: s.name,
        services: 'CAR_WASH',
        showroomLabel: s.showroomLabel ?? null,
        ...(s.d365PartyNumber ? { d365PartyNumber: s.d365PartyNumber } : {}),
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
        isActive: true,
      },
      create: {
        code: s.code,
        name: s.name,
        services: 'CAR_WASH',
        showroomLabel: s.showroomLabel ?? null,
        d365PartyNumber: s.d365PartyNumber ?? null,
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
        isActive: true,
      },
    });

    for (const svc of s.services || []) {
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
    console.log(`  [Wash] ${s.code} (${s.services.length} rates)`);
  }

  // 4. Upsert Slide Suppliers + SlidePricingConfig
  for (const s of cfg.slideSuppliers || []) {
    const supplier = await prisma.supplier.upsert({
      where: { code: s.code },
      update: {
        name: s.name,
        services: 'VEHICLE_SLIDE',
        showroomLabel: s.showroomLabel ?? null,
        ...(s.d365PartyNumber ? { d365PartyNumber: s.d365PartyNumber } : {}),
        phone: s.phone ?? null,
        address: s.address ?? null,
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
        isActive: true,
      },
      create: {
        code: s.code,
        name: s.name,
        services: 'VEHICLE_SLIDE',
        showroomLabel: s.showroomLabel ?? null,
        d365PartyNumber: s.d365PartyNumber ?? null,
        phone: s.phone ?? null,
        address: s.address ?? null,
        vatType: s.vatType ?? 'NO_VAT',
        vatRate: s.vatRate ?? 0,
        isActive: true,
      },
    });

    if (s.slidePricingConfig) {
      const sp = s.slidePricingConfig;
      const tiersJson = sp.tiers ? JSON.stringify(sp.tiers) : null;
      await prisma.slidePricingConfig.upsert({
        where: { supplierId: supplier.id },
        update: {
          pricingStrategy: sp.pricingStrategy,
          shortName: sp.shortName ?? null,
          areaDescription: sp.areaDescription ?? null,
          recommendedZones: sp.recommendedZones ?? null,
          recommendReason: sp.recommendReason ?? null,
          branchFlatRate: sp.branchFlatRate ?? null,
          specialZoneCode: sp.specialZoneCode ?? null,
          specialZoneLabel: sp.specialZoneLabel ?? null,
          specialZoneFlatRate: sp.specialZoneFlatRate ?? null,
          maxTierKm: sp.maxTierKm ?? null,
          overMaxFallbackCost: sp.overMaxFallbackCost ?? null,
          defaultPerKmRate: sp.defaultPerKmRate ?? null,
          minCost: sp.minCost ?? null,
          tiersJson,
          isActive: true,
        },
        create: {
          supplierId: supplier.id,
          pricingStrategy: sp.pricingStrategy,
          shortName: sp.shortName ?? null,
          areaDescription: sp.areaDescription ?? null,
          recommendedZones: sp.recommendedZones ?? null,
          recommendReason: sp.recommendReason ?? null,
          branchFlatRate: sp.branchFlatRate ?? null,
          specialZoneCode: sp.specialZoneCode ?? null,
          specialZoneLabel: sp.specialZoneLabel ?? null,
          specialZoneFlatRate: sp.specialZoneFlatRate ?? null,
          maxTierKm: sp.maxTierKm ?? null,
          overMaxFallbackCost: sp.overMaxFallbackCost ?? null,
          defaultPerKmRate: sp.defaultPerKmRate ?? null,
          minCost: sp.minCost ?? null,
          tiersJson,
          isActive: true,
        },
      });
      console.log(`  [Slide] ${s.code} (${sp.pricingStrategy}, tiers=${sp.tiers?.length || 0})`);
    }
  }

  console.log('\nMaster config backfill completed.');
}

main()
  .catch((e) => {
    console.error('Master config backfill failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
