import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();
const BCRYPT_ROUNDS = 12;

async function main() {
  const targetPassword = process.env.SUPPLIER_DEFAULT_PASSWORD?.trim();
  if (!targetPassword) {
    console.error(
      'กรุณาระบุรหัสผ่านผ่านตัวแปรสภาพแวดล้อม SUPPLIER_DEFAULT_PASSWORD เช่น:\n' +
        '  SUPPLIER_DEFAULT_PASSWORD="YourStrongPassword!1" npx tsx scripts/reset-supplier-passwords.ts'
    );
    process.exit(1);
  }

  const hashedPassword = await bcrypt.hash(targetPassword, BCRYPT_ROUNDS);

  const suppliers = await prisma.user.findMany({
    where: { role: 'SUPPLIER' },
    include: { supplier: true },
    orderBy: { username: 'asc' },
  });

  console.log(`Updating passwords for ${suppliers.length} supplier accounts...`);

  for (const user of suppliers) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        mustChangePassword: false,
        isActive: true,
      },
    });
    console.log(`  Updated [${user.supplier?.code || 'N/A'}] ${user.username}`);
  }

  console.log('Done.');
}

main()
  .catch((e) => {
    console.error('Error resetting supplier passwords:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
