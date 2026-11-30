import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * อัปเดตพิกัด GPS และที่อยู่สาขาจากไฟล์ส่วนตัว `prisma/seed-data.local.json`
 * (ไม่เก็บรายชื่อ/พิกัดสาขาจริงไว้ในซอร์สโค้ดที่ขึ้น Git)
 */

const prisma = new PrismaClient();

interface LocalBranch {
  code: string;
  address?: string;
  latitude?: number;
  longitude?: number;
}

async function main() {
  const localPath = path.join(__dirname, 'seed-data.local.json');
  if (!fs.existsSync(localPath)) {
    console.log('prisma/seed-data.local.json not found — skipping branch location seed.');
    return;
  }

  const parsed = JSON.parse(fs.readFileSync(localPath, 'utf8')) as {
    branches?: LocalBranch[];
  };
  const branches = Array.isArray(parsed.branches) ? parsed.branches : [];

  console.log(`Updating GPS coordinates for ${branches.length} branches from prisma/seed-data.local.json...`);

  for (const loc of branches) {
    if (typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number') continue;
    const branch = await prisma.branch.findFirst({ where: { code: loc.code } });
    if (!branch) {
      console.warn(`  Branch ${loc.code} not found in DB — skipped`);
      continue;
    }
    await prisma.branch.update({
      where: { id: branch.id },
      data: {
        latitude: loc.latitude,
        longitude: loc.longitude,
        ...(loc.address ? { address: loc.address } : {}),
      },
    });
    console.log(`  Updated ${loc.code}`);
  }
}

main()
  .catch((e) => {
    console.error('Error seeding branch locations:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
